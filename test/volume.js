// Optional stress test. Fill a real MOV with image packets, no padding.
// For the 4 GiB boundary and long AAC timeline see large.qemu.js.
import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { machine } from '../src/qemu.js'
import { build } from '../src/build.js'
import { planISO } from '../src/media/iso.js'
import { extent, fingerprint, writePayload } from '../src/media/extent.js'
import { ffmpeg } from './film.js'
import { openVM } from './ovmf.js'

test(
  'OVMF · seek to the end of one GiB of interleaved JPEG test pictures',
  { timeout: 300000 },
  async (t) => {
    const { bavail, bsize } = await fs.statfs('.')
    if (bavail * bsize < 3 * 1024 ** 3) throw new Error('Free 3 GiB before running this optional benchmark.')
    const dir = await fs.mkdtemp(path.resolve('.vuefi-volume-'))
    t.after(() => fs.rm(dir, { recursive: true, force: true }))
    const filename = path.join(dir, 'FILM.MOV')
    await ffmpeg(dir, [
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=800x450:r=25:d=1',
      '-frames:v',
      '25',
      '-pix_fmt',
      'yuvj420p',
      '-c:v',
      'mjpeg',
      '-q:v',
      '3',
      '-threads',
      '2',
      '-f',
      'mjpeg',
      'packet.mjpg'
    ])
    const bytes = (await fs.stat(path.join(dir, 'packet.mjpg'))).size
    const loops = Math.ceil(1024 ** 3 / bytes)
    await ffmpeg(dir, [
      '-stream_loop',
      String(loops - 1),
      '-f',
      'mjpeg',
      '-r',
      '25',
      '-i',
      'packet.mjpg',
      '-c:v',
      'copy',
      '-f',
      'mov',
      filename
    ])
    const info = await fs.stat(filename)
    assert.ok(info.size > 1024 ** 3)
    t.diagnostic('File bytes · ' + info.size + ' / duration ' + loops + ' s')
    const template = `<script setup>
  const path=ref('\\\\EFI\\\\FILM.MOV')
  const v=ref(null)
  </script>
  <template><main @keydown.e="v.value.seekMs(v.value.durationMs - 20)">
  <h1>One GiB / Motion JPEG</h1>
  <video ref="v" :file="path" formats="mov" controls/>
  <p>{{ v.currentFrame }} / {{ v.frameCount }}</p>
  <p v-if="v.error" class="error">{{ v.error }}</p>
  <div v-if="v.frameCount > 1 && v.currentFrame === v.frameCount - 1" class="end"/>
  </main></template>
  <style>main{background:#102336;color:white;align-items:center;justify-content:center;gap:12px}
  video{width:640px;height:360px}.error{background:#fa3121}.end{background:#61d9af;width:100px;height:12px}</style>`
    await fs.writeFile(path.join(dir, 'App.vue'), template)
    const { data } = await build(dir, { write: false })
    const range = extent(filename, info)
    range.digest = await fingerprint(range)
    const image = planISO(data, [{ name: 'FILM.MOV', data: range }])
    const iso = path.join(dir, 'test.iso')
    await writePayload(iso, image)
    const vm = machine(iso, ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'], 'usb')
    const { keys, screen, until, capture } = await openVM(t, vm, {
      name: 'full-gib',
      background: 0x102336,
      media: 'usb',
      project: dir,
      pointing: 'tablet'
    })
    assert.ok(!screen.rgb.includes(0xfa3121))
    const now = performance.now()
    await keys('e')
    const frame = await until(({ rgb }) => rgb.includes(0x61d9af), 'last frame')
    t.diagnostic(
      'Last frame visible within ' +
        Math.round(performance.now() - now) +
        ' ms including QMP input and screen capture'
    )
    await capture('full-gib-end', frame)
    assert.ok(!frame.rgb.includes(0xfa3121))
  }
)
