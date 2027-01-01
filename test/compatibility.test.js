import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { supportedEvents } from '../src/compiler/attributes.js'
import { declaration } from '../src/compiler/declarations.js'
import { inputTypes } from '../src/compiler/fields.js'
import { decoders } from '../src/compiler/images.js'
import { mediaEvents } from '../src/compiler/media.js'
import { tags } from '../src/compiler/template.js'
import { formats } from '../src/media/convert.js'

test('the local runner imports every CI test file exactly once', () => {
  const files = readdirSync(new URL('.', import.meta.url)).filter((name) => name.endsWith('.test.js'))
  const source = readFileSync(new URL('./index.js', import.meta.url), 'utf8')
  const modules = [...source.matchAll(/import ['"]\.\/([^'"]+\.test\.js)['"]/g)].map((m) => m[1])
  assert.deepEqual(modules.sort(), files.sort())
})

const matrix = readFileSync(new URL('../docs/compatibility.md', import.meta.url), 'utf8')

// The first column holds the names, regardless of what the explanatory
// column mentions. An unsupported feature cannot satisfy a coverage check.
function entries(section) {
  const block = matrix.split('\n## ' + section + '\n')[1]?.split('\n## ')[0]
  assert.ok(block, section)
  const supported = new Set(),
    missing = new Set()
  for (const row of block.split('\n').filter((s) => s.startsWith('| `'))) {
    const [, names, status] = row.split('|').map((s) => s.trim())
    assert.ok(['✅', '⚠️', '🟡', '🧪', '🔴'].includes(status), row)
    for (const [, name] of names.matchAll(/`([^`]+)`/g)) {
      assert.ok(!supported.has(name) && !missing.has(name), 'Duplicate ' + section + ' entry ' + name)
      ;(status === '🔴' ? missing : supported).add(name)
    }
  }
  return { supported, missing }
}

test('the compatibility guide covers every native and compile-time tag, input, event and format', () => {
  const expect = (section, names) => assert.deepEqual(entries(section).supported, new Set(names), section)
  expect('HTML', [
    ...tags.keys(),
    ...'base head link meta script style title map source track slot template math param datalist option optgroup selectedcontent'.split(
      ' '
    )
  ])
  expect('Champs', inputTypes)
  expect('Événements', [...supportedEvents, ...mediaEvents, 'load', 'draw'])
  expect('Formats', [
    ...formats.keys(),
    ...decoders.keys(),
    '.png',
    '.svg',
    '.vfm',
    '.vtt',
    '.ttf',
    '.otf',
    '.woff'
  ])
  expect(
    'SVG',
    'svg g defs symbol use rect circle ellipse line polyline polygon path text title desc image linearGradient radialGradient stop clipPath mask'.split(
      ' '
    )
  )
  expect(
    'MathML',
    'math mrow mstyle mi mn mo mtext ms mfrac msqrt mroot msub msup msubsup munder mover munderover mtable mtr mtd semantics annotation'.split(
      ' '
    )
  )
  const vue = entries('Vue').supported
  for (const name of 'if else-if else show text pre for bind on model slot'.split(' '))
    assert.ok(vue.has('v-' + name), name)
})

test('each supported CSS property has a working example value and a compatibility entry', () => {
  const { supported, missing } = entries('CSS')
  const tested = new Set()
  function check(value, names) {
    for (const name of names.split(' ')) {
      assert.ok(supported.has(name), 'Missing CSS property ' + name)
      assert.ok(declaration(name, value, (message) => assert.fail(name + ' ' + message)))
      tested.add(name)
    }
  }
  check(
    '16px',
    'width height min-width min-height max-width max-height gap column-gap row-gap font-size line-height flex-basis'
  )
  check('min(25%, 18px) auto 5.5% 0', 'inset')
  check('4px', 'border-spacing border-radius letter-spacing outline-width outline-offset')
  check('solid', 'outline-style')
  for (const side of ['', '-top', '-right', '-bottom', '-left']) {
    check('3px', 'margin' + side + ' padding' + side + ' border' + side + '-width')
    check('solid', 'border' + side + '-style')
    check('2px solid #222', 'border' + side)
    check('#333', 'border' + side + '-color')
    if (side) check('10px', side.slice(1))
  }
  for (const v of ['top', 'bottom'])
    for (const h of ['left', 'right']) check('4px', 'border-' + v + '-' + h + '-radius')
  check('"Note " attr(data-n)', 'content')
  check('block', 'display')
  check('border-box', 'box-sizing')
  check('16 / 9', 'aspect-ratio')
  check('right bottom', 'object-position background-position')
  check('row', 'flex-direction flex-flow grid-auto-flow')
  check('wrap', 'flex-wrap')
  check('rtl', 'direction')
  check(
    '2',
    'order flex flex-grow flex-shrink z-index grid-row-start grid-row-end grid-column-start grid-column-end'
  )
  check(
    'center',
    'align-content align-self align-items justify-content justify-self justify-items place-self place-items place-content transform-origin text-align'
  )
  check('1fr', 'grid-template-columns grid-template-rows grid-auto-columns grid-auto-rows')
  check('1fr / 1fr', 'grid-template')
  check('"pane"', 'grid-template-areas')
  check('pane', 'grid-area')
  check('1 / 3', 'grid-row grid-column')
  check('relative', 'position')
  check('auto', 'overflow overflow-x overflow-y pointer-events cursor user-select')
  check('visible', 'visibility')
  check('square', 'list-style list-style-type')
  check('collapse', 'border-collapse')
  check('bottom', 'caption-side')
  check('hide', 'empty-cells')
  check('fixed', 'table-layout')
  check('middle', 'vertical-align')
  check('#567', 'color background-color outline-color accent-color')
  check('linear-gradient(red,blue)', 'background background-image')
  check('contain', 'object-fit background-size')
  check('repeat-x', 'background-repeat')
  check('0.4', 'opacity')
  check('1px 2px #555', 'box-shadow text-shadow')
  check('2px solid #444', 'outline')
  check('Inter', 'font-family')
  check('bold', 'font-weight')
  check('italic', 'font-style')
  check('underline', 'text-decoration text-decoration-line')
  check('dashed', 'text-decoration-style')
  check('2px', 'text-decoration-thickness text-underline-offset')
  check('#567', 'text-decoration-color')
  check('uppercase', 'text-transform')
  check('nowrap', 'white-space')
  check('ellipsis', 'text-overflow')
  check('rotate(30deg)', 'transform')
  check('grayscale(50%)', 'filter backdrop-filter')
  check('opacity 240ms ease', 'transition')
  check('fade 500ms ease', 'animation')
  check('paused', 'animation-play-state')
  assert.deepEqual(tested, supported)
  for (const name of missing) assert.throws(() => declaration(name, 'none', assert.fail), /Unsupported CSS/)
})
