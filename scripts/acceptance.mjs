// Live acceptance check of the Sidebar Browser plugin inside the running DSH desktop app.
//
//   node scripts/acceptance.mjs [--url http://127.0.0.1:5173/] [--current] [--force] [--keep] [--list]
//
// It drives the browser tab of the Session the DSH window shows, through the plugin's own
// Host handle (`ctx.get('sideBrowser')`), reached over the experimental Inspector. Page input is
// checked on probe elements the script adds to the page itself (a button and a text field), so
// nothing on the page of the test site gets clicked or typed into. The element picker is checked
// the same way: the probe button is picked, and the quote it puts into the Session's input box is
// removed again through its own removal control.
//
//   --list        only report what is open (windows, Sessions, tabs, diagnostics); changes nothing
//   --current     drive the browser tab that is in front instead of a tab of the script's own
//   --force       with --current: run even when the starting state cannot be restored exactly
//   --keep        leave the viewport, the chat card and the tabs as the last step left them
//   --session ID  test this Session instead of the one on screen
//   --skip a,b    skip the steps whose label contains any of these words (case-insensitive),
//                 e.g. --skip fullscreen,chat,screenshot
//
// By default the script opens a tab of its own in the Session on screen, drives that, and closes
// it: no tab that was already open is navigated or resized, and the right Sidebar, the fullscreen
// state, the chat card and the view new tabs start from go back to what they were. With
// --current the tab in front is used and restored, which the script refuses unless that tab is
// displayed and the right Sidebar is expanded. Steps that need a displayed tab are skipped, not
// failed, for a Session in the background. The script never brings the DSH window to the front.
// Exit code 1 when a check fails.
import { connect } from './lib/inspector.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const index = args.indexOf(name)
  return index < 0 ? fallback : args[index + 1]?.startsWith('--') ? fallback : args[index + 1]
}
const TEST_URL = option('--url', 'http://127.0.0.1:5173/')
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//
const force = args.includes('--force')
const keep = args.includes('--keep')
const listOnly = args.includes('--list')
const chosenSession = option('--session', undefined)
const skipWords = option('--skip', '').split(',').map((word) => word.trim().toLowerCase()).filter(Boolean)

if (!/^https?:\/\//.test(TEST_URL)) {
  console.error(`not an accepted test address: ${TEST_URL}`)
  process.exit(2)
}
if (!LOCAL.test(TEST_URL)) console.log(`NOTE  ${TEST_URL} is not a local page: the script adds probe elements to it and clicks them, so prefer a local test page (any port)`)

/** A check that could not run because its precondition is absent. */
class Skipped extends Error {}

const results = []
let host
let session // the Session under test
let tabId // its browser tab
let openedByScript = false
let previousActive // the tab that was in front before the script opened its own
let changed = false
let uiChanged = false // a fullscreen or chat card step ran, so the window-level state needs restoring
const initial = {} // the state to restore
let initialChat
let initialFullscreen

/**
 * Run one step.
 * @param {string} label - what the step checks.
 * @param {() => any} fn - returns a short detail for the report; throws to fail, `Skipped` to skip.
 */
async function step(label, fn) {
  if (skipWords.some((word) => label.toLowerCase().includes(word))) {
    results.push('SKIP')
    console.log(`SKIP  ${label}  (--skip)`)
    return
  }
  try {
    const detail = await fn()
    results.push('PASS')
    console.log(`PASS  ${label}${detail !== undefined && detail !== '' ? `  (${detail})` : ''}`)
  } catch (error) {
    if (error instanceof Skipped) {
      results.push('SKIP')
      console.log(`SKIP  ${label}  (${error.message})`)
    } else {
      results.push('FAIL')
      console.log(`FAIL  ${label}  -> ${error.message}`)
    }
  }
}
const expect = (condition, message) => { if (!condition) throw new Error(message) }

/** Send one command to the window that shows `target`; a rejected command fails the step. */
async function send(target, command, timeoutMs = 30000) {
  const reply = await host.run(`return await ctx.get('sideBrowser').send(${JSON.stringify(target)}, ${JSON.stringify(command)}, { timeoutMs: ${timeoutMs} })`)
  expect(reply.ok, reply.ok ? '' : reply.error.message)
  return reply.value
}
/** Run a page script; the command's value is `{ result, truncated }`, `result` being the script's value. */
const evaluate = async (target, code) => {
  const value = await send(target, { type: 'evaluate', code })
  expect(value !== null && typeof value === 'object' && 'result' in value, `unexpected evaluate answer: ${JSON.stringify(value)}`)
  return value.result
}

const windows = async () => {
  const reply = await host.run("return ctx.get('sideBrowser') ? ctx.get('sideBrowser').windows() : null")
  expect(reply.ok, reply.error?.message ?? '')
  return reply.value
}

const brief = (tab) => `${tab.id} ${tab.active ? '(active) ' : ''}${tab.mode}${tab.mode === 'free' ? ` ${tab.viewport.width}x${tab.viewport.height} @${tab.viewport.scale}` : ''} ${tab.url || tab.title || '-'}`

