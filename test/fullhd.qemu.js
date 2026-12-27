import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { scratch } from './support.js'
import { ffmpeg, measuredTone } from './film.js'
import { build } from '../src/build.js'
import { machine } from '../src/qemu.js'
import { openVM } from './ovmf.js'
test(
  'OVMF · decode 1080p AVC + AAC from a USB drive, seek to the final frame and replay with stereo sound',
  { timeout: 210000 },
  async (t) => {
    const dir = await scratch(
      t,
      `<script setup>
 const film=ref(null)
 function play(){film.value.seekMs(0);film.value.play()}
 </script><template><main @keydown.e="film.value.seekMs(5999)" @keydown.p="play">
 <h1>Full HD · {{film.videoWidth}} × {{film.videoHeight}} · {{film.sizeMiB}} MiB</h1>
 <video ref="film" id="screen" src="./fullhd.mp4" direct controls width="800" height="450" />
 <p>{{film.currentFrame}} / {{film.frameCount}} · {{film.durationMs}} ms · {{film.error}}</p>
 <div v-if="film.currentFrame===0 && film.videoWidth===1920 && film.videoHeight===1080 && film.frameCount===72" style="background:#3eac81" />
 <div v-if="film.currentFrame===71" style="background:#ec7286" />
 <div v-if="film.playing && film.currentFrame>=12" style="background:#b977b8" />
 <div v-if="film.ended" style="background:#25ce94" />
 <div v-if="film.error" style="background:#bf1728" />
 </main></template><style>
 main{background:#102336;color:white;align-items:center;justify-content:center;gap:12px}
 div{width:72px;height:7px}
 </style>`
    )
    await ffmpeg(dir, [
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=1920x1080:r=12:d=6',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=600:sample_rate=48000:duration=6',
      '-vf',
      "drawbox=x=0:y=0:w=280:h=200:color=0xdb1851:t=fill:enable='lt(n,36)',drawbox=x=0:y=0:w=280:h=200:color=0x1de6b2:t=fill:enable='gte(n,36)'",
      '-threads',
      '2',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-profile:v',
      'baseline',
      '-pix_fmt',
      'yuv420p',
      '-bf',
      '0',
      '-g',
      '12',
      '-crf',
      '20',
      '-c:a',
      'aac',
      '-ac',
      '2',
      '-movflags',
      '+faststart',
      'fullhd.mp4'
    ])
    const source = (await fs.stat(path.join(dir, 'fullhd.mp4'))).size
    const { iso, isoBytes } = await build(dir, { mediaStorage: 'external' })
    t.diagnostic(JSON.stringify({ source, isoBytes }))
    const configuration = machine(iso, ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'], 'usb')
    const vm = await openVM(t, configuration, {
      name: 'fullhd',
      project: dir,
      media: 'usb',
      pointing: 'hda',
      background: 0x102336
    })
    const { x, y } = vm.ui.id('screen')
    // The status strips mark the player state. Sample the decoded picture as well,
    // so reporting the last frame without rendering its pixels cannot pass.
    async function expect(color, name) {
      const f = await vm.until((f) => f.rgb.includes(color) || f.rgb.includes(0xbf1728), name)
      await vm.capture('fullhd-' + name, f)
      assert.ok(f.rgb.includes(color), name)
      const sample = f.rgb[(y + 20) * f.w + x + 20]
      t.diagnostic(name + ' pixel ' + sample.toString(16))
      return sample
    }
    function checkMarker(rgb, red) {
      const r = (rgb >> 16) & 255
      const g = (rgb >> 8) & 255
      assert.ok(red ? r > 165 && g < 95 : g > 165 && r < 95, 'unexpected marker ' + rgb.toString(16))
    }
    checkMarker(await expect(0x3eac81, 'start'), true)
    const now = performance.now()
    await vm.keys('e')
    checkMarker(await expect(0xec7286, 'last'), false)
    const seek = Math.round(performance.now() - now)
    const begin = performance.now()
    await vm.keys('p')
    await expect(0xb977b8, 'playing')
    checkMarker(await expect(0x25ce94, 'end'), false)
    const wall = Math.round(performance.now() - begin)
    const sound = await vm.sound()
    const hz = [measuredTone(sound), measuredTone(sound, 1)]
    t.diagnostic(JSON.stringify({ seekMs: seek, playbackMs: wall, stereoHz: hz }))
    for (const value of hz) assert.ok(Math.abs(value - 600) < 4)
  }
)
