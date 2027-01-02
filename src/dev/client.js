import { pollRequests, closeRequests, setNetworkProfile } from './network.js'
import { paintFrame } from './frames.js'
import { snapshot, restore, applyStyles } from './state.js'
import { routeBridge } from './routes.js'

const get = (id) => document.getElementById(id)
const canvas = get('screen'),
  context = canvas.getContext('2d', { alpha: false })
let app,
  frame,
  program,
  pixels,
  epoch,
  suspended = [],
  generation = 0,
  pending = 0,
  movement
let audio,
  audioEnd = 0,
  audioRevision = -1,
  lastFrame = 0,
  nextSample = 0
const playing = new Set()
const routes = routeBridge(window, () => app, display)

const link = get('link')
const traffic = get('traffic')
link.value = document.documentElement.dataset.network ?? 'auto'
let nextReading = 0
function applyLink() {
  setNetworkProfile(app, link.value, navigator.onLine)
}
function updateTraffic(now) {
  if (!app?.network_stat || now < nextReading) return
  nextReading = now + 250
  const [total, pending, failures, kib] = [0, 1, 2, 3].map((i) => app.network_stat(i))
  const line = `${total} HTTP · ${pending} active · ${failures} failed · ${kib} KiB`
  if (traffic.textContent !== line) traffic.textContent = line
}

function stopAudio() {
  for (const node of playing) node.stop()
  playing.clear()
  audioEnd = 0
  audioRevision = -1
}
// Browsers require a user gesture before the first sound. The preview
// schedules PCM mixed in WebAssembly, with no second decoder or media URL.
async function enableSound() {
  if (!app?.pcm || !window.AudioContext) return
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') await audio.resume()
  } catch {
    status('Sound unavailable', 'error')
  }
}
function sound() {
  if (!audio || audio.state !== 'running' || !app?.pcm) return
  const revision = app.audio_revision()
  if (revision !== audioRevision) {
    stopAudio()
    audioRevision = revision
  }
  const now = audio.currentTime
  if (audioEnd <= now) {
    audioEnd = now
    nextSample = app.sound_clock()
  }
  const frames = 2048
  while (audioEnd < now + 0.08) {
    const ptr = app.pcm(frames, (nextSample - app.sound_clock()) | 0)
    if (!ptr) break
    const pcm = new Int16Array(app.memory.buffer, ptr, 2 * frames)
    const data = audio.createBuffer(2, frames, 48000)
    for (let i = 0; i < 2; ++i) {
      const channel = data.getChannelData(i)
      for (let j = 0; j < frames; ++j) channel[j] = pcm[2 * j + i] / 32768
    }
    const node = audio.createBufferSource()
    node.buffer = data
    node.connect(audio.destination)
    playing.add(node)
    node.onended = () => playing.delete(node)
    node.start(audioEnd)
    audioEnd += data.duration
    nextSample += frames
  }
}
function animate(now) {
  if (!app?.advance) return
  const elapsed = Math.max(0, Math.floor(now - lastFrame))
  lastFrame += elapsed
  if (elapsed && app.advance(elapsed)) display()
  pollRequests(app)
  updateTraffic(now)
  sound()
  animation = requestAnimationFrame(animate)
}
let animation = 0
const keys = new Map(
  Object.entries({
    ArrowUp: 65536,
    ArrowDown: 65537,
    ArrowLeft: 65538,
    ArrowRight: 65539,
    Escape: 65540,
    PageUp: 65541,
    PageDown: 65542,
    Home: 65543,
    End: 65544,
    Delete: 65545,
    Insert: 65546,
    Tab: 9,
    Enter: 13,
    Backspace: 8
  })
)
for (let i = 1; i <= 12; ++i) keys.set('F' + i, 65546 + i)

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
    stopAudio()
    message('Application exited. Press Restart to run again.')
    app = null
    return
  }
  routes.sync()
  paintFrame(context, frame, pixels)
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
async function restart(keep = false, next = program, id = ++generation) {
  if (!next) return
  const { instance } = await WebAssembly.instantiate(next.bytes, {
    vuefi: {
      random(ptr, size) {
        try {
          crypto.getRandomValues(new Uint8Array(instance.exports.memory.buffer, ptr, size))
          return 1
        } catch {
          return 0
        }
      },
      read(file, position, bytes, pointer) {
        // Only a declared large movie imports this synchronous local IO.
        // Keep binary bytes intact without decoding them as Unicode.
        try {
          const request = new XMLHttpRequest()
          request.open('GET', `/media/${file}?v=${next.revision}`, false)
          request.overrideMimeType('text/plain; charset=x-user-defined')
          request.setRequestHeader('Range', `bytes=${position}-${position + BigInt(bytes) - 1n}`)
          request.send()
          if (request.status !== 206 || request.responseText.length !== bytes) return 0
          const destination = new Uint8Array(instance.exports.memory.buffer, pointer, bytes)
          const text = request.responseText
          for (let i = 0; i < bytes; i++) destination[i] = text.charCodeAt(i)
          return 1
        } catch {
          return 0
        }
      }
    }
  })
  if (generation !== id) return
  if (next.styles && !applyStyles(instance.exports, next.styles, false))
    throw new Error('Invalid style update.')
  program = next
  epoch = next.epoch
  const saved = keep ? (app ? snapshot(app) : suspended) : []
  routes.save()
  suspended = []
  cancelAnimationFrame(animation)
  stopAudio()
  closeRequests(app)
  app?.unmount?.()
  app = instance.exports
  const [width, height] = get('size').value.split('x').map(Number)
  canvas.width = width
  canvas.height = height
  tick(0)
  link.hidden = !app.network_online
  traffic.hidden = !app.network_stat
  nextReading = 0
  applyLink()
  routes.prepare()
  const offset = app.init(width, height)
  routes.restore()
  restore(app, saved)
  pixels = new Uint32Array(app.memory.buffer, offset, width * height)
  frame = context.createImageData(width, height)
  message('')
  display()
  if (app?.advance) {
    lastFrame = performance.now()
    animation = requestAnimationFrame(animate)
  }
  canvas.focus({ preventScroll: true })
}

