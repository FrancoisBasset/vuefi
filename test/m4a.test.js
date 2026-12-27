import fs from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { preview, scratch } from './support.js'
import { reader, samples, checkSeeks } from './compressed.js'
import { ffmpeg } from './film.js'

test('AAC in M4A, MOV and interleaved MP4 retains exact priming, end trim and random access', async (t) => {
  const dir = await scratch(t)
  const list = [
    ['five.m4a', 44100, 2],
    ['mono.m4a', 8000, 1],
    ['audio.mp4', 48000, 1],
    ['quick.mov', 44100, 2],
    ['movie.mp4', 32000, 2],
    ['front.m4a', 96000, 2],
    ['mid.m4a', 22050, 1]
  ]
  for (const [name, rate, ch] of list) {
    const video = name === 'movie.mp4' || name === 'quick.mov'
    const src = '0.32*sin(2*PI*(400+t*105)*t)' + (ch === 1 ? '' : '|0.22*cos(2*PI*(670-t*40)*t)')
    await ffmpeg(dir, [
      ...(video ? ['-f', 'lavfi', '-i', 'color=blue:s=96x64:r=10:d=5'] : []),
      '-f',
      'lavfi',
      '-i',
      'aevalsrc=' + src + ':s=' + rate + ':d=5',
      ...(video ? ['-c:v', 'mpeg4'] : []),
      '-c:a',
      'aac',
      '-aac_pns',
      '0',
      '-b:a',
      Math.min(192000, rate * ch * 4).toString(),
      ...(name === 'front.m4a' || name === 'quick.mov' ? ['-movflags', '+faststart'] : []),
      name
    ])
    await ffmpeg(dir, ['-i', name, '-map', '0:a:0', '-f', 's16le', name + '.pcm'])
  }
  await fs.writeFile(dir + '/App.vue', reader(list.map(([name]) => name)))
  const ui = await preview(dir, 840, 640)
  for (const [name, rate, ch] of list) {
    ui.click(name)
    const ref = await fs.readFile(dir + '/' + name + '.pcm')

    checkSeeks(ui, name, ref.subarray(0, rate * ch * 2 * 5), rate, ch)
  }
})

test('short edited M4A loops on its real sample count instead of replaying the encoder padding', async (t) => {
  const dir = await scratch(t)
  const lengths = [80, 2112, 5201, 8192, 27005]
  const names = lengths.map((n) => 'piece' + n + '.m4a')
  for (const [i, n] of lengths.entries()) {
    await ffmpeg(dir, [
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=600:sample_rate=48000:duration=1',
      '-af',
      'atrim=end_sample=' + n,
      '-c:a',
      'aac',
      '-aac_pns',
      '0',
      '-movie_timescale',
      '48000',
      names[i]
    ])
    await ffmpeg(dir, ['-i', names[i], '-f', 's16le', names[i] + '.pcm'])
  }
  await fs.writeFile(path.join(dir, 'App.vue'), reader(names))
  const ui = await preview(dir, 840, 640)
  for (const [i, name] of names.entries()) {
    ui.click(name)
    const n = lengths[i]
    assert.ok(ui.find(Math.ceil(n / 48) + ' ms / OK / 0'), ui.texts().join(' '))
    const expected = await fs.readFile(path.join(dir, name + '.pcm'))
    for (const at of [0, n - 12, 2 * n + 1]) {
      // The preview API reads at most one second ahead. Advance the clock
      // before reading a block beyond that prefetch window.
      const ms = at > 48000 ? 500 : 0
      if (ms) ui.app.advance(ms)
      const out = samples(ui.app, 4096, at - ms * 48)
      for (let j = 0; j < out.length; j++) {
        const value = expected.readInt16LE(2 * ((at + (j >> 1)) % n))
        if (Math.abs(value - out[j]) > 4) assert.fail(`${name} offset ${at} +${j}, ${out[j]} vs ${value}`)
      }
    }
  }
})

test('external references, fragmented files and invalid sample maps release their handles', async (t) => {
  const dir = await scratch(t)
  const source = ['-f', 'lavfi', '-i', 'sine=frequency=600:sample_rate=48000:duration=1']
  await ffmpeg(dir, [...source, '-c:a', 'aac', 'tone.m4a'])
  await ffmpeg(dir, [...source, '-c:a', 'alac', 'lossless.m4a'])
  await ffmpeg(dir, [...source, '-c:a', 'aac', '-movflags', '+frag_keyframe+empty_moov', 'fragment.mp4'])
  const good = await fs.readFile(path.join(dir, 'tone.m4a'))
  const changed = (type, at, value) => {
    const copy = Buffer.from(good),
      pos = copy.indexOf(type)
    assert.ok(pos > 0)
    copy.writeUInt32BE(value, pos + at)
    return copy
  }
  const bad = [
    good.subarray(0, -2),
    changed('mdat', -4, 9),
    changed('moov', -4, 1),
    changed('stco', 12, 12),
    changed('stsc', 12, 2),
    changed('stsc', 16, 0),
    changed('stsz', 12, 0xffffffff),
    changed('stts', 16, 2048),
    changed('url ', 4, 0),
    changed('mp4a', 8, 2),
    changed('elst', 16, 0x7fffffff),
    changed('esds', 8, 0xffffffff)
  ]
  const names = ['tone.m4a', ...bad.map((_, i) => 'broken' + i + '.m4a'), 'lossless.m4a', 'fragment.mp4']
  for (const [i, data] of bad.entries()) await fs.writeFile(path.join(dir, names[i + 1]), data)
  await fs.writeFile(path.join(dir, 'App.vue'), reader(names))
  const ui = await preview(dir, 900, 1000)
  const original = samples(ui.app, 4096).slice()
  let errors = 0
  for (const name of names.slice(1)) {
    ui.click(name)
    assert.ok(
      ui.find(`0 ms / Use AAC-LC in a local, non-fragmented M4A or MP4 / ${++errors}`),
      name + ' / ' + ui.texts()
    )
    assert.equal(ui.app.pcm(64, 0), 0)
  }
  ui.click('tone.m4a')
  assert.ok(ui.find(`1000 ms / OK / ${errors}`))
  assert.deepEqual(samples(ui.app, 4096), original)
})

test('an empty edit delays a sound in the movie timeline without decoding priming as silence', async (t) => {
  const dir = await scratch(t)
  const name = 'offset.m4a'
  await ffmpeg(dir, [
    '-f',
    'lavfi',
    '-itsoffset',
    '0.4',
    '-i',
    'sine=frequency=600:sample_rate=48000:duration=2',
    '-af',
    'atrim=end_sample=48128',
    '-c:a',
    'aac',
    '-aac_pns',
    '0',
    '-movie_timescale',
    '48000',
    name
  ])
  await ffmpeg(dir, ['-i', name, '-f', 's16le', 'offset.pcm'])
  const reference = await fs.readFile(path.join(dir, 'offset.pcm'))
  const prefix = 19200 - 1024
  assert.equal(reference.length, 49152 * 2)
  await fs.writeFile(path.join(dir, 'App.vue'), reader([name]))
  const ui = await preview(dir, 720, 440)
  assert.ok(ui.find('1403 ms / OK / 0'), ui.texts().join(' '))
  for (const start of [0, prefix - 1300, 19200, 29040]) {
    const block = samples(ui.app, 4096, start)
    for (let i = 0; i < 4096; i++) {
      const index = start + i - prefix
      const value = index < 0 ? 0 : reference.readInt16LE(index * 2)
      if (Math.abs(block[i * 2] - value) > 4) assert.fail(`sample ${index} = ${block[i * 2]} vs ${value}`)
    }
  }
})
