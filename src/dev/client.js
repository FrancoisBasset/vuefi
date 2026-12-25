const get = (id) => document.getElementById(id)
const canvas = get('screen'),
  context = canvas.getContext('2d', { alpha: false })
let app,
  frame,
  bytes,
  pixels,
  epoch,
  generation = 0,
  pending = false
const keys = new Map(
  Object.entries({
    ArrowUp: 65536,
    ArrowDown: 65537,
    ArrowLeft: 65538,
    ArrowRight: 65539,
    Escape: 65540,
    PageUp: 65541,
    PageDown: 65542,
    Tab: 9,
    Enter: 13,
    Backspace: 8
  })
)

function status(label, phase = '') {
  get('status').className = phase
  get('status').textContent = label
}
function message(text) {
  get('error').hidden = !text
  get('error').textContent = text
}
function display() {
  if (!app) return
  if (app.exited()) {
    message('Application exited. Press Restart to run again.')
    app = null
    return
  }
  const data = frame.data
  for (let i = 0; i < pixels.length; i++) {
    const color = pixels[i]
    data[4 * i] = color >>> 16
    data[4 * i + 1] = (color >>> 8) & 255
    data[4 * i + 2] = color & 255
    data[4 * i + 3] = 255
  }
  context.putImageData(frame, 0, 0)
}
function tick(step) {
  const d = new Date()
  return app.tick(
    d.getFullYear(),
    d.getMonth() + 1,
    d.getDate(),
    d.getHours(),
    d.getMinutes(),
    d.getSeconds(),
    step
  )
}
function snapshot() {
  if (!app || app.exited() || app.error_text()) return []
  const saved = []
  for (let i = 0; app.binding_size(i); ++i) {
    saved.push(new Uint8Array(app.memory.buffer, app.binding(i), app.binding_size(i)).slice())
  }
  return saved
}
async function restart(keep = false) {
  if (!bytes) return
  const id = ++generation
  const { instance } = await WebAssembly.instantiate(bytes)
  if (generation !== id) return
  const saved = keep ? snapshot() : []
  app = instance.exports
  const [width, height] = get('size').value.split('x').map(Number)
  canvas.width = width
  canvas.height = height
  tick(0)
  const offset = app.init(width, height)
  if (saved.length && saved.every((value, i) => value.length === app.binding_size(i))) {
    saved.forEach((value, i) => new Uint8Array(app.memory.buffer, app.binding(i), value.length).set(value))
    app.refresh()
  }
  pixels = new Uint32Array(app.memory.buffer, offset, width * height)
  frame = context.createImageData(width, height)
  message('')
  display()
  canvas.focus({ preventScroll: true })
}

get('restart').onclick = () => restart()
get('size').onchange = () => restart(true)
canvas.onkeydown = (event) => {
  if (!app || event.ctrlKey || event.metaKey || event.altKey || (event.shiftKey && event.key === 'Tab'))
    return
  const code = keys.get(event.key) ?? (event.key.length === 1 ? event.key.charCodeAt(0) : 0)
  if (!code) return
  event.preventDefault()
  app.key(code)
  display()
}
function pointer(event, pressed) {
  if (!app) return
  const r = canvas.getBoundingClientRect()
  app.pointer(
    Math.floor(((event.clientX - r.left) * canvas.width) / r.width),
    Math.floor(((event.clientY - r.top) * canvas.height) / r.height),
    pressed
  )
  display()
}
canvas.onpointerdown = (event) => {
  canvas.focus()
  if (!event.button) pointer(event, 1)
}
canvas.onpointermove = (event) => {
  if (pending) return
  pending = true
  requestAnimationFrame(() => {
    pending = false
    pointer(event, 0)
  })
}
canvas.onpointerleave = () => {
  if (app) {
    app.pointer(-1, -1, 0)
    display()
  }
}
setInterval(() => {
  if (app && tick(1)) display()
}, 1000)

const events = new EventSource('/events')
events.onerror = () => {
  epoch = undefined
  status('Reconnecting')
}
events.onmessage = async (event) => {
  const update = JSON.parse(event.data)
  const id = ++generation
  if (update.phase === 'building') return status('Compiling')
  if (update.phase === 'error') {
    status('Check your code', 'error')
    app = bytes = null
    return message(update.message)
  }
  try {
    const buffer = await (await fetch('/app.wasm')).arrayBuffer()
    if (generation !== id) return
    bytes = buffer
    status('Live · ' + update.ms + ' ms', 'ready')
    const compatible = epoch === update.epoch
    epoch = update.epoch
    await restart(compatible)
  } catch (e) {
    message(e.message)
    status('Error', 'error')
  }
}