// Probe elements, added to the page by this script and removed at the end.
const PROBE = `(() => {
  document.getElementById('__sb_probe')?.remove()
  document.getElementById('__sb_probe_input')?.remove()
  const state = { clicks: 0, last: null, details: [], keys: [], inputs: 0 }
  window.__sbProbe = state
  const base = 'position:fixed;left:120px;z-index:2147483647;margin:0;padding:0;background:#fff;color:#000;border:1px solid #000;font:12px sans-serif;'
  const button = document.createElement('button')
  button.id = '__sb_probe'
  button.textContent = 'probe'
  button.style.cssText = base + 'top:300px;width:64px;height:28px;'
  button.addEventListener('click', (event) => { state.clicks++; state.details.push(event.detail); state.last = { x: event.clientX, y: event.clientY, trusted: event.isTrusted } })
  const input = document.createElement('input')
  input.id = '__sb_probe_input'
  input.style.cssText = base + 'top:340px;width:180px;height:24px;'
  input.addEventListener('keydown', (event) => { state.keys.push({ key: event.key, trusted: event.isTrusted }) })
  input.addEventListener('input', () => { state.inputs++ })
  ;(document.body ?? document.documentElement).append(button, input)
  const rect = button.getBoundingClientRect()
  return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2), width: rect.width, height: rect.height }
})()`
const PROBE_STATE = `({ clicks: window.__sbProbe.clicks, last: window.__sbProbe.last, details: window.__sbProbe.details, keys: window.__sbProbe.keys, inputs: window.__sbProbe.inputs,
  value: document.getElementById('__sb_probe_input').value, innerWidth, innerHeight })`
const PROBE_REMOVE = `(() => { document.getElementById('__sb_probe')?.remove(); document.getElementById('__sb_probe_input')?.remove(); delete window.__sbProbe; return true })()`

const scaleOf = (viewport) => (typeof viewport?.scale === 'string' && viewport.scale.endsWith('%') ? Number.parseInt(viewport.scale, 10) : viewport?.scale)

/** Every tab the script opens carries this marker in its address. */
const SCRIPT_TAB = /acceptance=/

/** Put every Session back the way it was found. */
async function restore() {
  if (!changed) return console.log('\nRestore: nothing was changed.')
  if (keep) return console.log('\nRestore skipped (--keep).')
  console.log('\nRestore:')
  if (session === undefined) return console.log('  FAIL  the Session under test is unknown')
  let open
  try { open = await windows() } catch { open = null }
  const showing = open?.filter((item) => item.desktop && item.sessions.includes(session) && item.ageMs < 60000) ?? []
  if (showing.length === 0) {
    results.push('FAIL')
    return console.log(`  FAIL  no DSH window is showing Session ${session} any more; restore it by hand in DSH`)
  }
  const failed = (message) => {
    results.push('FAIL')
    console.log(`  FAIL  ${message}`)
  }
  const put = async (target, label, command, timeoutMs) => {
    try {
      await send(target, command, timeoutMs)
      console.log(`  ok    ${label}`)
    } catch (error) { failed(`${label}  -> ${error.message}`) }
  }
  const tabsOf = async (target) => (await send(target, { type: 'tabs' }).catch(() => ({ tabs: [] }))).tabs ?? []
  /** Close the tabs the script opened in one Session; the one to keep is shown again first. */
  const closeOpened = async (id, keep, openedId) => {
    const tabs = await tabsOf(id)
    for (const tab of tabs.filter((item) => item.id !== keep && (SCRIPT_TAB.test(item.url) || item.id === openedId))) {
      const where = id === session ? 'the Session under test' : `Session ${id.slice(0, 24)}…`
      if (tab.active && tabs.some((item) => item.id === keep)) await put(id, `show tab ${keep} again`, { type: 'tabs', action: 'switch', tab: keep })
      await put(id, `close the tab the script opened (${tab.id}) in ${where}`, { type: 'tabs', action: 'close', tab: tab.id })
    }
  }
  // Tabs open through a window-level service, so one can land in the Session on screen when the
  // Session under test is not that one: every Session is checked for tabs the script opened.
  for (const id of [...new Set(showing.flatMap((item) => item.sessions))]) {
    if (id !== session) await closeOpened(id, undefined, undefined)
  }
  if (openedByScript) {
    await closeOpened(session, undefined, tabId)
    // Closing the tab leaves another one in front; the one that was there before goes back.
    const rest = await tabsOf(session)
    if (previousActive !== undefined && rest.some((tab) => tab.id === previousActive) && rest.find((tab) => tab.id === previousActive)?.active !== true) {
      await put(session, `show tab ${previousActive} again`, { type: 'tabs', action: 'switch', tab: previousActive })
    }
  } else {
    await closeOpened(session, tabId, undefined)
    if (initial.url && initial.url !== TEST_URL) await put(session, `navigate back to ${initial.url.slice(0, 80)}`, { type: 'navigate', url: initial.url }, 45000)
    else if (!initial.url) console.log(`  note  the tab showed no page before; it now shows the test page${initial.restoreUrl ? ` (its restore button offered ${initial.restoreUrl})` : ''}`)
    await put(session, `viewport ${initial.mode}${initial.mode === 'free' ? ` ${initial.viewport?.width}x${initial.viewport?.height} @${initial.viewport?.scale}` : ''}`,
      { type: 'viewport', mode: initial.mode, width: initial.viewport?.width, height: initial.viewport?.height, scale: scaleOf(initial.viewport) })
    const others = await tabsOf(session)
    if (others.length > 1 && others.find((tab) => tab.id === tabId)?.active !== true) await put(session, `show tab ${tabId} again`, { type: 'tabs', action: 'switch', tab: tabId })
  }
  // Last, because showing a tab expands the right Sidebar again: the right Sidebar, the fullscreen
  // state, the chat card and the view new tabs start from are window-level or process-wide.
  const ui = { type: 'ui', expanded: initial.expanded, defaults: initial.defaults, sizePicked: initial.sizePicked }
  if (uiChanged) Object.assign(ui, { fullscreen: initialFullscreen, chat: initialChat })
  await put(session, `right Sidebar ${initial.expanded === true ? 'expanded' : 'collapsed'}, view for new tabs ${JSON.stringify(initial.defaults)}${uiChanged ? `, fullscreen=${initialFullscreen}, chat ${JSON.stringify(initialChat)}` : ''}`, ui)
}

