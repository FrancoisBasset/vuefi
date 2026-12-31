// SPDX-License-Identifier: MIT
// Standalone build script, also usable from the source bundle on boot media.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'

const run = promisify(execFile)
const here = path.dirname(fileURLToPath(import.meta.url))
const list = (await fs.readFile(path.join(here, 'sources.list'), 'utf8')).trim().split(/\r?\n/)
export const sources = [...list, 'sources.list', 'build.mjs', 'COPYING', 'OPENBSD', 'ORIGINS.md', 'README.md']
export const shared = [
  'LICENSE',
  'runtime/protocols.h',
  ...['services', 'pci-io', 'wireless', 'snp', 'name'].map((name) => 'runtime/uefi/' + name + '.h')
]

export function buildDriver(tools) {
  return compileIntel(tools)
}
export function buildStation(tools, atlas, options = {}) {
  if (!atlas) throw new Error('Station font atlas missing.')
  return compileIntel(tools, atlas, options)
}

async function compileIntel(
  { cc = ['clang'], efi = ['lld-link'], env = process.env } = {},
  atlas,
  { fixture = false, application = false, dev = false } = {}
) {
  const cwd = await fs.mkdtemp(path.join(tmpdir(), 'iwm9560-'))
  const invoke = async ([bin, ...command], args) => {
    try {
      await run(bin, [...command, ...args], {
        cwd,
        windowsHide: true,
        timeout: 90000,
        env: {
          ...env,
          ZIG_LOCAL_CACHE_DIR: path.join(cwd, 'local'),
          ZIG_GLOBAL_CACHE_DIR: path.join(cwd, 'cache')
        }
      })
    } catch (e) {
      throw new Error('Intel 9560 driver compilation failed.\n' + (e.stderr || e.message).slice(0, 3000))
    }
  }
  const flags = [
    '-target',
    'x86_64-windows-msvc',
    '-mno-red-zone',
    '-mno-stack-arg-probe',
    '-fshort-wchar',
    '-ffunction-sections',
    '-fdata-sections',
    '-fno-stack-protector',
    '-ffreestanding',
    '-fno-builtin',
    '-fno-strict-aliasing',
    '-fwrapv',
    '-Oz',
    '-g0',
    '-std=gnu11',
    '-Werror',
    '-Wuninitialized',
    ...['port/hostap', 'hostap', 'hostap/utils', 'port', 'intel/iwl', 'intel/wlan', '../../runtime'].flatMap(
      (dir) => ['-I', path.resolve(here, dir)]
    )
  ]
  const files = list.filter(
    (name) => name.endsWith('.c') && (!atlas || !['port/main.c', 'port/pci.c'].includes(name))
  )
  if (atlas) {
    flags.push(
      '-DIWM_STATION',
      // The standalone station is a user-selected tool with its own UI.
      '-DVUEFI_DEV=' + Number(!application || dev === true),
      '-I',
      cwd,
      '-I',
      path.join(here, 'acer'),
      '-iquote',
      path.join(here, '../../tools/acer9560')
    )
    files.push('acer/bus.c', 'acer/pool.c', 'acer/station.c', 'acer/keyboard.c', '../../runtime/net/stack.c')
    if (application) flags.push('-DIWM_APP')
    if (fixture) {
      flags.push('-DIWM_TEST_ENTROPY')
      files.push('../../test/iwm/station-vm.c')
    } else files.push('acer/io.c', 'acer/entry.c')
  }
  const linkName = atlas ? 'ACER9560.EFI' : 'IWM9560.EFI'
  const stack = ['net/port', 'vendor/lwip', 'vendor/lwip/include'].flatMap((dir) => [
    '-I',
    path.resolve(here, '../../runtime', dir)
  ])
  const objects = files.map((_, i) => 'iwm' + i + '.o')
  try {
    if (atlas) await fs.writeFile(path.join(cwd, 'atlas.h'), atlas)
    // Limit memory consumption when using Zig on a laptop.
    for (let i = 0; i < files.length; i += 2) {
      const pair = files
        .slice(i, i + 2)
        .map((file, j) =>
          invoke(cc, [
            ...(file.endsWith('net/stack.c') ? stack : []),
            ...flags,
            ...(file.startsWith('intel/') ? ['-fpack-struct=1'] : []),
            '-c',
            path.join(here, file),
            '-o',
            objects[i + j]
          ])
        )
      const error = (await Promise.allSettled(pair)).find((p) => p.status === 'rejected')
      if (error) throw error.reason
    }
    await invoke(efi, [
      '/entry:efi_main',
      atlas ? '/subsystem:efi_application' : '/subsystem:efi_boot_service_driver',
      '/nodefaultlib',
      '/machine:x64',
      '/timestamp:0',
      '/opt:ref',
      '/out:' + linkName,
      ...objects
    ])
    return await fs.readFile(path.join(cwd, linkName))
  } finally {
    await fs.rm(cwd, { force: true, recursive: true })
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  if (['--acer9560', '--acer-app'].includes(process.argv[2])) {
    const application = process.argv[2] === '--acer-app'
    const atlas = await fs.readFile(path.join(here, 'acer/generated/atlas.h'))
    await fs.writeFile(
      application ? 'VNET9560.EFI' : 'ACER9560.EFI',
      await buildStation(undefined, atlas, { application, dev: process.argv.includes('--dev') }),
      { flag: 'wx' }
    )
  } else await fs.writeFile('IWM9560.EFI', await buildDriver(), { flag: 'wx' })
