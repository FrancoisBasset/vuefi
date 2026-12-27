// Compare the encoded video payload on this host's FFmpeg build. Keep
// the frame rate, scale, audio and input bytes identical across all passes. VFM3 is lossy.
import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { convert, identify } from '../src/media/convert.js'
import { ffmpeg } from './film.js'
import { makePhrases } from './phrases.js'
import { example, scratch } from './support.js'

test('Encoded image bytes for the same source frames', async (t) => {
  const dir = await scratch(t)
  async function report(name, source, options = {}) {
    const media = identify(source, true, options)
    const old = await convert({ ...media, legacy: true })
    const next = await convert(media)
    const jpeg = await convert({ ...media, compression: 'jpeg' })
    assert.equal(jpeg.duration, next.duration)
    assert.equal(jpeg.offsets.length, next.offsets.length)
    assert.ok(jpeg.data.subarray(0, jpeg.samples * 4).equals(next.data.subarray(0, next.samples * 4)))
    assert.equal(old.duration, next.duration)
    assert.equal(old.offsets.length, next.offsets.length)
    assert.ok(old.data.subarray(0, old.samples * 4).equals(next.data.subarray(0, next.samples * 4)))
    const before = old.data.length - old.samples * 4,
      after = next.data.length - next.samples * 4
    assert.ok(after <= before)
    const patches = next.offsets.filter((entry, i) => entry & 1 && entry !== next.offsets[i - 1]).length
    t.diagnostic(
      name +
        ' · ' +
        before +
        ' → ' +
        after +
        ' bytes · ' +
        (100 * (1 - after / before)).toFixed(1) +
        '% smaller · ' +
        patches +
        ' patches · JPEG ' +
        (jpeg.data.length - 4 * jpeg.samples) +
        ' bytes'
    )
  }
  await report('Cinema', path.join(example('cinema'), 'flight.mp4'))
  await makePhrases(dir)
  await report('Moving square', path.join(dir, 'motion.mov'), { fps: 25 })
  for (const [name, source] of [
    ['Bars', 'testsrc=s=480x270:r=24:d=2'],
    ['Moving test pattern', 'testsrc2=s=480x270:r=24:d=2'],
    ['Mandelbrot', 'mandelbrot=s=480x270:r=24'],
    [
      'Gradient',
      'gradients=size=480x270:r=24:d=2:speed=0.1:seed=23:c0=0x14305c:c1=0xf5c782:x0=0:y0=0:x1=420:y1=108'
    ]
  ]) {
    await ffmpeg(dir, [
      '-f',
      'lavfi',
      '-i',
      source,
      '-t',
      '2',
      '-threads',
      '1',
      '-vcodec',
      'png',
      'sample.mov'
    ])
    await report(name, path.join(dir, 'sample.mov'))
  }
})
