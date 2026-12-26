// Load client.js the way the DSH window does (a lazy factory in the module table), call apply()
// with fake services, and check the registrations and the answers that need no real page.
// Nothing here touches the running DSH: this is the offline regression check.
//
//   node scripts/harness.mjs [path/to/client.js] [--web]
//
// --web boots the fallback carrier of a plain web page (no desktop bridge) instead of the
// Electron one. Exit code 1 when any check fails.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const web = args.includes('--web')
const clientPath = resolve(args.find((argument) => !argument.startsWith('--')) ?? resolve(here, '..', 'client.js'))
const manifest = JSON.parse(readFileSync(resolve(here, '..', 'package.json'), 'utf8'))

let failed = 0
let passed = 0

/** Record one check. */
function check(ok, label, detail) {
  if (ok) passed++
  else failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail !== undefined ? `  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`)
}

/** @returns {Promise<{ error: Error } | { value: any }>} */
const attempt = async (fn) => {
  try { return { value: await fn() } } catch (error) { return { error } }
}

/**
 * Boot the client half in a mock window.
 * @param {boolean} desktop - whether the window exposes the desktop bridge.
 */
async function boot(desktop) {
  const disposers = []
  const registered = []
  const services = {}
  const ctx = {
    effect(fn) { const disposer = fn(); if (typeof disposer === 'function') disposers.push(disposer); return disposer },
    inject(deps, callback) {
      const scope = Object.create(ctx)
      for (const dependency of deps) scope[dependency] = services[dependency]
      const disposer = callback(scope)
      if (typeof disposer === 'function') disposers.push(disposer)
    },
    get(name) { return services[name] },
    locale: { bind: () => (key, params) => key + (params ? ' ' + JSON.stringify(params) : ''), register: () => () => {} },
    sidebarRightTabs: { register: (definition) => { registered.push(['tab', definition]); return () => {} } },
    sidebarRight: {
      openTabs: { getSnapshot: () => [{ sessionId: 's1', tabId: 't1' }] },
      mounted: { getSnapshot: () => 's1' },
      isExpanded: () => true, toggleExpanded() {}, focus() {}, isFullscreen: () => false,
      enterFullscreen() {}, exitFullscreen() {}, openTab() {}, close() {},
    },
    slots: {
      inject(name, factory) { registered.push(['inject', name]); const disposer = factory(); if (typeof disposer === 'function') disposers.push(disposer); return disposer },
      register(options) { registered.push(['register', options.name, options]); return () => {} },
    },
  }
  services.workspaces = { list: { getSnapshot: () => ({ phase: 'ready', items: [] }), subscribe: () => () => {} } }
  // Every poll answers at once with no command, and every other call succeeds.
  services.connection = { rpc: { call: async (_channel, endpoint) => ({ ok: true, value: endpoint === 'poll' ? {} : true }) } }
  services.uiWorkspace = { openWorkspace() {} }
  const React = {
    createElement: () => ({}), Fragment: 'f',
    useState: (initial) => [initial, () => {}], useEffect: () => {}, useLayoutEffect: () => {}, useRef: (initial) => ({ current: initial }), useId: () => 'id',
  }
  const document = {
    getElementById: () => null,
    querySelectorAll: () => [],
    createElement: () => ({ style: {}, dataset: {}, setAttribute() {}, addEventListener() {}, remove() {}, classList: { add() {}, remove() {} } }),
    head: { append() {} },
    addEventListener() {}, removeEventListener() {}, visibilityState: desktop ? 'visible' : 'visible',
  }
  let plugin
  // `window` is `globalThis` in a page; the loader stores the definition and the factory runs lazily.
  const sandbox = {
    __ModuleLoader__: { load: (module) => { plugin = module.factory((name) => { if (name === 'react') return React; throw new Error('unexpected require: ' + name) }) } },
    // The real DSH window does not set this test-only switch; the harness opts in to drive the channel directly.
    __dshSideBrowserTest: true,
    location: { origin: 'dsh-app://app' }, addEventListener() {}, removeEventListener() {}, innerWidth: 1920, innerHeight: 1078,
    globalThis: null, document, console, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {} },
    AbortController, AbortSignal, ResizeObserver: class { observe() {} disconnect() {} }, Promise, Map, Set, JSON, Math, Date, Number, String, Object, Array, Error, URL,
    btoa: (text) => Buffer.from(text, 'binary').toString('base64'),
  }
  sandbox.globalThis = sandbox
  sandbox.window = sandbox
  vm.createContext(sandbox)
  vm.runInContext(readFileSync(clientPath, 'utf8'), sandbox, { filename: 'client.js' })
  if (plugin === undefined) throw new Error('client.js did not register a lazy factory with window.__ModuleLoader__')
  if (desktop) {
    let count = 0
    sandbox.dshDesktop = { protocolVersion: 1, browser: {
      acquire: async () => ({ lease: 'lease' + ++count, partition: 'persist:inmem/browser/x' }),
      release: async () => {}, onOpenRequested: () => () => {},
    } }
  }
  plugin.apply(ctx)
  return { ctx, registered, services, sandbox, plugin, disposers }
}

