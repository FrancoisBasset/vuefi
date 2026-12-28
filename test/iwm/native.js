// Compile the shipping Intel transport against one of two isolated bus models.
// Keep the device ABI and build flags in sync across both host suites.
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { toolchain } from '../../src/build.js'
import { sources, shared } from '../../drivers/iwm9560/build.mjs'
import { root, scratch } from '../support.js'

const exec = promisify(execFile)
const driver = path.join(root, 'drivers/iwm9560')
export const firmware = path.join(driver, 'firmware', 'iwlwifi-9000-pu-b0-jf-b0-46.ucode')
export const native = process.platform === 'linux' && process.arch === 'x64'

export async function testDriver(t, scenarios, station = false) {
  const dir = await scratch(t)
  const { cc, env } = toolchain()
  const opts = {
    cwd: dir,
    env: {
      ...env,
      ZIG_GLOBAL_CACHE_DIR: path.join(dir, 'cache'),
      ZIG_LOCAL_CACHE_DIR: path.join(dir, 'local')
    }
  }
  const run = (args) => exec(cc[0], [...cc.slice(1), ...args], opts)
  const sanitizer = process.env.VUEFI_SANITIZE
    ? ['-fsanitize=address,undefined', '-fno-sanitize-recover=all', '-fno-omit-frame-pointer', '-g']
    : []
  const includes = ['port/hostap', 'hostap', 'hostap/utils', 'port', 'intel/iwl', 'intel/wlan']
  const flags = [
    '-std=gnu11',
    '-fshort-wchar',
    '-fno-builtin',
    '-fno-strict-aliasing',
    '-fwrapv',
    '-O1',
    '-DIWM_HOST_TEST',
    '-UNDEBUG',
    '-Werror=uninitialized',
    '-ffunction-sections',
    '-fdata-sections',
    ...sanitizer,
    ...includes.flatMap((dir) => ['-I', path.join(driver, dir)]),
    ...(station
      ? [
          '-DIWM_STATION',
          '-DIWM_TEST_ENTROPY',
          '-I',
          path.join(driver, 'acer'),
          '-iquote',
          path.join(root, 'tools/acer9560')
        ]
      : ['-DIWM_TEST_CLOCK']),
    '-iquote',
    path.join(root, 'runtime')
  ]
  const files = sources.filter(
    (f) => f.endsWith('.c') && (!station || !['port/main.c', 'port/pci.c'].includes(f))
  )
  if (station)
    files.push(
      'acer/bus.c',
      'acer/pool.c',
      'acer/keyboard.c',
      'acer/station.c',
      '../../runtime/net/stack.c',
      '../../test/iwm/station-board.c',
      '../../test/iwm/station-host.c'
    )
  else files.push('../../test/iwm/harness.c')
  const stack = [
    '-include',
    'sys/types.h',
    ...['net/port', 'vendor/lwip', 'vendor/lwip/include'].flatMap((dir) => [
      '-I',
      path.join(root, 'runtime', dir)
    ])
  ]
  const objects = []
  for (const name of files) {
    const out = 'unit' + objects.length + '.o'
    await run([
      ...(name.endsWith('net/stack.c') ? stack : []),
      ...flags,
      ...(name.startsWith('intel/') ? ['-fpack-struct=1'] : []),
      '-c',
      path.resolve(driver, name),
      '-o',
      out
    ])
    objects.push(out)
  }
  const harness = path.join(dir, 'controller')
  // Non-PIE keeps the real contiguous test arena below 4 GiB.
  await run([...sanitizer, ...(station ? ['-no-pie'] : []), '-Wl,--gc-sections', ...objects, '-o', harness])
  for (const scenario of scenarios) {
    await t.test(scenario, async () => {
      await exec(harness, [firmware, scenario], { ...opts, timeout: 15000 })
    })
  }
}

// Check the exact source offer without relying on a host tar executable.
export async function verifySources(data, extra = [], generated = new Map(), extract) {
  const tar = gunzipSync(data)
  const manifest = new Set([
    ...shared,
    ...sources.map((file) => 'drivers/iwm9560/' + file),
    ...extra,
    ...generated.keys()
  ])
  let offset = 0
  while (tar[offset]) {
    const header = tar.subarray(offset, offset + 512)
    const name = header.toString('ascii', 0, header.indexOf(0))
    assert.ok(manifest.delete(name), name)
    assert.equal(header[156], 48)
    assert.equal(header.toString('ascii', 257, 262), 'ustar')
    const length = parseInt(header.toString('ascii', 124, 135), 8)
    const checksum = parseInt(header.toString('ascii', 148, 154), 8)
    assert.equal(
      header.fill(32, 148, 156).reduce((a, b) => a + b, 0),
      checksum
    )
    offset += 512
    assert.ok(!name.includes('..') && /^[a-zA-Z0-9._][a-zA-Z0-9._/-]*$/.test(name))
    const entry = tar.subarray(offset, offset + length)
    assert.deepEqual(entry, generated.get(name) ?? (await fs.readFile(path.join(root, name))))
    if (extract) {
      const file = path.join(extract, name)
      await fs.mkdir(path.dirname(file), { recursive: true })
      await fs.writeFile(file, entry, { flag: 'wx' })
    }
    offset += Math.ceil(length / 512) * 512
  }
  assert.equal(manifest.size, 0)
  assert.deepEqual(tar.subarray(offset), Buffer.alloc(1024))
}
