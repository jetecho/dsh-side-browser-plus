// Run one script inside the running DSH desktop app, in its Host realm.
//
//   node scripts/host.mjs "<body>"            inline body of `async function (ctx) { … }`
//   node scripts/host.mjs path/to/script.js   a file holding that body
//
// `ctx` is the Host root Context, so optional services are read with `ctx.get('…')`.
// Examples (Git Bash: set MSYS_NO_PATHCONV=1 when a body contains slashes):
//   node scripts/host.mjs "return ctx.get('sideBrowser').windows()"
//   node scripts/host.mjs "const s = ctx.get('sideBrowser').windows().find((w) => w.desktop).sessions[0]; return await ctx.get('sideBrowser').send(s, { type: 'diag' }, { timeoutMs: 30000 })"
// In PowerShell, write the body to a file and pass its path: quotes and `$` in an inline body are easily mangled.
import { readFileSync, existsSync } from 'node:fs'
import { connect } from './lib/inspector.mjs'

const argument = process.argv[2]
if (argument === undefined) {
  console.error('usage: node scripts/host.mjs <script-file | inline body>')
  process.exit(2)
}

let host
try {
  host = await connect()
  const body = existsSync(argument) ? readFileSync(argument, 'utf8') : argument
  const reply = await host.run(body)
  console.log(JSON.stringify(reply, null, 1))
  process.exitCode = reply.ok ? 0 : 1
} catch (error) {
  console.error('ERR', error.message)
  process.exitCode = 1
} finally {
  host?.close()
}
