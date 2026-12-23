// Evaluate an async function body inside the running DSH desktop app, in its Host realm,
// with the Host root Context as `ctx`. This is how the development handles of the plugin
// (`ctx.get('sideBrowser')`) are reached from a terminal.
//
// Needs the experimental Inspector of the desktop profile (enabled on this machine):
// `http://127.0.0.1:9230/json/list` lists a CDP target. Nothing here brings the DSH window
// to the front or types into it; the commands travel over the plugin's own channel.

const DEFAULT_PORT = 9230

/**
 * Connect to the inspector.
 * @param {object} [options]
 * @param {number} [options.port] - Inspector HTTP port.
 * @param {number} [options.timeoutMs] - Budget of one `run`.
 * @returns {Promise<{ run: (body: string) => Promise<{ ok: true, value: any } | { ok: false, error: { message: string, stack?: string } }>, close: () => void }>}
 */
export async function connect({ port = DEFAULT_PORT, timeoutMs = 120000 } = {}) {
  let list
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) })
    list = await response.json()
  } catch (error) {
    throw new Error(`the DSH Inspector does not answer on 127.0.0.1:${port} (${error.message}); is the DSH desktop app running with its experimental inspector enabled?`)
  }
  const target = list.find((item) => typeof item.webSocketDebuggerUrl === 'string')
  if (target === undefined) throw new Error(`the DSH Inspector on 127.0.0.1:${port} lists no debuggable target`)

  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = () => reject(new Error('the DSH Inspector WebSocket could not be opened'))
  })

  let sequence = 0
  const pending = new Map()
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data)
    if (message.id === undefined) return
    const waiter = pending.get(message.id)
    pending.delete(message.id)
    if (waiter === undefined) return
    if (message.error) waiter.reject(new Error(JSON.stringify(message.error)))
    else waiter.resolve(message.result)
  }
  ws.onclose = () => {
    for (const waiter of pending.values()) waiter.reject(new Error('the DSH Inspector connection closed'))
    pending.clear()
  }
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })

  await call('Runtime.enable')
  await call('DOM.enable')
  const { root } = await call('DOM.getDocument', { depth: 2 })
  // The first child of the first child of the document is the node that owns the Host root Context.
  const node = root.children?.[0]?.children?.[0]
  if (node === undefined) throw new Error('the Host CONTEXT node was not found in the inspector document')
  const { object } = await call('DOM.resolveNode', { backendNodeId: node.backendNodeId })

  /**
   * Run `body` as the body of `async function (ctx) { … }` bound to the Host root Context.
   * @param {string} body
   * @returns {Promise<{ ok: true, value: any } | { ok: false, error: { message: string, stack?: string, name?: string } }>}
   */
  const run = (body) => {
    const timer = AbortSignal.timeout(timeoutMs)
    const callPromise = call('Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration: `async function (body) {
        const ctx = this
        try {
          const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
          const value = await new AsyncFunction('ctx', body)(ctx)
          return { ok: true, value }
        } catch (error) {
          return { ok: false, error: { message: String(error && error.message), stack: String(error && error.stack), name: error && error.name } }
        }
      }`,
      arguments: [{ value: body }],
      returnByValue: true,
      awaitPromise: true,
    })
    const timeout = new Promise((_, reject) => {
      timer.addEventListener('abort', () => reject(new Error(`the Host did not answer within ${timeoutMs} ms`)), { once: true })
    })
    return Promise.race([callPromise, timeout]).then(
      (result) => {
        if (result.exceptionDetails !== undefined) {
          const detail = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text
          return { ok: false, error: { message: `the Host rejected the script: ${detail}` } }
        }
        return result.result.value
      },
      (error) => ({ ok: false, error: { message: error.message } }),
    )
  }

  return { run, close: () => ws.close() }
}
