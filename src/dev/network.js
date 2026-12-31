// IO only. The compiled component owns the request, timer, progress,
// response, JSON parsing and the continuation on both targets.
const active = new WeakMap()
const profiles = new WeakMap()
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Only application requests pass through here. Live reload, the compiler
// and local-file reads must keep working when the simulated link is down.
export function setNetworkProfile(app, mode, online = true) {
  if (!app) return
  const profile = online ? mode : 'offline'
  profiles.set(app, profile)
  app.network_online?.(profile === 'offline' ? 0 : 1)
  if (profile === 'offline') closeRequests(app)
}
const utf8 = new TextEncoder()
const decode = new TextDecoder()

async function transfer(app, id, token, controller) {
  const current = () => !controller.signal.aborted && app.web_pending(id) === token
  const info = (index) => app.web_info(id, token, index)
  const memory = () => new Uint8Array(app.memory.buffer)
  const text = (ptr) => {
    const bytes = memory()
    return decode.decode(bytes.subarray(ptr, bytes.indexOf(0, ptr)))
  }
  const input = info(5)
  const size = info(6)
  function send(bytes, mode = 0) {
    if (mode === 2 && bytes.length >= size) throw new Error('URL too long')
    for (let i = 0; i < bytes.length; i += size) {
      if (app.web_pending(id) !== token) return false
      const chunk = bytes.subarray(i, i + size)
      memory().set(chunk, input)
      if (!app.web_input(id, token, chunk.length, mode)) return false
    }
    return true
  }
  try {
    if (profiles.get(app) === 'slow') {
      await wait(300)
      if (!current()) return
    }
    const [line, ...fields] = text(info(1)).split('\r\n')
    const method = line.split(' ')[0]
    const headers = new Headers()
    for (const field of fields) {
      if (!field) break
      const colon = field.indexOf(':')
      const name = field.slice(0, colon)
      if (!/^(host|connection|accept-encoding|content-length|user-agent)$/i.test(name))
        headers.append(name, field.slice(colon + 1).trim())
    }
    const length = info(3)
    const url = text(info(0))
    const options = {
      method,
      headers,
      body: length < 0 ? undefined : memory().slice(info(2), info(2) + length),
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      redirect: info(4) ? 'follow' : 'error',
      signal: controller.signal
    }
    let result = await fetch(url, options)
    if (!current()) return
    // CORS may allow Range but hide Content-Range. Discard the unverifiable
    // bytes and retry only a first image page, under the same token and limit.
    if (result.type === 'cors' && result.status === 206 && !result.headers.has('content-range') && info(8)) {
      await result.body?.cancel()
      if (!current()) return
      const full = new Headers(headers)
      full.delete('range')
      result = await fetch(url, { ...options, headers: full })
      if (!current()) return
      if (result.status === 206) throw new Error('Expected a complete image')
    }
    if (result.redirected && !send(utf8.encode(result.url), 2)) return
    // Fetch decodes the body. CORS can expose the compressed Content-Length
    // while hiding Content-Encoding. Keep the header for the application,
    // but let the reader signal EOF when the decoded length is unknown.
    const encoding = result.headers.get('content-encoding')
    const decoded = encoding === null ? result.type === 'cors' : encoding.toLowerCase() !== 'identity'
    let response = 'HTTP/1.1 ' + result.status + ' ' + result.statusText + '\r\n'
    for (const [key, value] of result.headers) {
      if (['transfer-encoding', 'content-encoding'].includes(key)) continue
      response += key + ': ' + value + '\r\n'
    }
    if (!send(utf8.encode(response + '\r\n'), decoded ? 4 : 0)) return
    const reader = result.body?.getReader()
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        // Firmware stops reading when the consumer's window fills. Match
        // this backpressure in the preview without buffering the rest.
        for (let from = 0; from < value.length;) {
          if (!current()) return
          const room = info(7)
          if (!room) {
            await wait(12)
            continue
          }
          // Approximate 64 KiB/s per request, in slices small enough for
          // cancellation, profile switches and progress to stay responsive.
          const slow = profiles.get(app) === 'slow'
          const end = Math.min(value.length, from + (slow ? Math.min(4096, room) : room))
          if (slow) {
            await wait(((end - from) * 1000) / 65536)
            if (!current()) return
          }
          if (!send(value.subarray(from, end))) return
          from = end
        }
      }
    }
    if (current()) app.web_input(id, token, 0, 1)
  } catch {
    if (current()) app.web_input(id, token, 0, 3)
  } finally {
    controller.abort()
  }
}

export function pollRequests(app) {
  if (!app?.web_pending || profiles.get(app) === 'offline') return
  let slots = active.get(app)
  if (!slots) active.set(app, (slots = []))
  for (let id = 0; ; id++) {
    const token = app.web_pending(id)
    if (token < 0) break
    if ((slots[id]?.token ?? 0) === token) continue
    slots[id]?.controller.abort()
    if (!token) {
      slots[id] = null
      continue
    }
    const controller = new AbortController()
    slots[id] = { token, controller }
    void transfer(app, id, token, controller)
  }
}
export function closeRequests(app) {
  for (const slot of active.get(app) ?? []) slot?.controller.abort()
  active.delete(app)
}
