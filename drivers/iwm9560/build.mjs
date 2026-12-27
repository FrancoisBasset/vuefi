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

export async function buildDriver({ cc = ['clang'], efi = ['lld-link'], env = process.env } = {}) {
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
  const files = list.filter((name) => name.endsWith('.c'))
  const objects = files.map((_, i) => 'iwm' + i + '.o')
  try {
    // Limit memory consumption when using Zig on a laptop.
    for (let i = 0; i < files.length; i += 2) {
      const pair = files
        .slice(i, i + 2)
        .map((file, j) =>
          invoke(cc, [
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
      '/subsystem:efi_boot_service_driver',
      '/nodefaultlib',
      '/machine:x64',
      '/timestamp:0',
      '/opt:ref',
      '/out:IWM9560.EFI',
      ...objects
    ])
    return await fs.readFile(path.join(cwd, 'IWM9560.EFI'))
  } finally {
    await fs.rm(cwd, { force: true, recursive: true })
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await fs.writeFile('IWM9560.EFI', await buildDriver(), { flag: 'wx' })
