// Hash history for the local preview. The same native code as the EFI
// decides if a navigation is allowed, and which URL it actually reached.
const INIT = 0,
  PUSH = 1,
  GO = 3,
  BROWSER = 5,
  CANCEL = 6

function read(app, ptr) {
  const view = new Uint16Array(app.memory.buffer, ptr, app.route_capacity())
  const n = view.indexOf(0)
  return String.fromCharCode(...(n < 0 ? view : view.subarray(0, n)))
}
function input(app, url) {
  const out = new Uint16Array(app.memory.buffer, app.route_buffer(), app.route_capacity())
  if (url.length >= out.length || url.includes('\0')) url = 'invalid'
  for (let i = 0; i < url.length; i++) out[i] = url.charCodeAt(i)
  out[url.length] = 0
}

export function routeBridge(host, current, display) {
  const { history, location } = host
  const session = host.performance.timeOrigin
  const address = () => location.hash.slice(1) || '/'
  const state = () => (history.state?.vuefi?.session === session ? history.state.vuefi : null)
  // Positions survive a full reload. Native tokens are scoped to this
  // document and are preserved only across a hot rebuild.
  const index = () =>
    Number.isSafeInteger(history.state?.vuefi?.position) ? history.state.vuefi.position : null
  let position = 0,
    expected = null,
    saved = null,
    last = ''
  const changes = []
  const signature = () => location.hash + '|' + (state()?.token ?? '')
  function replace(token, url, push = false) {
    const data = { vuefi: { session, token, position } }
    if (push) history.pushState(data, '', '#' + url)
    else history.replaceState(data, '', '#' + url)
    last = signature()
  }
  function flush() {
    // Traversals are asynchronous. A later push must wait for popstate
    // or the browser would truncate the wrong forward history.
    while (!expected && changes.length) {
      const { mode, delta, token, url } = changes.shift()
      if (mode === GO && delta) {
        position += delta
        expected = { token, url }
        history.go(delta)
      } else if (mode === CANCEL && delta) {
        expected = { token, url }
        history.go(-delta)
      } else {
        if (mode === PUSH) position++
        if (mode === BROWSER) position += delta
        if (mode === INIT) position = index() ?? 0
        replace(token, url, mode === PUSH)
      }
    }
  }
  function sync() {
    const app = current()
    if (!app?.route_count_events) return
    const count = app.route_count_events()
    for (let i = 0; i < count; i++) {
      const ptr = app.route_read_event(i)
      const [mode, delta, token] = new Int32Array(app.memory.buffer, ptr, 3)
      changes.push({ mode, delta, token, url: read(app, ptr + 12) })
    }
    app.route_ack()
    flush()
  }
  function browse() {
    const app = current()
    if (!app?.route_pop || last === signature()) return
    last = signature()
    if (expected) {
      replace(expected.token, expected.url)
      expected = null
      flush()
      return
    }
    const destination = index() ?? position + 1
    input(app, address())
    app.route_pop(state()?.token ?? 0, destination - position)
    display()
  }
  host.addEventListener('popstate', browse)
  host.addEventListener('hashchange', browse)
  return {
    sync,
    save() {
      const app = current()
      if (!app) return
      saved = app.route_size
        ? {
            index: app.route_position(),
            entries: Array.from({ length: app.route_size() }, (_, i) => ({
              url: read(app, app.route_saved(i)),
              token: app.route_serial_at(i),
              scroll: app.route_scroll_at(i)
            }))
          }
        : null
    },
    prepare() {
      expected = null
      changes.length = 0
      const app = current()
      if (app?.route_buffer) input(app, address())
    },
    restore() {
      const app = current()
      if (
        saved &&
        app.route_keep &&
        app.route_size() === 1 &&
        saved.entries[saved.index]?.url === read(app, app.route_url())
      ) {
        saved.entries.forEach(({ url, token, scroll }, i) => {
          input(app, url)
          app.route_keep(i, token, scroll, Number(i === saved.index))
        })
        app.route_kept()
      }
      saved = null
    }
  }
}