try {
  host = await connect()

  // ── what is open ──
  const open = await windows()
  const hostBuild = (await host.run("return ctx.get('sideBrowser')?.build ?? null")).value
  await step('the Host half of the plugin is active', async () => {
    expect(open !== null, "`ctx.get('sideBrowser')` is undefined: the plugin is not enabled in this profile, or its Host half did not load")
    expect(open.some((item) => item.desktop), 'no DSH desktop window is polling the browser channel')
    expect(typeof hostBuild === 'string' && hostBuild !== '', 'the Host half reports no build stamp')
    return `${open.length} window(s); Host ${hostBuild}; window build ${[...new Set(open.map((item) => item.build ?? '?'))].join(', ')}`
  })
  if (open === null || open.length === 0) throw new Error('nothing to test')

  console.log('\nWindows:')
  for (const item of open) {
    console.log(`  ${item.desktop ? 'desktop' : 'web'} ${item.id}  build=${item.build ?? '?'}  polled ${item.ageMs} ms ago  sessions: ${item.sessions.join(', ') || '(none)'}`)
  }

  if (listOnly) {
    for (const item of open.filter((window) => window.desktop)) {
      for (const id of item.sessions) {
        console.log(`\nSession ${id}:`)
        try {
          for (const tab of (await send(id, { type: 'tabs' })).tabs ?? []) console.log(`  ${brief(tab)}`)
          const diag = await send(id, { type: 'diag' })
          if (diag.error === undefined) {
            console.log(`  stage=${JSON.stringify(diag.stage)} scale=${diag.scale} automatable=${diag.automatable} input=${diag.supportsInput} window=${diag.window.visibility}`)
            console.log(`  reported=${JSON.stringify(diag.reported)} errors=${JSON.stringify(diag.errors)}`)
          } else console.log(`  ${diag.error}`)
        } catch (error) { console.log(`  error: ${error.message}`) }
      }
    }
    console.log('\n--list changes nothing.')
    process.exit(0)
  }

  const window = open.find((item) => item.desktop && item.sessions.length > 0 && item.ageMs < 40000)
    ?? open.find((item) => item.desktop && item.sessions.length > 0)
  await step('a desktop window shows a Session', async () => {
    expect(window !== undefined, 'no desktop window reports a Session it can drive; open a Session in the DSH window first')
    if (chosenSession !== undefined) expect(window.sessions.includes(chosenSession), `Session ${chosenSession} is not reported by the DSH window (${window.sessions.join(', ') || 'none'})`)
    return window.sessions.join(', ')
  })
  if (window === undefined) throw new Error('nothing to test')

  /** The browser tabs of one Session, with what the tab in front reports. */
  const survey = async (id) => {
    const tabs = (await send(id, { type: 'tabs' }).catch(() => ({ tabs: [] }))).tabs ?? []
    const activeTab = tabs.find((tab) => tab.active) ?? tabs[0]
    const diag = activeTab === undefined ? {} : await send(id, { type: 'diag' }).catch(() => ({}))
    return { tabs, activeTab, diag }
  }
  // The window-level services act on the Session on screen: the one whose browser tab is in front or,
  // when no Session shows a browser tab, the last one the window reports (the browser half lists the
  // Sessions that have tabs first and adds the Session on screen at the end).
  session = chosenSession
  if (session === undefined) {
    for (const id of window.sessions) {
      const { activeTab, diag } = await survey(id)
      if (activeTab !== undefined && diag.reported?.tabVisible === true) { session = id; break }
    }
    session ??= window.sessions.at(-1)
  }

  // By default the script drives a tab it opens itself and closes afterwards, so no tab that was
  // already open is navigated, resized or left with another page. `--current` drives the tab in front.
  const ownTab = !args.includes('--current')
  const before = await survey(session)
  let onScreen
  if (ownTab) {
    openedByScript = true
    previousActive = before.activeTab?.id
    onScreen = true
  } else {
    tabId = before.activeTab?.id
    Object.assign(initial, {
      url: before.activeTab?.url ?? '',
      mode: before.activeTab?.mode ?? 'normal',
      viewport: before.activeTab?.viewport,
      restoreUrl: before.diag.restoreTarget?.url ?? '',
    })
    onScreen = before.diag.reported?.tabVisible === true
  }
  const reported = before.diag.reported ?? {}
  // A tab that is not in front is not laid out, and opening a tab or toggling fullscreen acts on the
  // Session on screen: on a Session in the background those steps would intrude on another Session,
  // so they only run for a tab that is in front (a tab the script opens lands there).
  const needsScreen = () => { if (!onScreen) throw new Skipped('the tab is not the one on screen') }

  await step(ownTab ? 'the Session on screen lends the script a tab of its own' : 'the Session has a browser tab in front, with the right Sidebar expanded', async () => {
    if (ownTab) return previousActive === undefined ? 'no browser tab was open there' : `${previousActive} stays untouched`
    if (tabId === undefined) {
      expect(force, 'this Session has no Sidebar Browser tab; open one in DSH first, or drop --current so the script uses a tab of its own, or pass --force')
      openedByScript = true
      return 'none open; --force lets the script open one in the Session on screen'
    }
    const problems = []
    if (reported.tabVisible !== true) problems.push('the browser tab is not the tab in front')
    if (reported.expanded !== true) problems.push('the right Sidebar is not expanded')
    expect(problems.length === 0 || force, `${problems.join('; ')}; show the browser tab in DSH first, or pass --force (the script may not be able to restore that state)`)
    return problems.length === 0 ? `${tabId}, showing ${initial.url || 'no page'}` : `${problems.join('; ')}; continuing because of --force`
  })
  if (!force && (reported.tabVisible !== true || reported.expanded !== true) && !(ownTab || tabId === undefined)) throw new Error('stopped before changing anything')

  const state = await send(session, { type: 'ui' })
  initialChat = state.chat
  initialFullscreen = state.fullscreen === true
  Object.assign(initial, { expanded: state.expanded === true, defaults: state.defaults, sizePicked: state.sizePicked })
  const tabState = ownTab ? 'a tab of its own' : `${initial.mode}${initial.mode === 'free' ? ` ${initial.viewport?.width}x${initial.viewport?.height} @${initial.viewport?.scale}` : ''} ${initial.url || 'no page'}`
  console.log(`\nSession ${session}${session === chosenSession ? '' : ' (on screen)'}, tab ${ownTab ? '(new)' : tabId}: ${tabState}`)
  console.log(`Start: right Sidebar ${initial.expanded ? 'expanded' : 'collapsed'}, fullscreen=${initialFullscreen}, chat=${JSON.stringify(initialChat)}, view for new tabs=${JSON.stringify(initial.defaults)}\n`)
  changed = true

  if (openedByScript) {
    // DSH opens the tab in the Session on screen; the marker lets the restore find it wherever it landed.
    const opened = await send(session, { type: 'navigate', url: `${TEST_URL}?acceptance=open`, ...(previousActive === undefined ? {} : { newTab: true }) }, 45000)
    expect(opened.error === undefined, opened.error ?? 'the tab did not open')
    tabId = opened.tab.id
  }

  // ── navigation and reading ──
  await step('browser_navigate: the page loads and reports its title', async () => {
    const value = await send(session, { type: 'navigate', url: TEST_URL }, 45000)
    expect(value.error === undefined, value.error ?? '')
    expect(value.tab.url.startsWith(new URL(TEST_URL).origin), `the tab shows ${value.tab.url}`)
    expect(value.tab.title.trim() !== '', 'the tab has no title')
    return value.tab.title.slice(0, 50)
  })

  await step('the carrier can drive the page (Electron guest, real input)', async () => {
    const diag = await send(session, { type: 'diag' })
    expect(diag.error === undefined, diag.error ?? '')
    expect(diag.automatable === true, `automatable=${diag.automatable}, stage=${JSON.stringify(diag.stage)}`)
    expect(diag.supportsInput === true, 'the carrier has no real input')
    return `window ${diag.window.visibility}, stage ${JSON.stringify(diag.stage)}`
  })

  await step('browser_snapshot: an outline with element refs', async () => {
    const value = await send(session, { type: 'snapshot', maxLines: 80 })
    const lines = value.text.split('\n')
    expect(lines.some((line) => /\[ref=e\d+\]/.test(line)), `no [ref=eN] in ${lines.length} lines: ${value.text.slice(0, 200)}`)
    expect(value.text.includes(new URL(TEST_URL).host), 'the outline does not name the address')
    return `${lines.length} lines; "${lines[0].slice(0, 70)}"`
  })

  await step('browser_evaluate: an expression returns its JSON value', async () => {
    const value = await evaluate(session, '({ w: innerWidth, h: innerHeight })')
    expect(typeof value?.w === 'number' && typeof value?.h === 'number', JSON.stringify(value))
    return `${value.w}x${value.h}`
  })

  await step('browser_evaluate: a throwing script reports the error instead of hanging', async () => {
    // The plugin turns the page's failure into a rejected command, which is what the tool shows the model.
    const reply = await host.run(`return await ctx.get('sideBrowser').send(${JSON.stringify(session)}, ${JSON.stringify({ type: 'evaluate', code: 'throw new Error("acceptance boom")' })}, { timeoutMs: 15000 }).then(() => 'resolved', (error) => 'rejected: ' + String(error && error.message))`)
    expect(reply.ok && /^rejected: [\s\S]*acceptance boom/.test(reply.value), JSON.stringify(reply).slice(0, 300))
  })

  // ── free-size viewport ──
  const SIZE = { width: 390, height: 844 }
  // A tab that is not on screen is not laid out: its page keeps the last size it was shown with until
  // the tab comes back. There the stored view can be checked, and the page itself only when it is in front.
  const innerSize = () => {
    needsScreen()
    return evaluate(session, '({ w: innerWidth, h: innerHeight })')
  }
  await step('browser_viewport: a free size is stored with its zoom mode', async () => {
    const value = await send(session, { type: 'viewport', mode: 'free', ...SIZE, scale: 'fit' })
    expect(value.error === undefined, value.error ?? '')
    expect(value.mode === 'free' && value.viewport?.width === SIZE.width && value.viewport?.height === SIZE.height && value.viewport?.scale === 'fit',
      `mode=${value.mode} ${value.viewport?.width}x${value.viewport?.height} @${value.viewport?.scale}`)
    // The page of a tab that is not displayed keeps its previous size: the answer must say so,
    // instead of passing those sizes off as the page's.
    if (onScreen) expect(value.note === undefined, `unexpected note: ${value.note}`)
    else expect(/not displayed/.test(value.note ?? ''), `no note for a tab that is not displayed: ${JSON.stringify(value).slice(0, 300)}`)
    return `${value.viewport.width}x${value.viewport.height} @${value.viewport.scale}, display scale ${value.viewport.displayScale}%${onScreen ? '' : ', page size reported as previous'}`
  })

  await step('browser_viewport: the page is laid out at that size', async () => {
    const inner = await innerSize()
    expect(inner.w === SIZE.width && inner.h === SIZE.height, `the page reports ${inner.w}x${inner.h}`)
    return `${inner.w}x${inner.h}`
  })

  await step('browser_viewport: a fixed percent changes the display scale, not the size', async () => {
    const value = await send(session, { type: 'viewport', mode: 'free', ...SIZE, scale: 50 })
    expect(value.viewport?.width === SIZE.width && value.viewport?.height === SIZE.height && value.viewport?.scale === '50%', JSON.stringify(value.viewport))
    expect(Math.abs(value.viewport.displayScale - 50) < 0.5, `display scale ${value.viewport.displayScale}%`)
    let page = ''
    if (onScreen) {
      const inner = await evaluate(session, '({ w: innerWidth, h: innerHeight })')
      expect(inner.w === SIZE.width && inner.h === SIZE.height, `the page reports ${inner.w}x${inner.h}`)
      page = `, the page still ${inner.w}x${inner.h}`
    }
    return `display ${value.viewport.displayScale}%${page}`
  })

  await step('browser_viewport: sizes are clamped to the accepted range', async () => {
    const value = await send(session, { type: 'viewport', mode: 'free', width: 10, height: 99999, scale: 1 })
    expect(value.viewport?.width === 200 && value.viewport?.height === 7680, `${value.viewport?.width}x${value.viewport?.height}`)
    return `${value.viewport.width}x${value.viewport.height}`
  })

  // ── real input on probe elements ──
  // Mouse and key events only reach a displayed tab. In front, the event must arrive; in the
  // background, the command must say so instead of reporting an event that was dropped.
  const inputCommand = async (command) => {
    const reply = await host.run(`return await ctx.get('sideBrowser').send(${JSON.stringify(session)}, ${JSON.stringify(command)}, { timeoutMs: 30000 }).then((value) => ({ ok: true, value }), (error) => ({ ok: false, message: String(error && error.message) }))`)
    expect(reply.ok, reply.error?.message ?? '')
    if (!onScreen) expect(reply.value.ok === false && /not displayed/.test(reply.value.message), `the command was not refused: ${JSON.stringify(reply.value).slice(0, 300)}`)
    return reply.value.ok === true ? reply.value.value : reply.value
  }
  const REFUSED = 'refused, as a tab that is not displayed cannot receive it'
  await step('browser_click by coordinates: a trusted click lands on the page point', async () => {
    // At half size, so the point is off the display scale (only applied while the tab is in front).
    await send(session, { type: 'viewport', mode: 'free', ...SIZE, scale: 50 })
    const probe = await evaluate(session, PROBE)
    const value = await inputCommand({ type: 'click', x: probe.x, y: probe.y })
    if (!onScreen) return REFUSED
    const seen = await evaluate(session, PROBE_STATE)
    expect(value.realInput === true, 'the click did not go through real input')
    expect(seen.clicks === 1 && seen.last?.trusted === true, `${seen.clicks} click(s), last ${JSON.stringify(seen.last)}`)
    expect(Math.abs(seen.last.x - probe.x) <= 2 && Math.abs(seen.last.y - probe.y) <= 2, `the page saw (${seen.last.x}, ${seen.last.y}) for a click at (${probe.x}, ${probe.y})`)
    return `clicked (${probe.x}, ${probe.y}); the page saw (${seen.last.x}, ${seen.last.y}) at ${seen.innerWidth}x${seen.innerHeight}, 50% display scale`
  })

  await step('browser_click by selector', async () => {
    const value = await inputCommand({ type: 'click', selector: '#__sb_probe' })
    if (!onScreen) return REFUSED
    const seen = await evaluate(session, PROBE_STATE)
    expect(value.target?.tag === 'button' && seen.clicks === 2, `${JSON.stringify(value.target)}, ${seen.clicks} click(s)`)
  })

  await step('browser_click by ref from a fresh snapshot', async () => {
    const outline = (await send(session, { type: 'snapshot', maxLines: 200 })).text
    const ref = /\bbutton "probe" \[ref=(e\d+)\]/.exec(outline)?.[1]
    if (ref === undefined) throw new Skipped('the probe button is not in the outline')
    await inputCommand({ type: 'click', ref })
    if (!onScreen) return `${REFUSED} (${ref} resolved)`
    const before = (await evaluate(session, PROBE_STATE)).clicks
    await inputCommand({ type: 'click', ref })
    const after = (await evaluate(session, PROBE_STATE)).clicks
    expect(after === before + 1, `${before} -> ${after} click(s) through ${ref}`)
    return ref
  })

  await step('browser_click double-click', async () => {
    const probe = await evaluate(session, PROBE)
    const before = (await evaluate(session, PROBE_STATE)).clicks
    await inputCommand({ type: 'click', x: probe.x, y: probe.y, doubleClick: true })
    if (!onScreen) return REFUSED
    const seen = await evaluate(session, PROBE_STATE)
    expect(seen.clicks === before + 2 && Math.max(...seen.details) === 2, `${seen.clicks - before} click(s), details ${JSON.stringify(seen.details)}`)
  })

  // ── selecting a page element for the chat ──
  // The picker swallows the press that picks, so the page must not see it; the quote lands in the
  // input box of the Session under test, which stays editable for it, and goes away again.
  const pickState = async () => {
    let state
    for (let attempt = 0; attempt < 20; attempt++) {
      state = await send(session, { type: 'ui' })
      if (state.picking !== true) return state
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
    return state
  }
  const composer = async () => (await send(session, { type: 'diag' })).mainComposer ?? {}
  await step('pick element: the toolbar offers the pick button', async () => {
    const chrome = (await send(session, { type: 'diag' })).dom?.chrome ?? []
    const found = chrome.find((item) => /选择网页元素加入聊天|Select a page element for the chat/.test(item.what))
    expect(found !== undefined, `the toolbar shows ${JSON.stringify(chrome.map((item) => item.what))}`)
    return `${found.rect.width}x${found.rect.height}`
  })

  let quotesBeforePick = 0
  await step('pick element: a press on the page becomes a quote in the chat', async () => {
    if (!onScreen) throw new Skipped('the tab is not displayed')
    const probe = await evaluate(session, PROBE)
    quotesBeforePick = (await composer()).quotes ?? 0
    const clicks = (await evaluate(session, PROBE_STATE)).clicks
    const started = await send(session, { type: 'ui', pick: 'start' })
    expect(started.picking === true, `the pick did not start: ${started.pickError ?? 'no error reported'}`)
    try {
      await send(session, { type: 'click', x: probe.x, y: probe.y })
      const state = await pickState()
      expect(state.picking === false, 'the pick stayed open after the press')
    } finally {
      await send(session, { type: 'ui', pick: 'stop' }).catch(() => {})
    }
    const seen = await evaluate(session, PROBE_STATE)
    expect(seen.clicks === clicks, `the page saw the picking press: ${clicks} -> ${seen.clicks} click(s)`)
    const after = await composer()
    expect(after.quotes === quotesBeforePick + 1, `the input box shows ${after.quotes} quote(s), expected ${quotesBeforePick + 1}`)
    expect(/probe/.test(after.quoteText ?? ''), `the quote reads ${JSON.stringify(after.quoteText)}`)
    return `quote ${JSON.stringify(after.quoteText)}`
  })

  await step('pick element: the quote is removed again', async () => {
    const reply = await send(session, { type: 'ui', removeQuotes: 'probe' })
    const after = await composer()
    expect(reply.removed >= 1 && after.quotes === quotesBeforePick, `${reply.removed} removed; ${JSON.stringify(after)}; before the pick there were ${quotesBeforePick}`)
    return `${reply.removed} removed`
  })

  await step('pick element: Escape in the page cancels the pick', async () => {
    if (!onScreen) throw new Skipped('the tab is not displayed')
    const before = (await composer()).quotes ?? 0
    const started = await send(session, { type: 'ui', pick: 'start' })
    expect(started.picking === true, `the pick did not start: ${started.pickError ?? 'no error reported'}`)
    try {
      await send(session, { type: 'press', key: 'Escape' })
      const state = await pickState()
      expect(state.picking === false, 'the pick stayed open after Escape')
    } finally {
      await send(session, { type: 'ui', pick: 'stop' }).catch(() => {})
    }
    expect(((await composer()).quotes ?? 0) === before, 'a cancelled pick left a quote behind')
  })

  const TEXT = 'dsh acceptance 2026'
  await step('browser_type: real text input fills the field', async () => {
    const value = await send(session, { type: 'type', selector: '#__sb_probe_input', text: TEXT })
    const seen = await evaluate(session, PROBE_STATE)
    expect(value.realInput === true && value.value === TEXT && seen.value === TEXT, `value ${JSON.stringify(seen.value)}`)
    expect(seen.inputs >= 1, 'the page saw no input event')
    return `"${seen.value}" in ${seen.inputs} input event(s)`
  })

  await step('browser_type clears the field first', async () => {
    await send(session, { type: 'type', selector: '#__sb_probe_input', text: 'x' })
    const seen = await evaluate(session, PROBE_STATE)
    expect(seen.value === 'x', `value ${JSON.stringify(seen.value)}`)
  })

  await step('browser_type with submit presses Enter, or is refused in the background', async () => {
    const value = await inputCommand({ type: 'type', selector: '#__sb_probe_input', text: TEXT, submit: true })
    if (!onScreen) return REFUSED
    const seen = await evaluate(session, PROBE_STATE)
    expect(value.submitted === true && seen.keys.some((key) => key.key === 'Enter' && key.trusted === true), JSON.stringify(seen.keys))
  })

  await step('browser_press: a trusted key event reaches the focused field', async () => {
    await send(session, { type: 'type', selector: '#__sb_probe_input', text: TEXT })
    const value = await inputCommand({ type: 'press', key: 'Escape', modifiers: ['shift'] })
    if (!onScreen) return REFUSED
    const seen = await evaluate(session, PROBE_STATE)
    const last = seen.keys.at(-1)
    expect(value.ok === true && last?.key === 'Escape' && last.trusted === true, JSON.stringify(seen.keys))
    return `key ${last.key}`
  })

  await step('browser_scroll: by pixels, then back to the top', async () => {
    const down = await send(session, { type: 'scroll', y: 160 })
    const top = await send(session, { type: 'scroll', to: 'top' })
    expect(down.ok === true && top.ok === true && top.scrollY === 0, `${JSON.stringify(down)} / ${JSON.stringify(top)}`)
    return `${down.scrolled}: scroll position ${down.scrollY} after 160 px, ${top.scrollY} at the top`
  })

  await step('browser_scroll brings an element into view', async () => {
    const value = await send(session, { type: 'scroll', selector: '#__sb_probe_input' })
    expect(value.ok === true, JSON.stringify(value))
    return value.scrolled
  })

  await step('browser_wait: a fixed delay', async () => {
    const value = await send(session, { type: 'wait', ms: 120 })
    expect(value.ok === true && value.waitedMs >= 120, JSON.stringify(value))
    return `${value.waitedMs} ms`
  })

  await step('browser_wait: until a selector, a text and an URL part are present', async () => {
    for (const condition of [{ selector: '#__sb_probe' }, { text: 'probe' }, { url: new URL(TEST_URL).host }]) {
      const value = await send(session, { type: 'wait', ...condition, timeoutMs: 5000 })
      expect(value.ok === true, `${JSON.stringify(condition)} -> ${JSON.stringify(value)}`)
    }
  })

  await step('browser_wait: a condition that never holds times out', async () => {
    const value = await send(session, { type: 'wait', selector: '#__sb_never_there', timeoutMs: 1500 })
    expect(value.ok === false && value.reason === 'timeout' && value.waitedMs >= 1400 && value.waitedMs < 15000, JSON.stringify(value))
    return `${value.waitedMs} ms`
  })

  await step('browser_navigate refuses an address outside HTTP(S)', async () => {
    const value = await send(session, { type: 'navigate', url: 'file:///C:/Windows/win.ini' })
    expect(typeof value.error === 'string' && /not an accepted address/.test(value.error), JSON.stringify(value))
    return value.error.slice(0, 80)
  })

  // ── several tabs ──
  const count = (await send(session, { type: 'tabs' })).tabs.length
  await step('a second tab opens, the first one comes back, the second closes', async () => {
    needsScreen()
    const opened = await send(session, { type: 'navigate', url: `${TEST_URL}?acceptance=tab`, newTab: true }, 45000)
    expect(opened.error === undefined && opened.tab.id !== tabId && opened.tabs.length === count + 1, JSON.stringify(opened).slice(0, 200))
    const extra = opened.tab.id
    expect(opened.tabs.find((tab) => tab.id === extra)?.active === true, 'the new tab is not active')
    const back = await send(session, { type: 'tabs', action: 'switch', tab: tabId })
    expect(back.tabs.find((tab) => tab.id === tabId)?.active === true, 'the first tab did not come back')
    const closed = await send(session, { type: 'tabs', action: 'close', tab: extra })
    expect(closed.tabs.length === count && closed.tabs.every((tab) => tab.id !== extra), JSON.stringify(closed.tabs.map((tab) => tab.id)))
    return `${count} -> ${count + 1} -> ${count} tab(s)`
  })

  // ── the floating chat card over the fullscreen page ──
  await step('fullscreen shows the chat card compact to the input, over the page', async () => {
    needsScreen()
    uiChanged = true
    const value = await send(session, { type: 'ui', fullscreen: true, chat: { state: 'compact' } })
    expect(value.fullscreen === true, JSON.stringify(value))
    const dom = (await send(session, { type: 'diag' })).dom ?? {}
    expect(dom.mounted === true, 'the tab body is not mounted')
    expect(dom.chat?.state === 'compact' && dom.chat.rect.width > 0 && dom.chat.rect.height > 0, `chat card ${JSON.stringify(dom.chat)}`)
    expect(dom.chatButton === null, `the launcher shows beside the open card: ${JSON.stringify(dom.chatButton)}`)
    // The card floats: the page keeps the body's whole width, and the card sits inside the page area's bottom-right corner.
    expect(dom.stage?.width === dom.root?.width, `the page area is ${dom.stage?.width} px wide inside a ${dom.root?.width} px body`)
    const inside = dom.chat.rect.x >= dom.stage.x && dom.chat.rect.x + dom.chat.rect.width <= dom.stage.x + dom.stage.width
      && dom.chat.rect.y >= dom.stage.y && dom.chat.rect.y + dom.chat.rect.height <= dom.stage.y + dom.stage.height
    expect(inside, `card ${JSON.stringify(dom.chat.rect)} outside the page area ${JSON.stringify(dom.stage)}`)
    const corner = dom.stage.x + dom.stage.width - (dom.chat.rect.x + dom.chat.rect.width) <= 16 && dom.stage.y + dom.stage.height - (dom.chat.rect.y + dom.chat.rect.height) <= 16
    expect(corner, `card ${JSON.stringify(dom.chat.rect)} is not at the bottom-right corner of ${JSON.stringify(dom.stage)}`)
    expect(dom.composerSeat?.width > 0 && dom.composerSeat.height > 0, `composer seat ${JSON.stringify(dom.composerSeat)}`)
    expect(typeof dom.editor === 'object' && dom.editor.height > 0, `composer input ${JSON.stringify(dom.editor)}`)
    expect(dom.transcript?.view === null, `the transcript shows while compact: ${JSON.stringify(dom.transcript)}`)
    expect(dom.broken.length === 0, `broken placeholders: ${JSON.stringify(dom.broken)}`)
    return `card ${dom.chat.rect.width}x${dom.chat.rect.height} at ${dom.chat.rect.x},${dom.chat.rect.y}, page area ${dom.stage?.width}x${dom.stage?.height}, status ${JSON.stringify(dom.chat.status)}`
  })

  await step('the chat card unfolds the conversation and folds back to the input', async () => {
    needsScreen()
    const folded = (await send(session, { type: 'diag' })).dom
    const expanded = await send(session, { type: 'ui', chat: { state: 'expanded' } })
    const unfolded = (await send(session, { type: 'diag' })).dom
    expect(expanded.chat.state === 'expanded' && unfolded.chat?.state === 'expanded', JSON.stringify(unfolded.chat))
    expect(unfolded.chat.rect.height > folded.chat.rect.height && unfolded.chat.rect.width === folded.chat.rect.width, `unfolded card ${JSON.stringify(unfolded.chat.rect)} vs folded ${JSON.stringify(folded.chat.rect)}`)
    expect(unfolded.chat.resizers?.some((item) => item.axis === 'y'), `no height resizer once unfolded: ${JSON.stringify(unfolded.chat.resizers)}`)
    expect(unfolded.transcript?.view?.height > 0, `transcript hidden once unfolded: ${JSON.stringify(unfolded.transcript)}`)
    const editor = unfolded.editor
    expect(editor.height > 0 && editor.y >= unfolded.chat.rect.y && editor.y + editor.height <= unfolded.chat.rect.y + unfolded.chat.rect.height, `the composer is not inside the unfolded card: ${JSON.stringify(editor)} in ${JSON.stringify(unfolded.chat.rect)}`)
    const collapsed = await send(session, { type: 'ui', chat: { state: 'compact' } })
    const after = (await send(session, { type: 'diag' })).dom
    expect(collapsed.chat.state === 'compact' && after.chat?.state === 'compact', JSON.stringify(after.chat))
    expect(after.transcript?.view === null, `transcript still shown: ${JSON.stringify(after.transcript)}`)
    expect(after.chat.rect.height < unfolded.chat.rect.height, `folding did not shrink the card: ${after.chat.rect.height} vs ${unfolded.chat.rect.height}`)
    expect(after.chat.rect.height === folded.chat.rect.height, `the folded card is ${after.chat.rect.height} px high after folding, was ${folded.chat.rect.height}`)
    return `card ${unfolded.chat.rect.width}x${unfolded.chat.rect.height} unfolded with a ${unfolded.transcript?.view?.height} px transcript, compact again at ${after.chat.rect.height} px`
  })

  await step('the card folds to a launcher button, which opens it again', async () => {
    needsScreen()
    const folded = await send(session, { type: 'ui', chat: { state: 'button' } })
    const dom = (await send(session, { type: 'diag' })).dom
    expect(folded.chat.state === 'button' && dom.chat === null, `the card still shows behind its launcher: ${JSON.stringify(dom.chat?.rect)}`)
    expect(dom.composerSeat === null && typeof dom.editor !== 'object', `a composer stays mounted behind the launcher: ${JSON.stringify(dom.editor)}`)
    const button = dom.chatButton
    expect(button !== null && button.rect.width >= 32 && button.rect.width <= 48 && button.rect.height === button.rect.width, `launcher ${JSON.stringify(button)}`)
    const corner = dom.stage.x + dom.stage.width - (button.rect.x + button.rect.width) <= 16 && dom.stage.y + dom.stage.height - (button.rect.y + button.rect.height) <= 16
    expect(corner, `launcher ${JSON.stringify(button.rect)} is not at the bottom-right corner of ${JSON.stringify(dom.stage)}`)
    const reopened = await send(session, { type: 'ui', chat: { state: 'expanded' } })
    const after = (await send(session, { type: 'diag' })).dom
    expect(reopened.chat.state === 'expanded' && after.chat?.state === 'expanded' && after.chatButton === null, JSON.stringify(after.chat))
    return `launcher ${button.rect.width} px at ${button.rect.x},${button.rect.y} over a ${dom.stage?.width}x${dom.stage?.height} page area; reopened ${after.chat.rect.width}x${after.chat.rect.height}`
  })

  await step('a record that once hid the chat is ignored: it only ever folds', async () => {
    needsScreen()
    const stale = await send(session, { type: 'ui', chat: { enabled: false, state: 'button' } })
    expect(stale.chat.enabled === undefined, `the chat still carries an enable switch: ${JSON.stringify(stale.chat)}`)
    const dom = (await send(session, { type: 'diag' })).dom
    expect(dom.chat === null && dom.chatButton !== null, `expected only the launcher: ${JSON.stringify([dom.chat?.rect, dom.chatButton?.rect])}`)
    return `the launcher ${dom.chatButton.rect.width} px stays over a ${dom.stage?.width}x${dom.stage?.height} page area`
  })

  await step('leaving fullscreen', async () => {
    needsScreen()
    const value = await send(session, { type: 'ui', fullscreen: false })
    expect(value.fullscreen === false, JSON.stringify(value))
  })

  await step('the main composer reattaches after leaving fullscreen', async () => {
    needsScreen()
    const composer = (await send(session, { type: 'diag' })).mainComposer
    expect(composer?.bound === true, `the main Lexical editor is detached: ${JSON.stringify(composer)}`)
    return `main composer bound (draft ${composer.valueLength} chars, hint ${composer.placeholder ? 'shown' : 'hidden'})`
  })

  // ── screenshot ──
  await step('browser_screenshot behaves as the window visibility demands', async () => {
    needsScreen()
    const visibility = (await send(session, { type: 'diag' })).window.visibility
    const started = Date.now()
    // The refusal is the expected outcome in a hidden window, so it is caught here and judged below.
    const shot = await host.run(`return await ctx.get('sideBrowser').send(${JSON.stringify(session)}, ${JSON.stringify({ type: 'screenshot', maxWidth: 640, format: 'jpeg' })}, { timeoutMs: 45000 }).then((value) => ({ ok: true, value }), (error) => ({ ok: false, message: String(error && error.message) }))`)
    const elapsed = Date.now() - started
    expect(shot.ok, shot.error?.message ?? '')
    if (shot.value.ok === true) {
      const image = shot.value.value
      expect(/^data:image\/(jpeg|png);base64,/.test(image.dataUrl) && image.width <= 640, `${image.mime} ${image.width}x${image.height}`)
      return `captured ${image.mime} ${image.width}x${image.height} via ${image.source} in ${elapsed} ms (window ${visibility})`
    }
    expect(visibility === 'hidden', `the window is visible but the screenshot failed in ${elapsed} ms: ${shot.value.message}`)
    expect(elapsed < 30000 && /could not be captured|hidden|covered|snapshot/i.test(shot.value.message), `${elapsed} ms: ${shot.value.message}`)
    return `window hidden: refused in ${elapsed} ms, with guidance to read the page instead`
  })

  await step('no uncaught error was recorded in the window', async () => {
    const diag = await send(session, { type: 'diag' })
    expect(Array.isArray(diag.errors) && diag.errors.length === 0, JSON.stringify(diag.errors).slice(0, 600))
  })

  await step('the probe elements are gone', async () => {
    await evaluate(session, PROBE_REMOVE)
    const left = await evaluate(session, "({ probe: document.getElementById('__sb_probe') !== null, input: document.getElementById('__sb_probe_input') !== null })")
    expect(left.probe === false && left.input === false, JSON.stringify(left))
  })
} catch (error) {
  results.push('FAIL')
  console.log(`FAIL  ${error.message}`)
} finally {
  try {
    await restore()
  } catch (error) {
    results.push('FAIL')
    console.log(`  FAIL  restore  -> ${error.message}`)
  }
  host?.close()
  const count = (status) => results.filter((result) => result === status).length
  console.log(`\n${count('PASS')} passed, ${count('FAIL')} failed, ${count('SKIP')} skipped`)
  process.exit(count('FAIL') === 0 ? 0 : 1)
}
