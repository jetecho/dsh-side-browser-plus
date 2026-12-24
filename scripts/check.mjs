// Offline checks of the bundle: syntax of every script, the manifest and its exported resources,
// the display metadata, and the mock regression (scripts/harness.mjs) in both carriers.
// Nothing here touches the running DSH.
//
//   node scripts/check.mjs
//
// Exit code 1 when a check fails. The NOTES section lists conformance facts worth a look
// (see AGENTS.md, section 7) without failing the build.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const read = (path) => readFileSync(join(root, path), 'utf8')
const exists = (path) => {
  try { return statSync(join(root, path)).isFile() } catch { return false }
}

let failed = 0
let passed = 0

function check(ok, label, detail) {
  if (ok) passed++
  else failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail !== undefined ? `  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`)
}

// ── syntax ──
const scripts = ['index.js', 'client.js', ...readdirSync(here, { recursive: true }).map((entry) => join('scripts', entry).replaceAll('\\', '/'))
  .filter((entry) => /\.(mjs|js)$/.test(entry) && statSync(join(root, entry)).isFile())]
for (const script of scripts) {
  const result = spawnSync(process.execPath, ['--check', join(root, script)], { encoding: 'utf8' })
  check(result.status === 0, `syntax ${script}`, (result.stderr ?? '').split('\n').filter(Boolean).slice(0, 3).join(' | '))
}

// ── manifest ──
let manifest
try { manifest = JSON.parse(read('package.json')) } catch (error) { console.log(`FAIL  package.json parses  -> ${error.message}`); failed++; }