for (const event of ['online', 'offline']) window.addEventListener(event, applyLink)
link.onchange = applyLink

get('restart').onclick = () => restart()
get('size').onchange = () => restart(true)
function modifiers(event) {
  return (
    Number(event.shiftKey) |
    (Number(event.ctrlKey) << 1) |
    (Number(event.altKey) << 2) |
    (Number(event.metaKey) << 3)
  )
}
function keyboard(event, down) {
  if (!app) return
  const code = keys.get(event.key) ?? (event.key.length === 1 ? event.key.charCodeAt(0) : 0)
  if (!code || event.isComposing) return
  // Leave navigation, address bar and developer tools to the host.
  if ((event.ctrlKey || event.metaKey) && /^[lrtw+]$/i.test(event.key)) return
  if (event.altKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) return
  event.preventDefault()
  if (down) enableSound()
  app.key_event(code, modifiers(event), down ? (event.repeat ? 2 : 1) : 0)
  display()
}
canvas.onkeydown = (event) => keyboard(event, true)
canvas.onkeyup = (event) => keyboard(event, false)
canvas.onblur = () => {
  if (app) {
    app.release_keys()
    display()
  }
}
let cursorPixels, cursorUrl
function cursorStyle(kind) {
  const fallback =
    [
      'default',
      'pointer',
      'text',
      'crosshair',
      'move',
      'grab',
      'grabbing',
      'ew-resize',
      'ns-resize',
      'none',
      'not-allowed'
    ][kind] || 'default'
  const asset = app.cursor_asset,
    ptr = asset?.(0)
  if (!ptr) return fallback
  const pixels = new Uint8ClampedArray(app.memory.buffer, ptr, asset(1) * asset(2) * 4)
  if (!cursorPixels || cursorPixels.buffer !== pixels.buffer || cursorPixels.byteOffset !== ptr) {
    const stamp = document.createElement('canvas')
    stamp.width = asset(1)
    stamp.height = asset(2)
    stamp.getContext('2d').putImageData(new ImageData(pixels, stamp.width, stamp.height), 0, 0)
    cursorUrl = stamp.toDataURL()
    cursorPixels = pixels
  }
  return 'url("' + cursorUrl + '") ' + asset(3) + ' ' + asset(4) + ', ' + fallback
}
let lastInput = 0
function pointer(event, pressed, wheel = 0, horizontal = false) {
  if (!app) return
  const r = canvas.getBoundingClientRect()
  app.event_time(Math.floor(event.timeStamp - lastInput))
  lastInput = event.timeStamp
  const kind = app.pointer_input(
    Math.floor(((event.clientX - r.left) * canvas.width) / r.width),
    Math.floor(((event.clientY - r.top) * canvas.height) / r.height),
    pressed,
    wheel,
    event.pointerType === 'touch' || event.pointerType === 'pen' ? 1 : 0,
    modifiers(event) | (horizontal ? 16 : 0)
  )
  canvas.style.cursor = cursorStyle(kind)
  display()
}
function cancelMove() {
  cancelAnimationFrame(pending)
  pending = 0
  movement = null
}
canvas.onpointerdown = (event) => {
  enableSound()
  cancelMove()
  canvas.focus()
  if (!event.button) {
    canvas.setPointerCapture(event.pointerId)
    pointer(event, 1)
  } else if (event.button === 2) pointer(event, 3)
}
canvas.onpointerup = (event) => {
  if (event.button === 3 || event.button === 4) return // History belongs to the browser.
  cancelMove()
  pointer(event, 0)
}
canvas.onpointercancel = (event) => {
  cancelMove()
  pointer(event, 5)
}
canvas.oncontextmenu = (event) => event.preventDefault()
canvas.onpointermove = (event) => {
  movement = event
  if (pending) return
  pending = requestAnimationFrame(() => {
    pending = 0
    pointer(movement, movement.buttons & 1 ? 2 : movement.buttons & 2 ? 4 : 0)
  })
}
canvas.onpointerleave = () => {
  cancelMove()
  canvas.style.cursor = 'default'
  if (app) {
    app.pointer(-1, -1, 0, 0)
    display()
  }
}
canvas.onwheel = (event) => {
  if (!app || event.ctrlKey || !(event.deltaY || event.deltaX)) return
  event.preventDefault()
  cancelMove()
  const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY)
  pointer(event, 0, -Math.sign(horizontal ? event.deltaX : event.deltaY), horizontal)
}
setInterval(() => {
  if (app && tick(1)) display()
}, 1000)

