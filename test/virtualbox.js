// Optional, for a host with VirtualBox 7.2, hardware virtualization and FFmpeg.
// Never enumerate existing VMs or attach host disks, host audio input
// or audible output. Only --network-only creates a temporary NAT adapter.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import test from 'node:test'
import { PNG } from 'pngjs'
import { build } from '../src/build.js'
import { demoServer } from '../src/dev/demo.js'
import { issue, wideMovie } from './https-fixture.js'
import { checkSpeakers } from './speakers.js'
import { makePhotos } from './photos.js'
import { makeGif, hues } from './gif.js'
import { makePlaylist } from './playlist.js'
import { makeFloatLoop } from './loops.js'
import { makeTrack } from './compressed.js'
import { makeHD, measuredTone } from './film.js'
import { scratch, preview, makeRecipe, example } from './support.js'

const exec = promisify(execFile)

async function virtualMachine(dir, iso, adapter, home, nic) {
  const audio = path.join(dir, 'audio')
  await fs.mkdir(dir)
  await fs.mkdir(audio)
  const env = { ...process.env, VBOX_USER_HOME: home }
  const name = 'VueFI-' + randomUUID()
  const run = async (...args) => (await exec('VBoxManage', args, { env, timeout: 30000 })).stdout
  const control = (...args) => run('controlvm', name, ...args)
  const filename = path.join(dir, 'frame.png')
  async function screen() {
    await control('screenshotpng', filename)
    return PNG.sync.read(await fs.readFile(filename))
  }
  async function waitFor(test, description, timeout = 5000) {
    const end = Date.now() + timeout
    do {
      const image = await screen().catch((error) => {
        if (!/resolution for screen shot: 0x0/.test(error.message)) throw error
      })
      if (image && image.width > 120 && image.height > 110 && test(image)) return image
      await delay(65)
    } while (Date.now() < end)
    assert.fail('Timed out waiting for ' + description)
  }
  const key = (...codes) => control('keyboardputscancode', ...codes)
  let owned = false,
    running = false
  async function close() {
    if (!owned) return
    if (running) {
      try {
        await control('poweroff')
      } catch (error) {
        const info = await run('showvminfo', name, '--machinereadable')
        if (!info.includes('VMState="poweroff"')) throw error
      }
      running = false
      await delay(500)
    }
    // VBoxHeadless can briefly retain the session lock after poweroff.
    // Retry only that specific failure, only on this owned temporary VM.
    for (let attempt = 0; ; attempt++) {
      try {
        await run('unregistervm', name)
        break
      } catch (error) {
        if (attempt === 12 || !/while it is locked/i.test(error.stderr || '')) throw error
        await delay(250)
      }
    }
    owned = false
  }
  try {
    const create = () =>
      run('createvm', '--name', name, '--ostype', 'Other_64', '--basefolder', dir, '--register')
    try {
      await create()
    } catch (error) {
      // The service can be shutting down after the previous test. Retry
      // only an initial COM connection failure, before the VM is created.
      if (!error.stderr?.includes('Failed to create the VirtualBox object!')) throw error
      await delay(1200)
      await create()
    }
    const info = await run('showvminfo', name, '--machinereadable')
    const location = info.match(/^CfgFile="(.+)"$/m)?.[1]
    assert.ok(location && path.dirname(path.dirname(location)) === dir, 'expected an isolated guest')
    owned = true
    await run(
      'modifyvm',
      name,
      '--firmware',
      'efi64',
      '--memory',
      '384',
      '--vram',
      '32',
      '--graphicscontroller',
      'vmsvga',
      '--nic1',
      nic ? 'nat' : 'none',
      ...(nic ? ['--nic-type1', nic, '--nat-localhostreachable1', 'on', '--rtc-use-utc=on'] : []),
      '--usb-xhci',
      'on',
      '--mouse',
      'usbtablet',
      '--boot1',
      'dvd',
      '--boot2',
      'none',
      '--boot3',
      'none',
      '--boot4',
      'none',
      '--audio-controller',
      adapter,
      '--audio-codec',
      adapter === 'ac97' ? 'stac9700' : 'stac9221',
      '--audio-driver',
      'null',
      '--audio-enabled',
      'on',
      '--audio-in',
      'off',
      '--audio-out',
      'on'
    )
    await run('setextradata', name, 'VBoxInternal2/Audio/Debug/Enabled', '1')
    await run('setextradata', name, 'VBoxInternal2/Audio/Debug/PathOut', audio)
    await run('storagectl', name, '--name', 'IDE', '--add', 'ide')
    await run(
      'storageattach',
      name,
      '--storagectl',
      'IDE',
      '--type',
      'dvddrive',
      '--port',
      '0',
      '--device',
      '0',
      '--medium',
      iso
    )
    // Some Linux desktops launch the VirtualBox frontend through the
    // logged-in user's systemd session. Only use that path on explicit request.
    if (process.env.VUEFI_VBOX_LAUNCHER === 'systemd') {
      await exec(
        'systemd-run',
        [
          '--user',
          '--collect',
          '--service-type=exec',
          // Keep the isolated headless VM bounded if the test process
          // is interrupted before its finally block gets to poweroff.
          '--property=RuntimeMaxSec=240',
          '--property=MemoryMax=960M',
          '--property=MemorySwapMax=64M',
          '--property=CPUQuota=150%',
          '--setenv=VBOX_USER_HOME=' + home,
          '--description=VueFI temporary EFI test',
          'VBoxHeadless',
          '--startvm',
          name,
          '--vrde',
          'off'
        ],
        { env, timeout: 30000 }
      )
      const until = Date.now() + 15000
      do {
        await delay(250)
        if ((await run('showvminfo', name, '--machinereadable')).includes('VMState="running"')) {
          running = true
          break
        }
      } while (Date.now() < until)
      assert.ok(running, 'VirtualBox did not reach running state')
    } else {
      await run('startvm', name, '--type', 'headless')
      running = true
    }
    return { key, screen, waitFor, close, audio }
  } catch (error) {
    await close()
    throw error
  }
}

