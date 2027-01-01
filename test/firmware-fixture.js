import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { toolchain } from '../src/build.js'
import { compile } from '../src/compiler/index.js'
import { root } from './support.js'
import { createISO } from '../src/media/iso.js'
import { efiFiles } from './iso.js'

// This deliberately uses a separate build, so the double can never be
// selected in the compiler or included in the release binary.
export async function buildFixture(project, fixture) {
  const app = compile(project)
  await fs.writeFile(path.join(project, 'assets.h'), app.assets)
  await fs.writeFile(
    path.join(project, 'app.c'),
    '#define efi_main ' + fixture + '_test_entry\n' + app.body + '\n#include "' + fixture + '-firmware.h"\n'
  )
  return buildLauncher(project, 'app.c', app)
}

// Reuse the production profile on the same hybrid media with only the
// application rebuilt to register the simulated firmware Wi-Fi service.
export async function wifiFixture(project, iso) {
  const profile = efiFiles(await fs.readFile(iso)).get('WIFI.CFG')
  if (!profile) throw new Error('Missing private profile in the production ISO')
  await buildFixture(project, 'wifi')
  const entry = await fs.readFile(path.join(project, 'disk/EFI/BOOT/BOOTX64.EFI'))
  const disk = path.join(project, 'fixture.iso')
  await fs.writeFile(disk, createISO(entry, [{ name: 'WIFI.CFG', data: profile }]), { mode: 0o600 })
  return disk
}

// A standalone launcher can register a test device before starting an
// unchanged application under the firmware's own boot services.
export async function buildLauncher(
  project,
  source,
  { network, stream = false, tls, anchors, includeDirs = [], extraSources = [] } = {}
) {
  const { cc, efi, env } = toolchain()
  const src = path.join(root, 'runtime')
  const lwip = path.join(src, 'vendor', 'lwip')
  const image = path.join(project, 'disk', 'EFI', 'BOOT')
  await fs.mkdir(image, { recursive: true })
  const machine = ['-target', 'x86_64-windows-msvc', '-mno-red-zone', '-mno-stack-arg-probe']
  const args = [
    ...machine,
    '-ffreestanding',
    '-fshort-wchar',
    '-fno-builtin',
    '-fno-stack-protector',
    '-fno-strict-aliasing',
    '-fwrapv',
    // Match the native build. No libc is available for vector drawing in UEFI.
    '-fno-math-errno',
    '-ffp-contract=off',
    '-Oz',
    '-g0',
    '-DUSE_STREAM=' + Number(stream),
    '-I',
    project,
    '-I',
    src,
    '-I',
    path.join(root, 'test'),
    '-ffunction-sections',
    '-fdata-sections',
    '-c'
  ]
  const run = (cmd, args) =>
    promisify(execFile)(cmd[0], [...cmd.slice(1), ...args], {
      cwd: project,
      env: {
        ...env,
        ZIG_GLOBAL_CACHE_DIR: path.join(project, 'cache'),
        ZIG_LOCAL_CACHE_DIR: path.join(project, 'local')
      }
    })
  const objects = []
  const includes = includeDirs.flatMap((dir) => ['-I', dir])
  for (const file of [source, ...extraSources]) {
    const object = objects.length ? 'extra' + objects.length + '.o' : 'app.o'
    await run(cc, [...args, ...includes, file, '-o', object])
    objects.push(object)
  }
  if (network)
    await run(cc, [
      ...args,
      '-I',
      path.join(src, 'net', 'port'),
      '-I',
      lwip,
      '-I',
      path.join(lwip, 'include'),
      path.join(src, 'net', 'stack.c'),
      '-o',
      'stack.o'
    ])
  const secure = tls
    ? await (
        await import('../src/tls.js')
      ).buildTls({
        runtime: src,
        tools: { cc },
        machine,
        opts: { cwd: project },
        native: run,
        anchors
      })
    : []
  await run(efi, [
    '/entry:efi_main',
    '/subsystem:efi_application',
    '/nodefaultlib',
    '/machine:x64',
    '/opt:ref',
    '/out:disk/EFI/BOOT/BOOTX64.EFI',
    ...objects,
    ...(network ? ['stack.o'] : []),
    ...secure
  ])
}
