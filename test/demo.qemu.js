import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { example, scratch } from './support.js'
import { makeLargeFilm } from './large-film.js'
import { demoServer } from '../src/dev/demo.js'
import { boot, press } from './net-fixture.js'

test('demo · a single opt-in file, 64-bit ranges, bounded access and replacement detection', async (t) => {
  const dir = await scratch(t)
  const size = 2 ** 32 + 425000
  const file = await makeLargeFilm(dir, size)
  const link = path.join(dir, 'link.mp4')
  await fs.symlink(file, link)
  const other = path.join(dir, 'wrong.mov')
  await fs.writeFile(other, 'not a movie')
  for (const name of [link, other, path.join(dir, 'App.vue'), dir])
    await assert.rejects(demoServer(0, undefined, name), /regular MP4/)
  const server = await demoServer(0, undefined, file)
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.port
  const data = await (await fetch(base + '/videos')).json()
  const url = base + '/featured.mp4'
  assert.equal(data.videos.length, 3)
  assert.equal(data.videos[0].url, url)
  assert.ok(!JSON.stringify(data).includes('wide'))
  const header = await fetch(url, { method: 'HEAD' })
  assert.equal(header.status, 200)
  assert.equal(Number(header.headers.get('Content-Length')), size)
  const tag = header.headers.get('ETag')
  const headers = { 'If-Range': tag, Range: 'bytes=4294967296-4294967395', Origin: 'http://127.0.0.1:5173' }
  const result = await fetch(url, { headers })
  assert.equal(result.status, 206)
  assert.equal(result.headers.get('Content-Range'), 'bytes 4294967296-4294967395/' + size)
  assert.equal(result.headers.get('ETag'), tag)
  const source = await fs.open(file, 'r')
  const actual = Buffer.alloc(100)
  await source.read(actual, 0, 100, 2 ** 32)
  await source.close()
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), actual)
  assert.equal((await fetch(url, { headers, method: 'OPTIONS' })).status, 204)
  assert.equal((await fetch(url, { headers: { ...headers, Origin: 'https://remote.test' } })).status, 403)
  assert.equal((await fetch(url, { headers: { ...headers, Range: 'bytes=5-3' } })).status, 416)
  assert.equal((await fetch(url, { headers: { ...headers, Range: 'bytes=9007199254740992-' } })).status, 416)
  assert.equal(
    (await fetch(url, { headers: { ...headers, 'If-Range': '"different"' }, method: 'HEAD' })).status,
    200
  )
  assert.equal((await fetch(url + '?name=wide.mp4', { headers })).status, 404)
  assert.equal((await fetch(base + '/wide.mp4', { headers })).status, 404)
  await fs.rename(file, path.join(dir, 'moved.mp4'))
  assert.equal((await fetch(url, { headers })).status, 409)
  await fs.symlink(path.join(dir, 'App.vue'), file)
  assert.equal((await fetch(url, { headers })).status, 409)
  await fs.rename(other, file)
  assert.equal((await fetch(url, { headers })).status, 409)
})

test(
  'OVMF · open the selected host movie directly in Screening room and jump across 4 GiB',
  { timeout: 140000 },
  async (t) => {
    const file = await makeLargeFilm(await scratch(t), 2 ** 32 + 425000)
    const log = []
    const demo = await demoServer(0, (line) => log.push(line), file)
    t.after(() => demo.close())
    const source = (await fs.readFile(path.join(example('streaming'), 'App.vue'), 'utf8'))
      .replaceAll(':8181/videos', ':' + demo.port + demo.video)
      .replace('<main>', '<main @keydown.e="film.value.seekMs(9000)">')
      .replace(
        '</article>',
        `
  <div v-if="url!=='' && film.playing && !film.buffering && film.sizeMiB===4096 && film.currentTimeMs>400 && film.currentTimeMs<7000" style="width:28px;height:7px;background:#a2e8ff"/>
  <div v-if="url!=='' && !film.buffering && film.currentTimeMs>=9000 && film.currentFrame>=216" style="width:28px;height:7px;background:#89b169"/>
  <div v-if="url!=='' && film.error!==''" style="width:28px;height:7px;background:#decade"/>
 </article>`
      )
    const vm = await boot(t, source, 'featured', {}, 0x161623, undefined, 'ich9')
    await press(vm, 'play')
    const wait = async (color, tag) => {
      const frame = await vm.until((f) => f.rgb.includes(color) || f.rgb.includes(0xdecade), tag)
      await vm.capture('featured-' + tag, frame)
      assert.ok(frame.rgb.includes(color), JSON.stringify(log))
    }
    await wait(0xa2e8ff, 'start')
    await vm.keys('e')
    await wait(0x89b169, 'end')
    assert.ok(log.length > 1 && log.length < 10)
    assert.ok(log.every((line) => line === 'GET /featured.mp4'))
  }
)
