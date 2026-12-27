// A seekable, multi-GiB MP4 for HTTP tests on machines with less disk
// space than the movie. Each chunk is a real one-second, closed GOP.
// Generate the sample tables once and serve repetitions of that GOP.
// Every byte is addressable, including reads crossing a chunk boundary.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { ffmpeg } from './film.js'

function boxes(bytes) {
  const list = []
  for (let offset = 0; offset < bytes.length;) {
    const n = bytes.readUInt32BE(offset)
    assert.ok(n >= 8 && n <= bytes.length - offset)
    list.push({
      type: bytes.toString('ascii', offset + 4, offset + 8),
      data: bytes.subarray(offset + 8, offset + n)
    })
    offset += n
  }
  return list
}
function atom(type, data) {
  const header = Buffer.alloc(8)
  header.writeUInt32BE(8 + data.length)
  header.write(type, 4, 'ascii')
  return Buffer.concat([header, data])
}

export function reel(bytes, seconds) {
  const source = boxes(bytes)
  const find = (name) => source.find(({ type }) => type === name).data
  const head = atom('ftyp', find('ftyp'))
  const media = find('mdat')
  const frames = seconds * 24
  function rewrite(bytes, start) {
    return Buffer.concat(
      boxes(bytes).map(({ type, data }) => {
        if (['trak', 'mdia', 'minf', 'stbl'].includes(type)) return atom(type, rewrite(data, start))
        const table = Buffer.from(data)
        if (['mvhd', 'mdhd', 'tkhd'].includes(type)) {
          const pos = type === 'tkhd' ? 20 : 16
          assert.equal(data[0], 0)
          table.writeUInt32BE(data.readUInt32BE(pos) * seconds, pos)
        }
        if (type === 'stts') {
          assert.equal(data.readUInt32BE(4), 1)
          assert.equal(data.readUInt32BE(8), 24)
          table.writeUInt32BE(frames, 8)
        }
        if (type === 'stss' || type === 'stco') {
          const sync = type === 'stss'
          const out = Buffer.alloc(8 + seconds * (sync ? 4 : 8))
          out.writeUInt32BE(seconds, 4)
          for (let i = 0; i < seconds; i++) {
            if (sync) out.writeUInt32BE(24 * i + 1, 8 + i * 4)
            else out.writeBigUInt64BE(BigInt(start + i * media.length), 8 + i * 8)
          }
          return atom(sync ? 'stss' : 'co64', out)
        }
        if (type === 'stsc') {
          const out = Buffer.alloc(20)
          for (const [i, n] of [0, 1, 1, 24, 1].entries()) out.writeUInt32BE(n, 4 * i)
          return atom(type, out)
        }
        if (type === 'stsz') {
          assert.equal(data.readUInt32BE(4), 0)
          assert.equal(data.readUInt32BE(8), 24)
          let total = 0
          for (let i = 0; i < 24; i++) total += data.readUInt32BE(12 + 4 * i)
          assert.equal(total, media.length)
          const out = Buffer.alloc(12 + frames * 4)
          out.writeUInt32BE(frames, 8)
          out.fill(data.subarray(12), 12)
          return atom(type, out)
        }
        return atom(type, table)
      })
    )
  }
  const mdat = Buffer.alloc(16)
  mdat.writeUInt32BE(1)
  mdat.write('mdat', 4, 'ascii')
  mdat.writeBigUInt64BE(BigInt(16 + seconds * media.length), 8)
  const start = head.length + 8 + rewrite(find('moov'), 0).length + mdat.length
  const prefix = Buffer.concat([head, atom('moov', rewrite(find('moov'), start)), mdat])
  assert.equal(prefix.length, start)
  const size = prefix.length + media.length * seconds
  function read(offset, n) {
    assert.ok(offset >= 0 && n > 0 && n <= size - offset)
    const out = Buffer.alloc(n)
    let written = 0
    while (written < n) {
      const file = offset < prefix.length ? prefix : media
      const from = file === prefix ? offset : (offset - prefix.length) % media.length
      const count = Math.min(file.length - from, n - written)
      file.copy(out, written, from, from + count)
      written += count
      offset += count
    }
    return out
  }
  return { frames, seconds, size, read, prefix: prefix.length, group: media.length }
}
export async function makeReel(dir, seconds) {
  await ffmpeg(dir, [
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=1280x720:r=24:d=1',
    '-vf',
    "drawbox=x=0:y=0:w=128:h=128:color=0xdb1851:t=fill:enable='eq(n,0)',drawbox=x=0:y=0:w=128:h=128:color=0x1de6b2:t=fill:enable='eq(n,23)'",
    '-threads',
    '2',
    '-c:v',
    'libx264',
    '-profile:v',
    'baseline',
    '-preset',
    'ultrafast',
    '-g',
    '24',
    '-bf',
    '0',
    '-crf',
    '15',
    '-use_editlist',
    '0',
    '-an',
    'gop.mp4'
  ])
  const bytes = await fs.readFile(path.join(dir, 'gop.mp4'))
  if (seconds) return reel(bytes, seconds)
  const movie = reel(bytes, Math.ceil((5 * 1024 ** 3) / (bytes.length - 4096)))
  assert.ok(movie.size > 5 * 1024 ** 3)
  return movie
}
