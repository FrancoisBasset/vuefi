import assert from 'node:assert/strict'

// Classify 20 ms windows. A signal must have enough energy and about
// twelve cycles. Transitions and device startup may split some windows.
export function checkSpeakers(t, wav) {
  const offset = wav.indexOf('data') + 8
  assert.ok(wav.toString('ascii', 0, 4) === 'RIFF' && offset >= 44)
  assert.equal(wav.readUInt16LE(22), 2)
  assert.equal(wav.readUInt16LE(34), 16)
  const size = Math.round(wav.readUInt32LE(24) / 50)
  assert.ok(size >= 800)
  const spans = [0, 0, 0],
    seen = []
  for (let i = offset; i + size * 4 <= wav.length; i += size * 4) {
    const energy = [0, 0],
      previous = [0, 0],
      cycles = [0, 0]
    for (let j = 0; j < size; j++)
      for (let c = 0; c < 2; c++) {
        const v = wav.readInt16LE(i + j * 4 + c * 2)
        energy[c] += v * v
        if (previous[c] <= 0 && v > 0) cycles[c]++
        previous[c] = v
      }
    const rms = energy.map((e) => Math.sqrt(e / size))
    const [l, r] = rms.map((n, c) => n > 300 && Math.abs(cycles[c] - 12) <= 1)
    const target = l && r ? 2 : l && rms[1] < 4 ? 0 : r && rms[0] < 4 ? 1 : -1
    if (target >= 0 && ++spans[target] === 25) seen.push(target)
  }
  t.diagnostic('600 Hz left, right, both in ms · ' + spans.map((n) => 20 * n).join(' / '))
  assert.deepEqual(seen, [0, 1, 2], 'at least half a second on each output in order')
}