if (manifest !== undefined) {
  const name = manifest.name
  check(typeof name === 'string' && name.startsWith('@'), 'package.json names the bundle', name)
  check(manifest.private !== true && manifest.type === 'module' && manifest.publishConfig?.access === 'public',
    'the bundle is a publishable ES module (no private flag, public npm access)')
  check(manifest.dsh?.bundle?.patch === './cordis.patch.yml' && exists('cordis.patch.yml'), 'the bundle declares its Loader patch')
  check(read('cordis.patch.yml').includes(String(name)), 'the Loader patch inserts a row named after the package')
  check(Array.isArray(manifest.dsh?.client?.inject) && manifest.dsh.client.inject.every((entry) => typeof entry === 'string'), 'the Client half declares the packages it activates after')

  const exports = manifest.exports ?? {}
  const targets = { '.': './index.js', './client': './client.js', './icon': './icon.svg' }
  for (const [key, target] of Object.entries(targets)) check(exports[key] === target && exists(target), `export ${key} -> ${target}`)
  check(exports['./locale/*.json'] === './locale/*.json', 'locale files are exported')

  // The browser artifact registers a lazy factory whose id equals the package name.
  check(typeof name === 'string' && read('client.js').includes(`load({\n  id: '${name}'`) || read('client.js').includes(`id: '${name}'`), 'the Client factory id equals the package name')
  check(/export function apply\(ctx/.test(read('index.js')), 'the Host entry exports apply(ctx, config)')

  const engine = manifest.engines?.dsh
  check(typeof engine === 'string' && engine.trim() !== '', 'engines.dsh declares the supported DSH versions', engine)

  // `files` does not filter a linked directory, but it decides what a packed bundle ships.
  const top = readdirSync(root)
  for (const entry of manifest.files ?? []) {
    // An entry may name a directory (`docs`), a file, or a glob inside one (`locale/*.json`).
    const slash = entry.lastIndexOf('/')
    const directory = slash < 0 ? '.' : entry.slice(0, slash)
    const base = slash < 0 ? entry : entry.slice(slash + 1)
    const listDirectory = () => {
      try { return readdirSync(join(root, directory)) } catch { return [] }
    }
    const pattern = base.includes('*') ? new RegExp('^' + base.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*') + '$') : undefined
    const found = pattern !== undefined ? listDirectory().some((item) => pattern.test(item)) : slash < 0 ? top.includes(entry) : listDirectory().includes(base)
    check(found, `files entry resolves: ${entry}`)
  }
  for (const required of ['index.js', 'client.js', 'cordis.patch.yml']) check((manifest.files ?? []).includes(required), `files lists ${required}`)
  const localeExported = (manifest.files ?? []).some((entry) => entry.startsWith('locale'))
  check(localeExported, 'files lists the locale files')
}

// ── display metadata ──
const localeFiles = readdirSync(join(root, 'locale')).filter((file) => file.endsWith('.json'))
check(localeFiles.includes('en.json') && localeFiles.length >= 2, 'locale files exist (English plus at least one more)', localeFiles)
const details = []
for (const file of localeFiles) {
  let data
  try { data = JSON.parse(read(join('locale', file))) } catch (error) { check(false, `locale/${file} parses`, error.message); continue }
  const meta = data.meta ?? {}
  check(typeof meta.title === 'string' && meta.title.trim() !== '' && typeof meta.description === 'string' && meta.description.trim() !== '',
    `locale/${file} carries meta.title and meta.description`)
  if (meta.detail !== undefined) details.push([file, meta.detail])
}
for (const [file, detail] of details) {
  const valid = typeof detail === 'string' && /\.md$|\.markdown$/.test(detail) && !detail.startsWith('/') && !detail.includes('..')
  check(valid && exists(detail), `locale/${file} meta.detail names an existing document`, detail)
}

// ── icon ──
const iconPath = manifest?.exports?.['./icon'] ?? './icon.svg'
if (exists(iconPath)) {
  const icon = read(iconPath)
  const bytes = Buffer.byteLength(icon)
  check(/^<svg[\s>]/.test(icon.trim()) && /<\/svg>\s*$/.test(icon), 'the icon is one SVG document')
  check(bytes <= 256 * 1024, 'the icon stays within 256 KiB', bytes)
  check(!/<(style|text|script|foreignObject|image)\b/i.test(icon) && !/\son[a-z]+=/i.test(icon), 'the icon is self-contained geometry (no style, text, script, image or handlers)')
} else check(false, `icon exists: ${iconPath}`)

// ── mock regression ──
for (const mode of [[], ['--web']]) {
  const result = spawnSync(process.execPath, [join(here, 'harness.mjs'), ...mode], { encoding: 'utf8', cwd: root })
  const summary = (result.stdout ?? '').trim().split('\n').at(-1)
  check(result.status === 0, `harness ${mode.length === 0 ? 'desktop' : 'web'} carrier: ${summary}`)
  if (result.status !== 0) console.log((result.stdout + result.stderr).split('\n').filter((line) => line.startsWith('FAIL') || /Error/.test(line)).slice(0, 8).join('\n'))
}

// ── conformance notes (never fail) ──
console.log('\nNOTES')
const client = read('client.js')
const nonAlias = [...client.matchAll(/--dsw-(?!alias-)[a-z0-9-]+/g)].map((match) => match[0])
const count = (pattern) => (client.match(pattern) ?? []).length
console.log(`  client.js lines: ${client.split('\n').length}; index.js lines: ${read('index.js').split('\n').length}`)
console.log(`  theme tokens outside --dsw-alias-*: ${nonAlias.length} (${[...new Set(nonAlias)].join(', ')})`)
console.log(`  Client packages required as modules: ${count(/require\('@deepseek-ai\//g)} (the docs allow none)`)
console.log(`  nodes appended to document.body by the plugin: ${count(/document\.body\.(append|appendChild|prepend|insertBefore)/g)}`)
console.log(`  localStorage use: ${count(/localStorage\./g)}; ctx.effect registrations: ${count(/\.effect\(/g)}`)
// The docs want every registration made in apply() through ctx.effect (or ctx.on), so unload removes it.
const host = read('index.js').split('\n')
const registrations = host.filter((line) => /tools\.register\(/.test(line))
const wrapped = registrations.filter((line) => /\.effect\(/.test(line))
console.log(`  Host tool registrations on a line that also calls ctx.effect: ${wrapped.length} of ${registrations.length}`)
console.log(`  engines.dsh: ${manifest?.engines?.dsh}`)
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
