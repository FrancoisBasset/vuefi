// SPDX-License-Identifier: MIT
// Build an isolated EFI loader with VueFI's font compiler and ISO writer.
import { readFileSync as file, writeFileSync as save, mkdirSync } from 'node:fs'
import { execFileSync as run } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve, join } from 'node:path'
import { createRequire } from 'node:module'

const here = fileURLToPath(new URL('.', import.meta.url))
const args = process.argv.slice(2)
const vmTests = args.includes('--vm-tests')
const paths = args.filter((arg) => arg !== '--vm-tests')
if (paths.length > 1 || paths[0]?.startsWith('-'))
  throw new Error('Usage: node build.mjs [vuefi] [--vm-tests]')
const root = resolve(paths[0] || join(here, '../..'))
process.chdir(here)
const { fonts } = await import(pathToFileURL(join(root, 'src/compiler/font.js')))
const { createISO } = await import(pathToFileURL(join(root, 'src/media/iso.js')))
const chars = new Set(
  Array.from({ length: 224 }, (_, i) => String.fromCharCode(i + 32)).filter((c) => c < '\x7f' || c > '\xa0')
)
const code = fonts(
  [14, 16, 20, 26, 34].flatMap((n) => [
    [n + '/0', chars],
    [Math.round(n * 1.35) + '/1', chars]
  ])
)
mkdirSync('out', { recursive: true })
save('out/atlas.h', code)
const license = file(createRequire(join(root, 'package.json')).resolve('@fontsource/inter/LICENSE'))
function build(source, name) {
  run(
    'clang',
    [
      '-std=gnu11',
      '-ffreestanding',
      '-fno-builtin',
      '-fshort-wchar',
      '-mno-red-zone',
      '-fno-stack-protector',
      '-fno-strict-aliasing',
      '-target',
      'x86_64-pc-windows-msvc',
      '-O2',
      '-Wall',
      '-Wextra',
      '-Werror',
      '-Wno-unused-variable',
      '-Wno-unused-parameter',
      '-iquote',
      join(root, 'runtime'),
      '-iquote',
      'out',
      '-c',
      source,
      '-o',
      'out/' + name + '.obj'
    ],
    { stdio: 'inherit' }
  )
  run(
    'lld-link',
    [
      '/entry:efi_main',
      '/subsystem:efi_application',
      '/nodefaultlib',
      '/timestamp:0',
      '/out:out/' + name + '.efi',
      'out/' + name + '.obj'
    ],
    { stdio: 'inherit' }
  )
  const boot = file('out/' + name + '.efi')
  const iso = createISO(boot, [{ name: 'INTER.TXT', data: license }])
  save('out/' + name + '.iso', iso)
  console.log(name, boot.length, 'bytes EFI,', iso.length, 'bytes ISO')
}
save('out/INTER.TXT', license)
build('acer.c', 'VueFI-9560-SCI')
if (vmTests) build('q35/vm.c', 'q35-only')
if (vmTests) build('q35/timed.c', 'timed-only')