function pixel(frame, x, y) {
  return frame.data.readUInt32BE((y * frame.width + x) * 4) >>> 8
}
function comparePanels(ui, ids) {
  const panels = ids.map(ui.id)
  return (f) => {
    for (const { x, y, w, h } of panels) {
      for (let j = y; j < y + h; j++)
        for (let i = x; i < x + w; i++) if (pixel(f, i, j) !== ui.rgb[j * f.width + i]) return false
    }
    return true
  }
}

async function recordedWave(vm) {
  const tracks = (await fs.readdir(vm.audio)).filter((name) => /^DrvAudioPlay.*\.wav$/.test(name))
  assert.ok(tracks.length, 'no audio driver capture')
  const recordings = await Promise.all(tracks.map((name) => fs.readFile(path.join(vm.audio, name))))
  return recordings.sort((a, b) => b.length - a.length)[0]
}
async function verifySignal(t, vm, adapter) {
  const wav = await recordedWave(vm)
  for (const channel of [0, 1]) {
    const hz = measuredTone(wav, channel)
    assert.ok(Math.abs(hz - 600) < 4, 'frequency was ' + hz)
    t.diagnostic(
      `${adapter} channel ${channel + 1} · ${wav.readUInt32LE(24)} samples/s · ${hz.toFixed(2)} Hz`
    )
  }
}

const networkOnly = process.argv.includes('--network-only')
if (networkOnly)
  test('VirtualBox · DHCP and JSON over NAT', { timeout: 160000 }, async (t) => {
    const calls = []
    const demo = await demoServer(0, (line) => calls.push(line))
    t.after(() => demo.close())
    const dir = await scratch(
      t,
      `<script setup>
    const net=useNetwork()
    const result=ref('')
    const failed=ref(false)
    onMounted(async()=>{
      try{
        await net.connect()
        const response=await fetch('http://10.0.2.2:${demo.port}/status')
        const data=await response.json()
        result.value=data.message
      }catch(e){ failed.value=true; result.value=e.message }
    })
  </script>
  <template><main>
    <h1>VueFI · VirtualBox</h1>
    <p>{{ net.status }} · {{ net.ip }} · {{ net.dns }}</p>
    <p>{{ net.error }}</p><p>{{ result }}</p>
    <div v-if="result==='Hello from the other side!' && net.ip!=='' && net.dns!==''" class="ok"/>
    <div v-if="failed" class="bad"/>
  </main></template>
  <style>
    main { background:#17323f; color:white; padding:45px; }
    .ok, .bad { width:52px; height:18px; }
    .ok { background:#26ee98; }
    .bad { background:#eb6943; }
  </style>`
    )
    const profile = path.join(dir, 'profile')
    await fs.mkdir(profile)
    const { iso } = await build(dir)
    for (const nic of ['82540EM', 'virtio']) {
      await t.test(nic, async (t) => {
        calls.length = 0
        const vm = await virtualMachine(path.join(dir, nic), iso, 'hda', profile, nic)
        const ok = Buffer.from([38, 238, 152, 255])
        const bad = Buffer.from([235, 105, 67, 255])
        try {
          const image = await vm.waitFor(
            (frame) => frame.data.includes(ok) || frame.data.includes(bad),
            'network result',
            60000
          )
          if (process.argv.includes('--capture')) {
            await fs.mkdir('dist/captures', { recursive: true })
            await fs.writeFile('dist/captures/vbox-' + nic + '.png', PNG.sync.write(image))
          }
          assert.ok(image.data.includes(ok), 'DHCP or fetch failed on ' + nic)
          assert.deepEqual(calls, ['GET /status'])
        } finally {
          await vm.close()
        }
      })
    }
  })
