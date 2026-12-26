import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { makeFilm } from './film.js'
import { PNG } from 'pngjs'
import { scratch, preview } from './support.js'
import { compile } from '../src/compiler/index.js'

test('Canvas bitmap persists across view updates, scales, clears and responds to pointer coordinates', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const art=ref(null)
  const n=ref(0)
  function stamp(e){
    const brush=art.value.getContext('2d')
    brush.fillStyle=n.value===0?'#0066ff':'#dd2244'
    brush.fillRect(e.offsetX-4,e.offsetY-4,9,9)
    n.value++
  }
  function clear(){const pen=art.value.getContext('2d')
    pen.clearRect(0,0,art.value.width,art.value.height)
    n.value=0
  }
  </script><template><main><canvas ref="art" id="canvas" width="100" height="75" @click="stamp"/>
    <button @click="clear">Clear {{n}}</button></main></template>`
  )
  const ui = await preview(dir, 400, 300)
  ui.tap('canvas', 0.25, 0.2)
  ui.tap('canvas', 0.75, 0.8)
  const at = (x, y) => ui.rgb[(8 + y) * 400 + 8 + x]
  assert.equal(at(25, 15), 0x0066ff)
  assert.equal(at(75, 60), 0xdd2244)
  ui.click('Clear 2')
  assert.equal(at(25, 15), 0xffffff)
  assert.equal(at(75, 60), 0xffffff)
})
test('declarative drawing, clip rectangle, winding rules, alpha, gradients and transforms', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const shift=ref(false)
  function paint(c){
    c.fillStyle='rgb(10, 52, 86)'
    c.fillRect(0,0,150,150)
    c.save()
    c.beginPath()
    c.rect(0,0,60,60)
    c.clip()
    c.fillStyle='rgba(255,255,255,0.5)'
    c.fillRect(0,0,70,70)
    c.restore()
    c.beginPath()
    c.rect(10,70,60,60)
    c.rect(20,80,40,40)
    c.fillStyle='hsl(120,100%,50%)'
    c.fill('evenodd')
    c.translate(100,shift.value?90:40)
    c.rotate(Math.PI/4)
    c.fillStyle='#ff0000'
    c.fillRect(-15,-15,30,30)
    c.resetTransform()
    const shade=c.createRadialGradient(125,125,0,125,125,18)
    shade.addColorStop(0,'black')
    shade.addColorStop(1,'#ffffffff')
    c.fillStyle=shade
    c.beginPath()
    c.arc(125,125,18,0,2*Math.PI)
    c.fill()
  }
  </script><template><main><canvas @draw="paint" width="150" height="150"/>
  <button @click="shift=!shift">Move</button></main></template>`
  )
  const ui = await preview(dir, 300, 300)
  const at = (x, y) => ui.rgb[(8 + y) * 300 + x + 8]
  assert.equal(at(10, 10), 0x859aab)
  assert.equal(at(64, 10), 0x0a3456)
  assert.equal(at(15, 100), 0x00ff00)
  assert.equal(at(26, 100), 0x0a3456)
  assert.equal(at(100, 40), 0xff0000)
  assert.equal(at(113, 53), 0x0a3456)
  assert.ok(at(125, 125) < at(135, 125) && at(135, 125) < at(141, 125))
  ui.click('Move')
  assert.equal(at(100, 40), 0x0a3456)
  assert.equal(at(100, 90), 0xff0000)
})
test('drawImage copies another surface, measureText uses the actual font and canvas paths are bounded', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const src=ref(null)
  const out=ref(null)
  const w=ref(0)
  onMounted(()=>{
    const a=src.value.getContext('2d')
    const b=out.value.getContext('2d')
    a.fillStyle='#fe1288'
    a.fillRect(0,0,40,40)
    b.drawImage(src.value,30,20,20,20)
    b.font='18px Inter'
    b.fillText('Test',0,17)
    w.value=b.measureText('Test').width
  })
  </script><template><main>
  <canvas ref="src" width="40" height="40"/>
  <canvas id="copy" ref="out" width="120" height="50"/>
  <p>{{w}}</p></main></template>`
  )
  const ui = await preview(dir, 240, 200)
  const p = ui.id('copy')
  assert.equal(ui.rgb[(p.y + 25) * 240 + p.x + 35], 0xfe1288)
  assert.ok(Number(ui.texts().at(-1)) > 25)
  for (const [html, re] of [
    ['<canvas width="0"/>', /dimensions/],
    ['<canvas width="3000"/>', /dimensions/],
    ['<canvas @draw="c=>c.blur()"/>', /Unsupported canvas/],
    ['<canvas @draw="c=>c.fillRect(1)"/>', /four|4/]
  ]) {
    const bad = await scratch(t, '<template>' + html + '</template>')
    assert.throws(() => compile(bad), re)
  }
})

test('ImageData captures straight RGBA, clamps channel writes and ignores the draw transform for dirty copies', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
  const art=ref(null)
  const report=ref('')
  onMounted(()=>{
    const c=art.value.getContext('2d')
    c.fillStyle='#ff5500'
    c.fillRect(0,0,3,2)
    const p=c.getImageData(-1,-1,4,3)
    const channels=p.data
    report.value=p.width+'x'+p.height+' '+channels.length+' '+p.data[3]+'/'+p.data[23]+'/'+channels[21]
    channels[20] -= 300
    p.data[21] *= 1000
    p.data[22] = 126
    p.data[22]++
    p.data[23] += 50
    c.scale(2,2)
    c.globalAlpha=0
    c.putImageData(p,4,3,1,1,2,1)
    const row=c.createImageData(2,1)
    row.data[0]=255
    row.data[3]=255
    c.putImageData(row,10,9)
    c.putImageData(c.getImageData(0,0,2,1),10,10)
  })
  </script>
  <template><main><canvas ref="art" id="pad" width="32" height="32"/><p>{{report}}</p></main></template>`
  )
  const ui = await preview(dir, 800, 600)
  const { x, y } = ui.id('pad')
  const at = (i, j) => ui.rgb[(y + j) * 800 + x + i]
  assert.ok(ui.find('4x3 48 0/255/85'), ui.texts().join(' '))
  assert.equal(at(0, 0), 0xff5500)
  assert.equal(at(5, 4), 0x00ff7f)
  assert.equal(at(6, 4), 0xff5500)
  assert.equal(at(7, 4), 0xffffff)
  assert.equal(at(10, 9), 0xff0000)
  assert.equal(at(11, 10), 0xff5500)
})

