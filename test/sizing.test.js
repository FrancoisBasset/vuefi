import test from 'node:test'
import assert from 'node:assert/strict'
import { preview, scratch } from './support.js'

async function panel(t, body, css, script = '') {
  const dir = await scratch(
    t,
    `<script setup>${script}</script>
 <template><main>${body}</main></template>
 <style>main{padding:0;gap:0}${css}</style>`
  )
  const ui = await preview(dir, 600, 480)
  const box = (name) => {
    const { x, y, w, h } = ui.id(name)
    return [x, y, w, h]
  }
  const widths = (...ids) => ids.map((id) => box(id)[2])
  return { ui, box, widths }
}

test('fit-content arguments clamp lengths to the measured word and unbroken line and react to new text', async (t) => {
  const { ui, widths } = await panel(
    t,
    `
 <p id="one">Coast</p><p id="two">Coast Coast Coast Coast</p>
 <p id="min">Coast Coast Coast Coast</p><p id="max">Coast Coast Coast Coast</p>
 <button @click="short=!short" id="live">{{short ? "Coast" : "Coast Coast Coast Coast"}}</button>
 <p id="units">Coast Coast Coast Coast</p>`,
    `
 main{align-items:start}
 p,button{padding:0;border:0;font-size:16px}
 #one,#two{width:max-content}#min{width:fit-content(0)}#max{width:fit-content(30rem)}
 #live{width:fit-content(112px);font-size:16px}
 #units{font-size:18px;width:fit-content(clamp(80px, calc(20% - 1em), 130px))}
 `,
    'const short = ref(false)'
  )
  const [one, two] = widths('one', 'two')
  assert.ok(one > 20 && one < 90 && two > 130)
  assert.deepEqual(widths('min', 'max', 'live', 'units'), [one, two, 112, 102])
  ui.tap('live')
  assert.equal(ui.id('live').w, one)
  assert.ok(ui.id('live').focused)
})

test('fit limits use the final containing block for bounds, decoration and flex bases', async (t) => {
  const text = 'long enough to run over a short line'
  const { widths } = await panel(
    t,
    `
 <article><p id="a">${text}</p><p id="b">${text}</p></article>
 <section><span id="c">${text}</span><p id="d">${text}</p></section>`,
    `
 article,section{width:420px}
 p,span{box-sizing:content-box;padding:8px;border:2px solid black}
 #a{max-width:fit-content(calc(50% - 10px))}
 #b{width:0;min-width:fit-content(9em)}
 section{display:flex}
 #c{flex:0 0 fit-content(25%)}
 #d{flex:1}
 `
  )
  assert.deepEqual(widths('a', 'b', 'c', 'd'), [220, 164, 125, 295])
})

test('track keywords share measured words, full text and a capped size before fractional space', async (t) => {
  const text = 'Coast Coast Coast'
  const { ui, widths } = await panel(
    t,
    `
 <p id="one">Coast</p><p id="three">${text}</p>
 <section><p id="min">${text}</p><p id="max">${text}</p><p id="fit">${text}</p><p id="rest"/></section>`,
    `
 main>p{width:max-content}
 section{display:grid;grid-template-columns:min-content max-content fit-content(7rem) 1fr;gap:4px}
 `
  )
  const [one, three] = widths('one', 'three')
  assert.ok(one < 80 && three > 112)
  assert.deepEqual(widths('min', 'max', 'fit', 'rest'), [one, three, 112, 600 - one - three - 112 - 12])
  assert.equal(ui.id('min').h, 60)
})

test('minimum words override a fit cap, intrinsic maxima release spare room, and a span shares its demand', async (t) => {
  const text = 'Coast Coast Coast'
  const { widths, ui } = await panel(
    t,
    `
 <p id="one">Coast</p><p id="three">${text}</p>
 <section><p id="a">${text}</p><p id="b">${text}</p><p id="c">${text}</p><p id="d"/></section>
 <aside><div id="left"/><div id="right"/><div id="wide">${text}</div></aside>
 <footer><p id="f">${text}</p><p id="g">${text}</p></footer>`,
    `
 main>p{width:max-content}
 section{display:grid;grid-template-columns:fit-content(8px) minmax(min-content,max-content) minmax(0,min-content) 1fr;gap:2px}
 aside{display:grid;grid-template-columns:repeat(2,fit-content(144px));gap:16px}
 #wide{grid-column:1 / -1}
 footer{display:grid;grid-template-columns:repeat(2,minmax(min-content,max-content));width:214px;gap:8px}
 `
  )
  const [one, three] = widths('one', 'three')
  assert.deepEqual(widths('a', 'b', 'c', 'd'), [one, three, one, 600 - 2 * one - three - 6])
  assert.equal(ui.id('left').w + ui.id('right').w, three - 16)
  assert.deepEqual(widths('wide', 'f', 'g'), [three, 103, 103])
})