if (networkOnly)
  test(
    'VirtualBox · authenticated ranges across 4 GiB, AVC seek and HD Audio',
    { timeout: 160000 },
    async (t) => {
      const certs = await issue(t)
      const { url, log } = await wideMovie(t, certs)
      const dir = await scratch(
        t,
        `<script setup>
    const net=useNetwork()
    const film=ref(null)
  </script>
  <template><main @keydown.e="film.value.seekMs(9000)">
    <h1>VueFI · VirtualBox · HTTPS</h1>
    <video src="${url}" ref="film" width="640" height="360" autoplay/>
    <p>{{ net.status }} · {{ net.ip }} · {{ uefi.audioDevice }}</p>
    <p>{{ film.sizeMiB }} MiB · frame {{ film.currentFrame }} / {{ film.frameCount }} · {{ net.requests }} requests</p>
    <p>{{ net.error }} {{ film.error }}</p>
    <div v-if="film.playing && !film.buffering && film.sizeMiB===4096 && film.currentTimeMs>800 && film.currentTimeMs<7000" class="first"/>
    <div v-if="!film.buffering && film.currentTimeMs>=9000 && film.currentFrame>=216" class="seek"/>
    <div v-if="film.error!=='' || net.error!==''" class="bad"/>
  </main></template>
  <style>main{background:#152732;color:white;align-items:center;justify-content:center;gap:12px}
  div{width:63px;height:9px}
  .first{background:#a2e8ff}.seek{background:#89b169}.bad{background:#decade}</style>`
      )
      await fs.writeFile(path.join(dir, 'ca.pem'), certs.ca)
      await fs.writeFile(path.join(dir, 'vuefi.config.json'), JSON.stringify({ network: { ca: 'ca.pem' } }))
      const profile = path.join(dir, 'profile')
      await fs.mkdir(profile)
      const { iso } = await build(dir)
      const vm = await virtualMachine(path.join(dir, 'stream'), iso, 'hda', profile, '82540EM')
      async function mark(name, code) {
        const success = Buffer.from(code + 'ff', 'hex'),
          error = Buffer.from('decadeff', 'hex')
        const frame = await vm.waitFor((f) => f.data.includes(success) || f.data.includes(error), name, 55000)
        if (process.argv.includes('--capture')) {
          await fs.mkdir('dist/captures', { recursive: true })
          await fs.writeFile('dist/captures/vbox-' + name + '.png', PNG.sync.write(frame))
        }
        assert.ok(frame.data.includes(success), name + ' failed')
      }
      try {
        await mark('https-start', 'a2e8ff')
        await vm.key('12', '92')
        await mark('https-seek', '89b169')
        await delay(800)
      } finally {
        await vm.close()
      }
      assert.ok(log.some(([, end]) => end >= 2 ** 32))
      assert.ok(
        log.every(
          ([, , tag, protocol], i) => protocol === 'TLSv1.3' && tag === (i ? '"original"' : undefined)
        )
      )
      assert.ok(log.length < 10)
      const wave = await recordedWave(vm)
      let stereo = 0
      for (let i = wave.indexOf('data') + 8; i + 3 < wave.length; i += 4)
        if (Math.abs(wave.readInt16LE(i)) > 50 && Math.abs(wave.readInt16LE(i + 2)) > 50) stereo++
      t.diagnostic(log.length + ' authenticated ranges · ' + stereo + ' non-silent stereo frames')
      assert.ok(stereo > 16000)
    }
  )

