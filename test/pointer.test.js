import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import { toolchain } from '../src/build.js'
import { root, scratch, preview } from './support.js'

async function runNative(t, name, flags = []) {
  const dir = await scratch(t)
  const { cc, env } = toolchain()
  const run = promisify(execFile)
  const exe = path.join(dir, process.platform === 'win32' ? name + '.exe' : name)
  await run(
    cc[0],
    [
      ...cc.slice(1),
      '-std=c11',
      '-ffreestanding',
      '-fshort-wchar',
      '-fno-builtin',
      '-O1',
      '-UNDEBUG',
      ...flags,
      '-I',
      path.join(root, 'runtime'),
      path.join(root, 'test', name + '.c'),
      '-o',
      exe
    ],
    {
      cwd: dir,
      env: {
        ...env,
        ZIG_GLOBAL_CACHE_DIR: path.join(dir, 'cache'),
        ZIG_LOCAL_CACHE_DIR: path.join(dir, 'local')
      }
    }
  )
  await run(exe, [], { cwd: dir })
}
test('HTTP framing, URL resolution, redirects and 64-bit ranges', (t) => runNative(t, 'http'))
test('HTTP waits for the required address family without blocking other requests', (t) =>
  runNative(t, 'network-queue'))
test('HTTP on Acer defers its timeout until Wi-Fi has an address and cancels stale work', (t) =>
  runNative(t, 'network-queue', ['-DNET_ACER_APP=1']))
test('Wi-Fi startup ends on lease, failure or UI timeout and excludes retries and manual joins', (t) =>
  runNative(t, 'wifi-startup'))
test('HD Audio borrows only a free output and leaves inherited command rings alone', (t) =>
  runNative(t, 'hda'))

test('HD Audio negotiates speaker and headphone routes, selectors and input mutes on an ALC255 replay', (t) =>
  runNative(t, 'routes'))

test('USB Ethernet checks paired ports, short control replies, padding and message offsets', (t) =>
  runNative(t, 'rndis'))

test('USB audio refuses malformed routes, restores alt zero and stops on removal', (t) =>
  runNative(t, 'usbaudio'))

test('UEFI Audio I/O checks revision, port order, resampling, and keeps buffers until stop', (t) =>
  runNative(t, 'audioio'))

test('HD Audio checks idle controllers, rate conversion, wraparound, stalls and DMA release', (t) =>
  runNative(t, 'audio'))

test('native pointer scaling, button transitions and USB HID reports', (t) => runNative(t, 'pointer'))
test('GOP damage matches every pixel, clips cursors and tolerates low memory', (t) => runNative(t, 'display'))

test('hover follows view changes, scrolled targets, and pointer leave', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
    const value = ref('')
    const active = ref(false)
    </script><template><main>
      <button v-if="!active" @click="active = true">Show field</button>
      <input v-else v-model="value" placeholder="Field" />
      <p v-for="i in 8" :key="i">{{ i }}</p>
      <button @click="active = false">Reset</button>
    </main></template>
    <style>button, input { height: 48px; } p { height: 55px; }</style>`
  )
  const ui = await preview(dir, 480, 240)
  const button = ui.find('Show field')
  const x = button.x + 10,
    y = button.y + 10
  assert.equal(ui.app.pointer(x, y, 0), 1)
  assert.equal(ui.app.pointer(x, y, 1), 2)
  assert.ok(ui.find('Field'))
  assert.equal(ui.app.pointer(-1, -1, 0), 0)
  assert.equal(ui.app.pointer(x, y, 0, -12), 0)
  const label = ui.find('7')
  assert.equal(ui.app.pointer(label.x + 1, label.y + label.h / 2, 0), 2)
  assert.equal(ui.app.pointer(label.x + label.w - 6, label.y + label.h / 2, 0), 0)
  const reset = ui.find('Reset')
  assert.ok(reset.y >= 0 && reset.y + reset.h <= 240)
  assert.equal(ui.app.pointer(reset.x + 10, reset.y + 10, 0), 1)
  ui.click('Reset')
  assert.ok(ui.find('Show field'))
})
test('JSON parsing, serialization, UTF-16, depth and token budgets', (t) => runNative(t, 'json'))