test('track functions in implicit columns and auto-height rows measure live wrapping after reflow', async (t) => {
  const { ui, widths } = await panel(
    t,
    `<section><button id="title" @click="short=!short">{{short ? "A" : "Along the shoreline"}}</button>
 <p id="text">One two three four five</p><p id="last">End</p></section>`,
    `
 section{display:grid;grid-auto-flow:column;grid-auto-columns:fit-content(15%) minmax(min-content,1fr) max-content;grid-template-rows:min-content;gap:6px}
 button{padding:0;border:0}
 `,
    'const short = ref(false)'
  )
  const [a, b, c] = widths('title', 'text', 'last')
  assert.equal(a, 90)
  assert.equal(a + b + c + 12, 600)
  assert.ok(ui.id('title').h >= 40)
  ui.tap('title')
  assert.ok(ui.id('title').w < 32 && ui.id('text').w > b)
  assert.equal(ui.id('last').w, c)
  assert.equal(ui.id('last').h, 20)
})

test('grid first and last baselines share a line independently in fixed and fractional rows', async (t) => {
  const { box } = await panel(
    t,
    `
 <section><p id="a">Orchid Field</p><p id="b">X</p>
 <p id="c">Orchid Field</p><p id="d">Y</p></section>`,
    `
 section{display:grid;grid-template:80px 1fr / 55px 55px;height:160px;align-items:first baseline}
 p{line-height:24px}#a,#c{margin:8px 0 6px}
 #c,#d{align-self:last baseline}
 `
  )
  assert.deepEqual(box('a'), [0, 8, 55, 48])
  assert.deepEqual(box('b'), [55, 8, 55, 24])
  assert.deepEqual(box('c'), [0, 106, 55, 48])
  assert.deepEqual(box('d'), [55, 130, 55, 24])
})

test('natural rows grow for the rise and drop in a baseline group, even after nested layout', async (t) => {
  const { ui, box } = await panel(
    t,
    `
 <section id="row"><article id="wrap"><p id="large">44</p></article><p id="small">km</p><p id="third">End</p></section><footer id="footer"/>`,
    `
 section{display:grid;grid-template-columns:100px 100px 100px;align-items:baseline}
 article{display:flex;padding-top:8px}
 #large{font-size:32px;line-height:40px}
 #small{font-size:16px;line-height:20px;margin-bottom:28px}
 #third{margin-top:auto;line-height:20px}
 footer{height:8px}
 `
  )
  // The shared coordinate is 8 + (40 + 23) / 2. A 16 px face uses (20 + 11) / 2.
  assert.equal(ui.id('large').y + 31, ui.id('small').y + 15)
  assert.deepEqual(box('small'), [100, 24, 100, 20])
  assert.equal(ui.id('footer').y, 72)
  assert.equal(ui.id('third').y, 52)
})

test('fractional weights below one preserve alignment space after freezing tracks with a large minimum', async (t) => {
  const { box, widths } = await panel(
    t,
    `
 <section><p id="a"/><p id="b"/></section>
 <div><p id="c"/><p id="d"/></div>
 <aside><p id="e"/><p id="f"/></aside>
 <footer><p id="g"/><p id="h"/></footer>`,
    `
 section,aside,div,footer{display:grid;grid-template-rows:32px;justify-content:center}
 section{grid-template-columns:0.25fr 0.5fr}
 div{grid-template-columns:minmax(200px,0.25fr) 0.5fr}
 aside{grid-template-columns:minmax(20px,90px) 1fr}
 footer{grid-template-columns:1fr}
 #h{grid-column:2;grid-row:1}
 `
  )
  assert.deepEqual(box('a'), [75, 0, 150, 32])
  assert.deepEqual(box('b'), [225, 0, 300, 32])
  assert.deepEqual(box('c'), [100, 32, 200, 32])
  assert.deepEqual(box('d'), [300, 32, 200, 32])
  assert.deepEqual(widths('e', 'f', 'g', 'h'), [90, 510, 300, 300])
})
test('a spanning label redistributes excess beyond a smaller cap and keeps an explicit intrinsic floor', async (t) => {
  const { widths } = await panel(
    t,
    `
 <p id="line">Coast Coast Coast Coast Coast</p><p id="word">Coast</p>
 <section><div id="a"/><div id="b"/><p id="whole">Coast Coast Coast Coast Coast</p></section>
 <div id="lower"><p id="min">Coast</p><p id="free"/></div>`,
    `
 main>p{width:max-content}
 section{display:grid;grid-template-columns:fit-content(300px) fit-content(70px);gap:10px}
 #whole{grid-column:1 / -1}
 #lower{display:grid;grid-template-columns:minmax(min-content,4px) 1fr}
 `
  )
  const [line, word] = widths('line', 'word')
  assert.deepEqual(widths('a', 'b', 'whole', 'min', 'free'), [line - 80, 70, line, word, 600 - word])
})
