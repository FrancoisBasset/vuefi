import fs from 'node:fs/promises'
import path from 'node:path'

// A manifest name is data, never a path. Unscope npm packages and reject
// separators, hidden names, device names and unsafe or oversized filenames.
function portable(name) {
  return (
    typeof name === 'string' &&
    Buffer.byteLength(name) <= 200 &&
    /^[\p{L}\p{N}_][\p{L}\p{N}\p{M}._ +()-]*$/u.test(name) &&
    !/[. ]$/.test(name) &&
    !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name)
  )
}

export async function isoName(project) {
  const file = path.join(project, 'package.json')
  let name
  try {
    const stat = await fs.lstat(file)
    if (stat.isFile() && stat.size <= 262144) {
      const pkg = JSON.parse(await fs.readFile(file, 'utf8'))
      if (typeof pkg?.name === 'string') name = pkg.name.replace(/^@[\w.-]+\//, '')
    }
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error
  }
  if (!portable(name)) name = path.basename(path.resolve(project))
  return (portable(name) ? name : 'vuefi') + '.iso'
}