const mode = web ? 'web fallback carrier' : 'desktop (Electron) carrier'
console.log(`== ${mode} ==`)
const { registered, sandbox, plugin, disposers } = await boot(!web)
const name = manifest.name

check(JSON.stringify(plugin.inject) === JSON.stringify(['slots', 'locale', 'sidebarRight', 'sidebarRightTabs']), 'inject lists exactly the required services', plugin.inject)

const tab = registered.filter((entry) => entry[0] === 'tab').map((entry) => entry[1])
check(tab.length === 1, 'one Sidebar tab type is registered')
if (tab[0] !== undefined) {
  check(tab[0].id === name && tab[0].kind === 'browser', 'the tab type takes the `browser` kind under the package name', { id: tab[0].id, kind: tab[0].kind })
  check(tab[0].priority === 'extension' && tab[0].multiple === true, 'priority `extension` with several tabs per Session', { priority: tab[0].priority, multiple: tab[0].multiple })
  check(tab[0].keepMounted === !web, web ? 'a web page does not keep background tabs mounted' : 'a desktop window keeps background tabs mounted', tab[0].keepMounted)
  const guide = tab[0].guide ?? []
  check(guide.length === 1 && guide[0].commandId === 'browser.new', 'the guide entry opens a tab through `browser.new`', guide.map((entry) => `${entry.id}:${entry.commandId}`))
}

const body = registered.find((entry) => entry[0] === 'register' && entry[1] === 'sidebar.right.pane.tab')
const title = registered.find((entry) => entry[0] === 'register' && entry[1] === 'sidebar.right.pane.tab.title')
check(body !== undefined && title !== undefined, 'the tab body and the tab title are registered')
check(body?.[2].key === name && title?.[2].key === name, 'both registrations are keyed by the package name', { body: body?.[2].key, title: title?.[2].key })

const face = body[2].inject('s1')
check(typeof face.keyedHooks?.browserState === 'function', 'the body face exposes the `browserState` keyed hook')
check(['mount', 'loadUrl', 'restore', 'goBack', 'goForward', 'reload', 'setView'].every((key) => typeof face[key] === 'function'), 'the body face carries the tab operations')
// The hook is a seat the title subscribes to: empty until a tab mounts, never a throw.
check(title[2].inject('s1').keyedHooks.browserState('t1') === undefined, 'the `browserState` hook is empty before a tab mounts')

// No container in the mock DOM: mount must fail loudly, the same way the shipped browser does.
const signal = new AbortController().signal
const mount = await attempt(async () => face.mount({ tabId: 't1', signal, viewportId: 'missing', initialUrl: 'http://127.0.0.1:5173/', openTab() {} }))
check(mount.error !== undefined && /content container is not mounted/.test(mount.error.message), 'mount without its container fails loudly', mount.value)

const debug = sandbox.__dshSideBrowser
check(debug !== undefined && debug.desktop === !web, 'the debug hook reports the carrier', debug?.desktop)
check(debug?.tabs instanceof Map, 'the debug hook exposes the per-Session tabs')

