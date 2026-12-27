import path from 'node:path'
import fs from 'node:fs/promises'
import os from 'node:os'
import { bytes } from './compiler/font.js'
import { trustedRoots } from './compiler/trust.js'

// Build the unmodified upstream sources in separate translation units.
// Reuse only within this process (e.g. one gallery build), and compile the
// application-specific roots separately even when reusing library objects.
const cache = new Map()
export async function buildTls({ runtime, tools, machine, opts, native, anchors }) {
  const port = path.join(runtime, 'net', 'tls')
  const library = path.join(runtime, 'vendor', 'mbedtls')
  const tf = path.join(library, 'tf-psa-crypto')
  const includes = [
    opts.cwd,
    port,
    path.join(runtime, 'net', 'port'),
    path.join(library, 'include'),
    path.join(library, 'library'),
    ...[
      'platform',
      'extras',
      'include',
      'core',
      'drivers/builtin/include',
      'drivers/builtin/src',
      'dispatch',
      'utilities'
    ].map((dir) => path.join(tf, dir))
  ]
  const flags = [
    ...machine,
    '-ffunction-sections',
    '-fdata-sections',
    '-std=c11',
    '-ffreestanding',
    '-fshort-wchar',
    '-fno-builtin',
    '-fno-stack-protector',
    '-fwrapv',
    '-Oz',
    '-g0',
    '-U_WIN32',
    '-U_WIN64',
    '-U_MSC_VER',
    '-DNDEBUG',
    '-Werror',
    ...includes.flatMap((dir) => ['-I', dir]),
    '-DMBEDTLS_CONFIG_FILE="vf_tls.h"',
    '-DTF_PSA_CRYPTO_CONFIG_FILE="vf_psa.h"'
  ]
  const roots = trustedRoots(anchors)
  const data =
    `static const unsigned char certificates[]=${bytes(Buffer.concat(roots))};\n` +
    `static const unsigned cert_sizes[]={${roots.map((root) => root.length).join(',')}};\n` +
    `static const int custom_trust=${Number(!!anchors)};\n`
  await fs.writeFile(path.join(opts.cwd, 'trust.h'), data)
  const files = (await fs.readFile(path.join(port, 'sources.list'), 'utf8')).trim().split(/\r?\n/)
  const names = files.map((_, i) => 'tls' + i + '.o')
  const key = JSON.stringify(tools.cc)
  const compile = (source, out) => native(tools.cc, [...flags, '-c', source, '-o', out], opts)
  async function libraryObjects() {
    if (!cache.has(key)) {
      const objects = []
      let next = 0
      let failure
      async function worker() {
        while (!failure && next < files.length) {
          const i = next++
          try {
            await compile(path.join(library, files[i]), names[i])
            objects[i] = await fs.readFile(path.join(opts.cwd, names[i]))
          } catch (error) {
            failure = error
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(os.availableParallelism(), 4) }, worker))
      if (failure) throw failure
      cache.set(key, objects)
    } else {
      const cached = cache.get(key)
      await Promise.all(names.map((name, i) => fs.writeFile(path.join(opts.cwd, name), cached[i])))
    }
  }
  await compile(path.join(port, 'session.c'), 'tls.o')
  await libraryObjects()
  return ['tls.o', ...names]
}
