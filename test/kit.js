// Optional output of test:package. Keep the actual archive installed in
// the test and the binaries built from it, even if a checkout has changed.
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

const digest = (data) => createHash('sha256').update(data).digest('hex')

export async function exportKit(dir, entries) {
  const sums = []
  const names = Object.keys(entries).sort()
  for (const name of names) {
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(name) || name.toUpperCase() === 'SHA256SUMS')
      throw new Error('Invalid kit file name: ' + name)
  }
  // An existing destination (including a link) must never be replaced.
  await fs.mkdir(dir)
  for (const name of names) {
    const file = path.join(dir, name)
    const expected = digest(entries[name])
    await fs.writeFile(file, entries[name], { flag: 'wx' })
    if (digest(await fs.readFile(file)) !== expected) throw new Error('Kit verification failed for ' + name)
    sums.push(expected + '  ' + name + '\n')
  }
  // Publish the manifest last. An interrupted write leaves no valid kit.
  await fs.writeFile(path.join(dir, 'SHA256SUMS'), sums.join(''), { flag: 'wx' })
}
