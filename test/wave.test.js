import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../src/build.js'
import { preview, scratch } from './support.js'
import { makeFilm, ffmpeg } from './film.js'

function app(names) {
  return `<script setup>const sound=ref(null)
  const file=ref('\\\\EFI\\\\${names[0].toUpperCase()}')</script>
  <template><main>
  ${names.map((n) => `<link rel="attachment" href="./${n}"/>`).join('')}
  <audio ref="sound" :file="file" controls autoplay/>
  <p>{{sound.durationMs}} ms {{ sound.error }}</p>
  ${names.map((n) => `<button @click="file='\\\\EFI\\\\${n.toUpperCase()}'">${n}</button>`).join('')}
  <button @click="sound.value.seekMs(1600)">Seek</button>
  </main></template>`
}
test('native WAV reads mono and stereo 8/16 bit PCM, handles metadata padding and resamples for the mixer', async (t) => {
  const names = ['mono.wav', 'stereo.wav', 'small.wav', 'high.wav']
  const dir = await scratch(t, app(names))
  for (const [name, rate, channels, codec] of [
    [names[0], 44100, 1, 'pcm_s16le'],
    [names[1], 48000, 2, 'pcm_s16le'],
    [names[2], 8000, 1, 'pcm_u8'],
    [names[3], 96000, 2, 'pcm_s16le']
  ])
    await ffmpeg(dir, [
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=600:sample_rate=' + rate + ':duration=2',
      '-metadata',
      'comment=drive!',
      '-ac',
      String(channels),
      '-c:a',
      codec,
      name
    ])
  const result = await build(dir)
  assert.equal(result.assets.length, 4)
  const iso = await fs.readFile(result.iso)
  assert.ok(iso.includes('MONO.WAV;1'))
  assert.ok(iso.includes(await fs.readFile(path.join(dir, names[0]))))
  const ui = await preview(dir, 800, 600)
  for (const name of names) {
    ui.click(name)
    assert.ok(ui.find('2000 ms'), name + ' / ' + ui.texts())
    for (const action of ['start', 'seek']) {
      if (action === 'seek') ui.click('Seek')
      const at = ui.app.pcm(4000, 0)
      assert.ok(at, name + ' ' + action)
      const pcm = new Int16Array(ui.app.memory.buffer, at, 8000)
      let crossings = 0
      for (let i = 2; i < pcm.length; i += 2) {
        if (pcm[i - 2] <= 0 && pcm[i] > 0) crossings++
        assert.equal(pcm[i], pcm[i + 1])
      }
      assert.ok(Math.abs(crossings - 50) <= 1, name + ' ' + action + ' crossings ' + crossings)
    }
  }
})
test('invalid RIFF size, chunk length, format and alignment stop only the affected player', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  await ffmpeg(dir, ['-i', 'clip.mp4', '-t', '0.2', '-c:a', 'pcm_s16le', 'fine.wav'])
  const original = await fs.readFile(path.join(dir, 'fine.wav'))
  const names = ['fine.wav']
  for (const offset of [0, 4, 8, 12, 16, 20, 22, 24, 28, 32, 34, original.indexOf('data') + 4]) {
    const name = 'bad' + offset + '.wav'
    names.push(name)
    const b = Buffer.from(original)
    b.writeUInt16LE(0xffff, offset)
    await fs.writeFile(path.join(dir, name), b)
  }
  await fs.writeFile(path.join(dir, 'App.vue'), app(names))
  const ui = await preview(dir)
  for (const name of names.slice(1)) {
    ui.click(name)
    assert.ok(ui.find('0 ms Use PCM WAV (8 or 16 bit)'), name + ' / ' + ui.texts())
    assert.equal(ui.app.pcm(64, 0), 0)
  }
  ui.click('fine.wav')
  assert.ok(ui.app.pcm(64, 0))
})
test('only explicit local attachments are packaged, with cross-application collision checks', async (t) => {
  const dir = await scratch(t, app(['same.wav']))
  const child = path.join(dir, 'apps', 'Test')
  await fs.mkdir(child, { recursive: true })
  await fs.writeFile(path.join(child, 'App.vue'), app(['same.wav']))
  await fs.writeFile(path.join(dir, 'same.wav'), 'ONE')
  await fs.writeFile(path.join(child, 'same.wav'), 'TWO')
  await assert.rejects(build(dir), /different attachments/)
  await fs.writeFile(path.join(dir, 'App.vue'), app(['bad.txt']))
  await fs.writeFile(path.join(dir, 'bad.txt'), 'data')
  await assert.rejects(build(dir), /Attach WAV/)
})
