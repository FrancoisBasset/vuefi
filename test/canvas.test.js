import test from 'node:test'
import assert from 'node:assert/strict'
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