const events = new EventSource('/events')
events.onerror = () => {
  ++generation
  if (program) program.edition = program.epoch = undefined
  epoch = undefined
  suspended = []
  status('Reconnecting')
}
events.onmessage = async (event) => {
  const update = JSON.parse(event.data)
  const id = ++generation
  if (update.phase === 'building') return status('Compiling')
  if (update.phase === 'ready' && !!update.web !== document.documentElement.hasAttribute('data-web'))
    return location.reload()
  if (update.phase === 'error') {
    stopAudio()
    status('Check your code', 'error')
    if (app) suspended = snapshot(app)
    routes.save()
    closeRequests(app)
    app?.unmount?.()
    app = program = null
    return message(update.message)
  }
  try {
    // Keep the frame clock, media decoders, form focus and Canvas memory
    // running in place when only the style table changed.
    if (app && program && update.styleBytes && program.edition === update.edition) {
      const response = await fetch(`/styles.bin?v=${update.revision}`)
      const table = response.ok ? await response.arrayBuffer() : null
      if (generation !== id) return
      if (table?.byteLength === update.styleBytes && applyStyles(app, table)) {
        program.styles = table
        program.revision = update.revision
        epoch = program.epoch = update.epoch
        status('Styles · ' + update.ms + ' ms', 'ready')
        display()
        return
      }
    }
    const response = await fetch(`/app.wasm?v=${update.revision}`)
    if (!response.ok) throw new Error('This preview has changed. Waiting for the next update.')
    const bytes = await response.arrayBuffer()
    if (generation !== id) return
    await restart(
      epoch === update.epoch,
      { bytes, epoch: update.epoch, edition: update.edition, revision: update.revision },
      id
    )
    if (generation === id) status('Live · ' + update.ms + ' ms', 'ready')
  } catch (e) {
    if (generation !== id) return
    message(e.message)
    status('Error', 'error')
  }
}
