// Real firmware integration tests. QMP supplies ordinary USB input and reads
// display pixels. The shipped EFI binaries have no test hooks or debug ports.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import fs from 'node:fs/promises'
import path from 'node:path'
import { PNG } from 'pngjs'
import { executable } from '../src/qemu.js'
import { preview } from './support.js'

export async function openVM(t, vm, { name, background, media, project, pointing, foreground }) {
  const recording = path.join(vm.temp, 'output.wav')
  const adapters = {
    audio: ['AC97,audiodev=out'],
    hda: ['intel-hda', 'hda-output,audiodev=out'],
    ich9: ['ich9-intel-hda', 'hda-duplex,audiodev=out']
  }
  if (adapters[pointing])
    vm.args.push(
      ...adapters[pointing].flatMap((device) => ['-device', device]),
      '-audiodev',
      'wav,id=out,path=' + recording.replaceAll(',', ',,') + ',out.frequency=48000'
    )
  const index = vm.args.indexOf('usb-tablet')
  assert.notEqual(index, -1)
  if (pointing === 'mouse') vm.args[index] = 'usb-mouse'
  if (pointing === 'unplugged') vm.args.splice(index - 1, 2)
  const qemu = spawn(executable, vm.args, { stdio: ['pipe', 'pipe', 'pipe'] })
  const done = once(qemu, 'exit')
  let id = 0,
    log = '',
    ended = false
  const responses = new Map()
  qemu.stderr.on('data', (data) => {
    log += data
  })
  const lines = createInterface({ input: qemu.stdout })
  const greeting = once(lines, 'line')
  lines.on('line', (line) => {
    const msg = JSON.parse(line)
    if (responses.has(msg.id)) responses.get(msg.id)(msg)
  })
  qemu.on('exit', () => {
    ended = true
  })
  t.after(async () => {
    if (!ended) qemu.kill('SIGTERM')
    await done
    vm.cleanup()
  })
  await Promise.race([
    greeting,
    done.then(() => {
      throw new Error('QEMU startup failed. ' + log)
    })
  ])
  function command(execute, args = {}) {
    if (ended) throw new Error('QEMU exited early. ' + log)
    const cid = ++id
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        responses.delete(cid)
        reject(new Error('QMP timeout. ' + log))
      }, 10000)
      responses.set(cid, (msg) => {
        responses.delete(cid)
        clearTimeout(timeout)
        if (msg.error) reject(new Error(msg.error.desc))
        else resolve(msg.return)
      })
      qemu.stdin.write(JSON.stringify({ execute, arguments: args, id: cid }) + '\n')
    })
  }
  await command('qmp_capabilities')
  async function input(line) {
    await command('human-monitor-command', { 'command-line': line })
    await delay(165)
  }
  async function keys(...names) {
    for (const key of names) await input('sendkey ' + key + ' 70')
  }
  async function shot() {
    const filename = path.join(vm.temp, 'frame.ppm')
    await command('screendump', { filename })
    const buffer = await fs.readFile(filename)
    const header = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(buffer.toString('ascii', 0, 64))
    assert.ok(header)
    const w = Number(header[1]),
      h = Number(header[2])
    const rgb = new Uint32Array(w * h)
    let offset = header[0].length
    assert.equal(buffer.length, offset + rgb.length * 3)
    for (let i = 0; i < rgb.length; i++) {
      rgb[i] = (buffer[offset] << 16) | (buffer[offset + 1] << 8) | buffer[offset + 2]
      offset += 3
    }
    return { rgb, w, h }
  }
  async function until(predicate, description, retry) {
    const deadline = Date.now() + 30000
    do {
      const frame = await shot()
      if (predicate(frame)) return frame
      if (retry) await retry()
      await delay(250)
    } while (Date.now() < deadline)
    assert.fail('Timed out waiting for ' + description + '. ' + log)
  }
  async function capture(file, screen) {
    if (!process.env.VUEFI_CAPTURE_DIR) return
    const { rgb, w, h } = screen ?? (await shot())
    const png = new PNG({ width: w, height: h })
    for (let i = 0; i < rgb.length; i++) png.data.writeUInt32BE(rgb[i] * 256 + 255, i * 4)
    await fs.mkdir(process.env.VUEFI_CAPTURE_DIR, { recursive: true })
    await fs.writeFile(path.join(process.env.VUEFI_CAPTURE_DIR, file + '.png'), PNG.sync.write(png))
  }
  const screen = await until(
    (frame) =>
      frame.rgb[0] === background &&
      (foreground !== undefined
        ? frame.rgb.includes(foreground)
        : background === 0xffffff
          ? frame.rgb.includes(0x767676) && frame.rgb.includes(0xefefef)
          : [0xf1f6ff, 0x102b2b, 0xffffff].some((c) => frame.rgb.includes(c))),
    name + ' startup'
  )
  await capture(media === 'folder' ? name : name + '-' + media, screen)
  const ui = await preview(project, screen.w, screen.h)
  if (ui.close) t.after(ui.close)
  async function move(x, y) {
    const axis = (name, value, extent) => ({
      type: 'abs',
      data: { axis: name, value: Math.round((value * 32767) / (extent - 1)) }
    })
    await command('input-send-event', { events: [axis('x', x, screen.w), axis('y', y, screen.h)] })
    await delay(165)
  }
  async function sound() {
    await command('quit')
    await done
    return fs.readFile(recording)
  }
  return { ui, screen, shot, keys, input, move, until, capture, command, sound }
}

// Everything outside the native cursor must match the independent preview,
// including pixels occupied by the cursor in previous frames.
export function sameFrame(screen, ui, cursor) {
  assert.equal(screen.rgb.length, ui.rgb.length)
  let different = 0
  for (let i = 0; i < screen.rgb.length; i++) {
    if (screen.rgb[i] === ui.rgb[i]) continue
    const x = i % screen.w,
      y = Math.floor(i / screen.w)
    if (cursor && x >= cursor.x - 14 && x < cursor.x + 27 && y >= cursor.y - 14 && y < cursor.y + 27) continue
    different++
  }
  assert.equal(different, 0, 'pixels outside the cursor differ from the expected rendering')
  if (cursor) {
    const index = cursor.y * screen.w + cursor.x + (cursor.offset ?? 0)
    assert.notEqual(screen.rgb[index], ui.rgb[index], 'expected cursor at the hotspot')
    if (cursor.fill !== undefined)
      assert.equal(screen.rgb[index + 5 * screen.w], cursor.fill, 'expected cursor button state')
  }
}
// QMP acknowledges input before the guest polls it. Compare the entire
// expected frame, allowing a bounded time for a scanout to complete.
export async function waitForFrame(shot, ui, cursor) {
  const end = Date.now() + 4000
  for (;;) {
    const frame = await shot()
    try {
      sameFrame(frame, ui, cursor)
      return frame
    } catch (error) {
      if (!(error instanceof assert.AssertionError) || Date.now() >= end) throw error
    }
    await delay(65)
  }
}
