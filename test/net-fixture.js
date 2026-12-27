import { once } from 'node:events'
import fs from 'node:fs/promises'
import path from 'node:path'
import { machine } from '../src/qemu.js'
import { build } from '../src/build.js'
import { scratch } from './support.js'
import { openVM } from './ovmf.js'

export async function listen(t, server, { ipv6 = false } = {}) {
  server.listen(0, ipv6 ? '::1' : '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return (ipv6 ? 'http://[fec0::2]:' : 'http://10.0.2.2:') + server.address().port
}
export async function boot(t, source, tag, network = {}, background = 0x101e29, ca, pointing) {
  const project = await scratch(t, source)
  if (ca) await fs.writeFile(path.join(project, 'trust.pem'), ca)
  await fs.writeFile(
    path.join(project, 'vuefi.config.json'),
    JSON.stringify({
      network: {
        timeout: 12000,
        dhcp: false,
        ip: '10.0.2.42',
        netmask: '255.255.255.0',
        gateway: '10.0.2.2',
        dns: '10.0.2.3',
        ...network
      }
    })
  )
  const { iso, networkAdapter } = await build(project)
  const vm = machine(
    iso,
    ['-display', 'none', '-qmp', 'stdio', '-monitor', 'none'],
    'usb',
    'nat',
    networkAdapter
  )
  // Advancing the guest clock exercises expiry without changing the host.
  if (ca) vm.args.push('-rtc', 'base=' + new Date(Date.now() + 36 * 3600000).toISOString().slice(0, 19))
  return openVM(t, vm, { name: tag, background, media: 'usb', project, pointing })
}

export async function press(vm, id, x = 0.5, y = 0.5) {
  const b = typeof id === 'string' ? vm.ui.id(id) : id
  await vm.move(Math.round(b.x + b.w * x), Math.round(b.y + b.h * y))
  await vm.input('mouse_button 1')
  await vm.input('mouse_button 0')
}