const mediaTest = networkOnly ? test.skip : test
mediaTest('VirtualBox · media, paths and stereo capture', { timeout: 540000 }, async (t) => {
  // A single profile must outlive both guests. VBoxSVC may remain alive
  // between two invocations of VBoxManage.
  const dir = await scratch(t)
  const profile = path.join(dir, 'profile')
  await fs.mkdir(profile)
  await makeHD(dir)
  const { iso } = await build(dir, { mediaStorage: 'external' })
  for (const [label, adapter, file] of [
    ['hda', 'hda'],
    ['ac97', 'ac97'],
    ['VFM3 / HDA', 'hda', 'jpeg'],
    ['AVI / HDA', 'hda', 'avi'],
    ['H264 / HDA', 'hda', 'avc']
  ])
    await t.test(label, async (t) => {
      let image = iso
      if (file) {
        const project = path.join(dir, file)
        await fs.mkdir(project)
        await makeHD(project, file)
        image = (await build(project)).iso
      }
      const vm = await virtualMachine(path.join(dir, file ? file + '-hda' : adapter), image, adapter, profile)
      const { key, screen, waitFor } = vm
      const color = (frame) => pixel(frame, 120, 110)
      try {
        const first = await waitFor((f) => color(f) === 0xff0000, 'EFI video', 30000)
        assert.equal(first.data.indexOf(Buffer.from([255, 102, 17, 255])), -1, 'device unavailable')
        // Seek forwards and back while paused. Check the moving square
        // inside the film as well as the background color of the frame.
        await key('25', 'a5')
        const english = await waitFor(
          (f) => color(f) === 0xff && pixel(f, 340, 380) === 0xffffff,
          'seek to 1350ms'
        )
        assert.equal(pixel(english, 400, 442), 0x151515)
        assert.equal(pixel(english, 400, 416), 0xff)
        await key('2e', 'ae')
        await waitFor((f) => pixel(f, 400, 416) === 0x151515, 'second caption line in French')
        await key('2e', 'ae')
        await waitFor((f) => pixel(f, 400, 442) === 0xff, 'captions off')
        await key('2e', 'ae')
        await waitFor((f) => pixel(f, 400, 442) === 0x151515, 'English captions')
        await key('30', 'b0')
        await waitFor((f) => color(f) === 0xff0000 && pixel(f, 190, 380) === 0xffffff, 'seek to 650ms')
        await key('1f', '9f')
        await waitFor((f) => color(f) === 0xff0000 && pixel(f, 28, 380) === 0xffffff, 'first video frame')
        const start = Date.now()
        await key('39', 'b9')
        await waitFor((f) => color(f) === 0xff, 'the second video scene')
        const elapsed = Date.now() - start
        assert.ok(elapsed >= 800 && elapsed < 2500, 'one-second scene took ' + elapsed + ' ms')
        t.diagnostic('One-second scene observed after ' + elapsed + ' ms including capture')
        await key('39', 'b9')
        const pauseColor = Buffer.from([187, 238, 221, 255])
        await waitFor((f) => f.data.includes(pauseColor), 'pause state')
        const paused = await screen()
        assert.equal(color(paused), 0xff)
        await delay(450)
        assert.ok((await screen()).data.equals(paused.data), 'paused frame changed')
        await key('26', 'a6')
        // Confirm that the guest consumed L before sending the next scancode.
        // Two consecutive VBoxManage invocations can finish in a single USB poll.
        const loopColor = Buffer.from([163, 199, 245, 255])
        await waitFor(
          (f) => f.data.includes(loopColor) && f.data.includes(pauseColor),
          'loop enabled during pause'
        )
        await key('39', 'b9')
        await waitFor(
          (f) => f.data.includes(loopColor) && !f.data.includes(pauseColor),
          'resume in loop mode'
        )
        await waitFor((f) => color(f) === 0xff0000, 'loop back to the first scene')
        await waitFor((f) => color(f) === 0xff, 'loop reaches the second scene')
        await key('1f', '9f')
        await waitFor((f) => color(f) === 0xff0000, 'stop and rewind')
        await key('21', 'a1')
        await waitFor((f) => pixel(f, f.width >> 1, f.height >> 1) === 0xff0000, 'full screen')
      } finally {
        await vm.close()
      }
      await verifySignal(t, vm, label)
    })

  await t.test('32-bit float WAV loop on a 44.1 kHz output', async (t) => {
    const project = path.join(dir, 'loop')
    await fs.mkdir(project)
    await makeFloatLoop(project, 'pcm_f32le')
    const { iso } = await build(project)
    const vm = await virtualMachine(path.join(dir, 'loop-hda'), iso, 'hda', profile)
    try {
      await vm.waitFor((f) => f.data.includes(Buffer.from([180, 237, 207, 255])), 'start PCM loop', 30000)
      await delay(1450)
      await vm.key('1c', '9c')
      await vm.waitFor((f) => f.data.includes(Buffer.from([186, 174, 206, 255])), 'pause PCM loop')
    } finally {
      await vm.close()
    }
    await verifySignal(t, vm, 'hda')
  })

  for (const [format, kind] of [
    ['mp3', 'MP3'],
    ['ogg', 'Ogg Vorbis'],
    ['aac', 'AAC-LC'],
    ['m4a', 'M4A']
  ])
    await t.test('compressed ' + kind + ' on the boot volume', async (t) => {
      const project = path.join(dir, format)
      await fs.mkdir(project)
      await makeTrack(project, format)
      const { iso } = await build(project)
      const vm = await virtualMachine(path.join(dir, format + '-hda'), iso, 'hda', profile)
      try {
        const playing = (f) => f.data.includes(Buffer.from([180, 237, 207, 255]))
        await vm.waitFor(playing, 'start ' + kind, 30000)
        await delay(1600)
        await vm.key('1c', '9c')
        await vm.waitFor((f) => f.data.includes(Buffer.from([186, 174, 206, 255])), 'pause ' + kind)
        await vm.key('1c', '9c')
        await vm.waitFor(playing, 'resume ' + kind)
      } finally {
        await vm.close()
      }
      await verifySignal(t, vm, kind + ' / hda')
    })

  await t.test('PNG and JPEG on the boot volume', async (t) => {
    const project = path.join(dir, 'pictures')
    await fs.mkdir(project)
    await makePhotos(project)
    const { iso } = await build(project)
    const vm = await virtualMachine(path.join(dir, 'pictures-vm'), iso, 'hda', profile)
    const png = (f) => pixel(f, 38, 86) === 0xdc3028 && pixel(f, 360, 86) === 0x224466
    try {
      await vm.waitFor(png, 'transparent PNG', 30000)
      await vm.key('24', 'a4')
      await vm.waitFor(
        (f) => pixel(f, 38, 86) >> 16 > 210 && pixel(f, 360, 86) === 0,
        'JPEG with a four-letter extension'
      )
      await vm.key('12', '92')
      await vm.waitFor(
        (f) => pixel(f, 38, 86) === 0x224466 && pixel(f, 360, 86) === 0x224466,
        'discard a partial image'
      )
      await vm.key('19', '99')
      await vm.waitFor(png, 'load again after a read error')
    } finally {
      await vm.close()
    }
  })
  await t.test('reorder two streaming videos, keep the focus and replace one row', async (t) => {
    const project = path.join(dir, 'playlist')
    await fs.mkdir(project)
    await makePlaylist(project)
    const { iso } = await build(project)
    const vm = await virtualMachine(path.join(dir, 'playlist-vm'), iso, 'hda', profile)
    try {
      const first = await vm.waitFor(
        (f) => pixel(f, 60, 98) === 0xff0000 && pixel(f, 60, 330) === 0xff0000,
        'two clips',
        30000
      )
      const ui = await preview(project, first.width, first.height)
      await vm.waitFor(comparePanels(ui, ['North', 'South']), 'both players')
      await vm.key('3b', 'bb', '3c', 'bc')
      ui.app.key(65547)
      ui.app.key(65548)
      await vm.waitFor(comparePanels(ui, ['South', 'North']), 'reversed players')
      await vm.key('3d', 'bd', '3b', 'bb')
      ui.app.key(65549)
      ui.app.key(65547)
      await vm.waitFor(comparePanels(ui, ['East', 'North']), 'seek new player')
    } finally {
      await vm.close()
    }
  })
  await t.test('compare native SVG and Canvas with the preview', async (t) => {
    const project = path.join(dir, 'arcs')
    await fs.mkdir(project)
    await fs.copyFile(new URL('./fixtures/arcs.vue', import.meta.url), path.join(project, 'App.vue'))
    const { iso } = await build(project)
    const vm = await virtualMachine(path.join(dir, 'arcs-vm'), iso, 'hda', profile)
    try {
      const first = await vm.waitFor((f) => pixel(f, 0, 0) === 0xe8eef4, 'Waypoints ISO', 30000)
      const ui = await preview(project, first.width, first.height)
      const matches = comparePanels(ui, ['art', 'map'])
      await vm.waitFor(matches, 'both vector panels')
      await vm.key('13', '93', '26', 'a6')
      ui.type('rl')
      assert.ok(ui.find('78% / ready'))
      await vm.waitFor(matches, 'updated arc, light and stroke')
    } finally {
      await vm.close()
    }
  })
  async function recipe(name, guide, panel, exercise) {
    await t.test(name, async () => {
      const project = path.join(dir, guide)
      await fs.mkdir(project)
      await makeRecipe(project, guide)
      const { iso } = await build(project)
      const vm = await virtualMachine(path.join(dir, guide + '-vm'), iso, 'hda', profile)
      try {
        const first = await vm.waitFor(
          (f) =>
            guide === 'flex'
              ? pixel(f, 30, 90) === 0x186251
              : pixel(f, 0, 0) ===
                (guide === 'unicode' ? 0xe4e6eb : guide === 'alignment' ? 0xe7e5df : 0xe8eef4),
          guide + ' ISO',
          30000
        )
        const ui = await preview(project, first.width, first.height)
        const match = (label) => vm.waitFor(comparePanels(ui, [panel]), label)
        await match('initial ' + guide + ' panel')
        await exercise(vm, ui, match)
      } finally {
        await vm.close()
      }
    })
  }
  await recipe(
    'adjust baseline and track limits in a route card',
    'sizing',
    'walk',
    async (vm, ui, match) => {
      const delta = () => ui.id('distance').y - ui.id('name').y
      const w = ui.id('distance').w,
        rise = delta()
      await vm.key('26', 'a6')
      ui.app.key(108)
      assert.equal(delta(), rise + 24)
      await match('last baseline')
      await vm.key('1c', '9c')
      ui.app.key(13)
      assert.ok(ui.id('distance').w > w && ui.id('name').h === 24)
      await match('abbreviated route')
    }
  )
  await recipe(
    'move a video control and seek to three grid markers',
    'position',
    'player',
    async (vm, ui, match) => {
      const center = ui.id('toggle').x
      for (const [key, make, release] of [
        ['d', '20', 'a0'],
        ['b', '30', 'b0'],
        ['c', '2e', 'ae'],
        ['a', '1e', '9e']
      ]) {
        await vm.key(make, release)
        ui.app.key(key.charCodeAt(0))
        assert.ok(ui.id('toggle').x > center && ui.id('toggle').focused)
        if (key !== 'd') assert.equal(ui.id('marker').x, ui.id(key).x)
        await match('chapter shortcut ' + key)
      }
    }
  )
  await recipe(
    'switch a named frame from direct MP4 to WAV and back',
    'navigation',
    'regie',
    async (vm, ui, match) => {
      assert.ok(ui.find('Source 1') && ui.find('./card.mp4'))
      await vm.key('0f', '8f', '1c', '9c')
      ui.app.key(9)
      ui.app.key(13)
      assert.ok(ui.find('Source 2') && ui.find('./tone.wav'))
      await match('WAV replaces the movie')
      await vm.key('e0', '4b', 'e0', 'cb', '1c', '9c')
      ui.app.key(65538)
      ui.app.key(13)
      assert.ok(ui.find('Source 3') && ui.find('./card.mp4'))
      await match('MP4 restored')
    }
  )
  await recipe(
    'switch overflow policy and direction, then fold a row in the palette',
    'alignment',
    'palette',
    async (vm, ui, match) => {
      const y = ui.id('toggle').y
      for (const [k, make, release] of [
        ['c', '2e', 'ae'],
        ['r', '13', '93'],
        ['d', '20', 'a0']
      ]) {
        await vm.key(make, release)
        ui.app.key(k.charCodeAt(0))
        await match('palette shortcut ' + k)
      }
      assert.equal(ui.id('toggle').y, y)
      assert.ok(ui.id('info').hidden)
    }
  )
  await recipe(
    'measure the two positions of the responsive tide card',
    'responsive',
    'station',
    async (vm, ui, match) => {
      const low = ui.id('water').y
      await vm.key('1c', '9c')
      ui.app.key(13)
      assert.ok(ui.id('water').y < low)
      assert.equal(ui.id('buoy').y, ui.id('water').y - 48)
      await match('buoy follows high tide')
      await vm.key('1c', '9c')
      ui.app.key(13)
      assert.equal(ui.id('water').y, low)
      await match('buoy returns to low tide')
    }
  )
  await recipe(
    'copy styled paragraphs and paste the ticket reference',
    'selection',
    'station',
    async (vm, ui, match) => {
      await vm.key('1c', '9c')
      ui.app.key(13)
      assert.ok(ui.id('result').text.includes('FR-2418'))
      await match('copy through the article reference')
      await vm.key('0f', '8f', '1d', '2f', 'af', '9d')
      ui.app.key(9)
      ui.app.key_event(118, 2, 1)
      ui.app.key_event(118, 2, 0)
      assert.ok(ui.id('memo').text.startsWith('Vol ORION'))
      await match('paste through a keyboard shortcut')
    }
  )
  await recipe(
    'compare Unicode symbols and edit one supplementary character',
    'unicode',
    'flight',
    async (vm, ui, match) => {
      for (const icon of ['📡', '🌍']) {
        await vm.key('1c', '9c')
        ui.app.key(13)
        assert.ok(ui.find(icon))
        await match(icon)
      }
      await vm.key('0f', '8f', '2d', 'ad')
      ui.app.key(9)
      ui.type('x')
      assert.ok(ui.rgb.includes(0xb42c38))
      await match('ninth code point invalidates name')
      await vm.key('0e', '8e', '0e', '8e')
      ui.app.key(8)
      ui.app.key(8)
      assert.equal(ui.id('flight-name').text, 'Ariane ')
      await match('rocket removed')
    }
  )
  await recipe(
    'position and switch two WebVTT speakers while paused',
    'captions',
    'film',
    async (vm, ui, match) => {
      for (const [key, down, up, label] of [
        ['k', '25', 'a5', 'Delta'],
        ['c', '2e', 'ae', 'Silence'],
        ['c', '2e', 'ae', 'Delta'],
        ['j', '24', 'a4', 'Tour']
      ]) {
        await vm.key(down, up)
        ui.type(key)
        assert.ok(ui.find(label))
        await match(label)
      }
    }
  )
  await recipe(
    'compare the flexible departure board before and after wrapping',
    'flex',
    'station',
    async (vm, ui, match) => {
      await vm.key('13', '93', '2e', 'ae', '0f', '8f', '1c', '9c')
      ui.type('rc')
      ui.app.key(9)
      ui.app.key(13)
      assert.ok(ui.find('Trajet Grand Lac'))
      await match('compact panel and a keyboard selection')
    }
  )
  await recipe(
    'compare the checklist after typing, checking and resetting',
    'relations',
    'card',
    async (vm, ui, match) => {
      await vm.key('1e', '9e', '13', '93', '2e', 'ae', '0f', '8f', '39', 'b9')
      ui.type('arc')
      ui.app.key(9)
      ui.app.key(32)
      assert.ok(ui.find('Départ autorisé'))
      await match('checked and valid')
      await vm.key('0f', '8f', '1c', '9c')
      ui.app.key(9)
      ui.app.key(13)
      assert.ok(ui.find('Contrôles en attente'))
      await match('reset fields')
    }
  )
  await recipe(
    'compare the translucent route and the slider with preview pixels',
    'opacity',
    'card',
    async (vm, ui, match) => {
      await vm.key('e0', '4d', 'e0', 'cd')
      ui.app.key(65539)
      assert.ok(ui.find('60 %'))
      await match('opacity 60%')
      await vm.key('e0', '4f', 'e0', 'cf')
      ui.app.key(65544)
      assert.ok(ui.find('100 %') && ui.rgb.includes(0xffc252))
      await match('solid')
    }
  )
  await recipe(
    'compare CSS-generated labels, signal and counter',
    'generated',
    'station',
    async (vm, ui, match) => {
      await vm.key('1c', '9c', '1c', '9c')
      ui.app.key(13)
      ui.app.key(13)
      assert.ok(ui.find('2') && ui.find('En service'))
      await match('green signal')
      await vm.key('0f', '8f', '1c', '9c')
      ui.app.key(9)
      ui.app.key(13)
      await match('reset counter')
    }
  )
  await recipe(
    'compare merged and separate borders across a changing row group',
    'timetable',
    'plan',
    async (vm, ui, match) => {
      await vm.key('1c', '9c')
      ui.app.key(13)
      assert.equal(ui.id('am').h, 126)
      await match('extra row')
      await vm.key('0f', '8f', '1c', '9c')
      ui.app.key(9)
      ui.app.key(13)
      assert.equal(ui.id('caption').y, ui.id('board').y)
      await match('separate borders and caption above')
    }
  )
  await t.test(
    'Signal check plays a standalone movie and routes the 600 Hz tone to each output',
    async (t) => {
      const project = path.join(dir, 'testcard')
      await fs.cp(example('testcard'), project, {
        recursive: true,
        filter: (f) => path.basename(f) !== 'dist'
      })
      const { iso, assets } = await build(project)
      assert.equal(assets.length, 0)
      const vm = await virtualMachine(path.join(dir, 'check-vm'), iso, 'hda', profile)
      try {
        const first = await vm.waitFor((f) => pixel(f, 0, 0) === 0xe6e5dc, 'Signal check', 30000)
        const ui = await preview(project, first.width, first.height)
        const card = comparePanels(ui, ['card'])
        await vm.waitFor(card, 'test pattern')
        for (const [key, scan, up, id] of [
          ['l', '26', 'a6', 'left'],
          ['r', '13', '93', 'right'],
          ['b', '30', 'b0', 'both']
        ]) {
          ui.app.key(key.charCodeAt(0))
          await vm.key(scan, up)
          await vm.waitFor(comparePanels(ui, [id, 'keys']), 'active ' + id)
          await delay(1550)
          ui.app.advance(1600)
        }
        await vm.key('2f', 'af')
        await vm.waitFor((f) => !card(f), 'sweep hand')
        await delay(1200)
      } finally {
        await vm.close()
      }
      checkSpeakers(t, await recordedWave(vm))
    }
  )
  await t.test('Cue Studio uses the same indexed waveform, video frame and cue table', async (t) => {
    const project = path.join(dir, 'studio')
    await fs.cp(example('studio'), project, { recursive: true, filter: (f) => path.basename(f) !== 'dist' })
    const { iso } = await build(project)
    const vm = await virtualMachine(path.join(dir, 'studio-vm'), iso, 'hda', profile)
    try {
      const first = await vm.waitFor((f) => pixel(f, 0, 0) === 0x10181b, 'Cue Studio', 30000)
      const ui = await preview(project, first.width, first.height)
      const matches = comparePanels(ui, ['desk'])
      await vm.waitFor(matches, 'first frame')
      await vm.key('3b', 'bb')
      const film = comparePanels(ui, ['film'])
      await vm.waitFor((f) => !film(f), 'boat motion')
      await vm.key('40', 'c0', '3e', 'be')
      ui.app.key(65552)
      ui.app.key(65550)
      await vm.waitFor(matches, 'step one frame')
      await vm.key('3c', 'bc', '13', '93', '12', '92', '20', 'a0', '1c', '9c')
      ui.app.key(65548)
      ui.type('red')
      ui.app.key(13)
      assert.ok(ui.find('4 / 6') && ui.find('red'))
      await vm.waitFor(matches, 'new cue')
    } finally {
      await vm.close()
    }
  })
  await t.test('animated GIF restores the previous frame before drawing the next patch', async (t) => {
    const project = path.join(dir, 'gif')
    await fs.mkdir(project)
    await makeGif(project, 9)
    const { iso } = await build(project)
    const vm = await virtualMachine(path.join(dir, 'gif-vm'), iso, 'hda', profile)
    try {
      const first = await vm.waitFor((f) => pixel(f, 0, 0) === 0xd3d5eb, 'GIF from disk', 30000)
      const ui = await preview(project, first.width, first.height)
      const { x, y } = ui.id('pic')
      const matches = comparePanels(ui, ['pic'])
      await vm.key('13', '93')
      ui.app.key(114)
      await vm.waitFor(matches, 'stopped GIF')
      await vm.key('19', '99')
      for (const row of ['1220', '3100', '0002', '1100']) {
        await vm.waitFor(
          (f) => [...row].every((n, i) => pixel(f, x + 42 + i * 108, y + 42) === hues[n]),
          'GIF pattern ' + row
        )
      }
      await vm.key('1f', '9f')
      ui.app.key(115)
      await vm.waitFor(matches, 'still GIF')
      await vm.key('12', '92')
      ui.app.key(101)
      ui.app.advance(950)
      await vm.waitFor(matches, 'discard truncated GIF')
      await vm.key('26', 'a6', '13', '93')
      ui.app.key(108)
      ui.app.key(114)
      await vm.waitFor(matches, 'reopen a valid GIF')
    } finally {
      await vm.close()
    }
  })
})