test('nonrectangular clips, even-odd holes and nested saves constrain fills and clearRect', async (t) => {
  const dir = await scratch(
    t,
    `<script setup>
 function paint(c){
   c.fillStyle='#315555'
   c.fillRect(0,0,100,100)
   c.save()
   c.beginPath()
   c.arc(50,50,45,0,2*Math.PI)
   c.rect(43,43,14,14)
   c.clip('evenodd')
   c.fillStyle='#aabbcc'
   c.fillRect(0,0,100,100)
   c.save()
   c.beginPath()
   c.moveTo(0,0)
   c.lineTo(50,0)
   c.lineTo(0,100)
   c.closePath()
   c.clip()
   c.clearRect(0,0,100,100)
   c.restore()
   c.fillStyle='#ee2211'
   c.fillRect(0,65,100,35)
   c.restore()
   c.fillStyle='#ff5500'
   c.fillRect(0,0,8,8)
 }
 </script><template><main><canvas id="pad" width="100" height="100" @draw="paint"/></main></template>`
  )
  const ui = await preview(dir, 800, 600)
  const { x, y } = ui.id('pad')
  const at = (i, j) => ui.rgb[(y + j) * 800 + x + i]
  assert.equal(at(3, 3), 0xff5500)
  assert.equal(at(90, 10), 0x315555)
  assert.equal(at(52, 52), 0x315555)
  assert.equal(at(15, 40), 0xffffff)
  assert.equal(at(2, 40), 0x315555)
  assert.equal(at(60, 40), 0xaabbcc)
  assert.equal(at(50, 80), 0xee2211)
  assert.equal(at(50, 99), 0x315555)
})
test('ImageData rejects dynamic allocation sizes and out-of-range channel writes', async (t) => {
  const app = (body) => `<script setup>
    const n=ref(4)
    function paint(c){${body}}
  </script><template><canvas @draw="paint"/></template>`
  const dir = await scratch(t, app(`const p=c.getImageData(0,0,n.value,1)`))
  assert.throws(() => compile(dir), /ImageData width or height/)
  const bad = await scratch(t, app(`const p=c.createImageData(3,2);p.data[24]=12`))
  const ui = await preview(bad)
  assert.match(ui.fault(), /channel out of bounds/)
})

test('drawImage reads loaded images and actual video frames after seeking, destination-over respects existing ink', async (t) => {
  const dir = await scratch(t)
  await makeFilm(dir)
  const img = new PNG({ width: 8, height: 8 })
  for (let i = 0; i < 64; i++) img.data.writeUInt32BE(0x55bb11ff, i * 4)
  await fs.writeFile(path.join(dir, 'source.png'), PNG.sync.write(img))
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
 const film=ref(null)
 const photo=ref(null)
 function draw(c){
   c.drawImage(film.value,0,0,160,90)
   c.drawImage(photo.value,25,10)
   c.globalCompositeOperation='destination-over'
   c.fillStyle='#ff00ff'
   c.fillRect(0,0,180,90)
 }
 </script>
 <template><main>
   <video ref="film" src="./clip.mp4" storage="external" controls />
   <img ref="photo" src="./source.png"/>
   <canvas id="canvas" width="180" height="90" @draw="draw"/>
   <p>{{film.videoWidth}} × {{film.videoHeight}}</p>
   <button @click="film.value.seekMs(1400)">Blue</button>
   <button @click="film.value.seekMs(0)">Red</button>
 </main></template>`
  )
  const ui = await preview(dir, 800, 600)
  const { x, y } = ui.id('canvas')
  const at = (i, j) => ui.rgb[(y + j) * 800 + x + i]
  assert.equal(at(27, 12), 0x55bb11)
  assert.equal(at(32, 18), 0xff0000)
  assert.equal(at(167, 20), 0xff00ff)
  assert.ok(ui.find('160 × 90'))
  ui.click('Blue')
  assert.equal(at(100, 50), 0x0000ff)
  assert.equal(at(27, 12), 0x55bb11)
  ui.click('Red')
  assert.equal(at(100, 50), 0xff0000)
})