const commands = [
  ['tabs list', { type: 'tabs' }, (reply) => Array.isArray(reply?.tabs) && reply.tabs.length === 1 && reply.tabs[0].mode === 'normal' && reply.tabs[0].active === true, 'one normal-mode tab is active'],
  ['refuse a file: address', { type: 'navigate', url: 'file:///C:/x' }, (reply) => /not an accepted address/.test(reply?.error ?? ''), 'the address is refused with its reason'],
  ['refuse credentials in the address', { type: 'navigate', url: 'http://user:secret@127.0.0.1:5173/' }, (reply) => /not an accepted address/.test(reply?.error ?? ''), 'the address is refused'],
  ['unknown command', { type: 'nope' }, null, 'the command is rejected'],
]
for (const [label, command, accept] of commands) {
  const reply = await attempt(() => debug.debug(command))
  const ok = accept === null ? reply.error !== undefined && /cannot run/.test(reply.error.message) : reply.error === undefined && accept(reply.value)
  check(ok, label, reply.error?.message ?? reply.value)
}

// Free-size view state round-trips through the command channel without a page.
const view = await attempt(() => debug.debug({ type: 'viewport', mode: 'free', width: 390, height: 844, scale: 'width' }))
check(view.error === undefined && view.value?.mode === 'free' && view.value?.viewport?.width === 390 && view.value?.viewport?.height === 844 && view.value?.viewport?.scale === 'width',
  'a free-size viewport is stored and reported', view.error?.message ?? view.value)
if (view.error === undefined) {
  // 20 px is below the smallest viewport the toolbar offers; the value is clamped, never dropped.
  const clamped = await attempt(() => debug.debug({ type: 'viewport', mode: 'free', width: 20, height: 100000, scale: 1 }))
  check(clamped.error === undefined && clamped.value?.viewport?.width >= 200 && clamped.value?.viewport?.height <= 7680, 'viewport sizes are clamped to the accepted range', clamped.error?.message ?? clamped.value)
  const normal = await attempt(() => debug.debug({ type: 'viewport', mode: 'normal' }))
  check(normal.error === undefined && normal.value?.mode === 'normal', 'the normal mode returns', normal.error?.message ?? normal.value)
  // A tool's viewport is for its own tab: it must not choose what new tabs start from. (It used to, and a
  // size set for a screenshot became the default for new tabs in every session.)
  const afterTool = await attempt(() => debug.debug({ type: 'ui' }))
  check(afterTool.error === undefined && afterTool.value?.sizePicked === false && afterTool.value?.defaults?.width !== 390,
    'a tool-set size does not become the default for new tabs', afterTool.error?.message ?? afterTool.value)
}

// Selecting a page element for the chat. The face carries both operations, and without a displayed
// page a pick refuses at once and never leaves the tab marked as picking.
check(['pickElement', 'cancelPick'].every((key) => typeof face[key] === 'function'), 'the body face carries the pick operations')
const controller = debug.tabs.get('s1')?.controllers.get('t1')
check(controller !== undefined, 'a tab whose mount failed still has its controller')
const pick = await attempt(() => face.pickElement('t1'))
check(pick.error !== undefined && /cannot drive the page|no page open/.test(pick.error.message), 'a pick refuses without a page', pick.error?.message ?? pick.value)
check(controller?.getSnapshot().picking === false, 'a refused pick leaves the tab not picking', controller?.getSnapshot().picking)
face.cancelPick('t1', 'test')
const pickHandle = await attempt(() => debug.debug({ type: 'ui', pick: 'start' }))
check(pickHandle.error === undefined && pickHandle.value?.picking === false && typeof pickHandle.value.pickError === 'string',
  'the ui handle reports a pick that could not start', pickHandle.error?.message ?? pickHandle.value)
const unknown = await attempt(() => face.pickElement('no-such-tab'))
check(unknown.error === undefined && unknown.value?.status === 'cancelled', 'a pick on a tab that does not exist is cancelled', unknown.error?.message ?? unknown.value)

const disposal = await attempt(async () => {
  for (const disposer of disposers.reverse()) await disposer()
})
check(disposal.error === undefined, 'every registered resource disposes cleanly', disposal.error?.message)

console.log(`${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
