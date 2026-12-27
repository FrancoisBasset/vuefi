import fs from 'node:fs/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import { preview, scratch } from './support.js'
import { compile } from '../src/compiler/index.js'
import { patternTables } from '../src/compiler/pattern.js'

function match({ states, transitions }, text) {
  let index = 0
  for (const c of text) {
    const [start, end] = states[index]
    const value = c.codePointAt(0)
    const arc = transitions.slice(start, end).find(([lo, hi]) => lo <= value && value <= hi)
    if (!arc) return false
    index = arc[2]
  }
  return !!states[index][2]
}

test('compiled pattern tables agree with full matches for classes, bounds, groups and Unicode', () => {
  const texts = [
    '',
    'ABC-32',
    'Ab12',
    'a2c',
    'abcbcbc',
    'Été-2',
    'π',
    'XX77',
    '00 55',
    'A9-5',
    '77.52',
    '東京都',
    '🔧',
    '🌍🚀',
    '📡🚀',
    'λ🌍',
    '⚙️',
    '12-34',
    'A+B',
    '[]',
    '\\',
    'a\tβ',
    'a\nb',
    'x'.repeat(255)
  ]
  const alphabet = ['a', 'b', 'c', '1', '-', ' ']
  function generate(s) {
    texts.push(s)
    if (s.length < 4) for (const c of alphabet) generate(s + c)
  }
  generate('')
  for (const source of [
    '',
    '^a$',
    'a|b*',
    'a+|b',
    '(a?)*',
    '(?:a|ab)+b?',
    '(ab?c){1,2}',
    '(a|b){0,}c',
    'a?|c+',
    'a{0}b*',
    'x{255}',
    'a[^b]c',
    '[^a-c1]+',
    '\\w+\\s?\\d*',
    '\\S\\s\\W',
    '\\D{2,}',
    '[A-Z]{2,3}-?\\d{2}',
    '\\d+(?:\\.\\d+)?',
    'a.b',
    'A\\+B',
    '\\[\\]',
    '\\\\',
    'É[a-zé]+-\\d',
    '[πβ]|東京都',
    '.',
    '[🔧📡]',
    '[🌍-🌏]🚀',
    '\\u{1F4E1}.',
    '\\u03BB[^🚀]',
    '[a\\dc-]+',
    '(ab|b?)*(a|c)?'
  ]) {
    const re = new RegExp('^(?:' + source + ')$', 'u')
    const table = patternTables(source)
    for (const s of texts) assert.equal(match(table, s), re.test(s), source + ' vs ' + JSON.stringify(s))
  }
})

test('pattern complexity is bounded before generating firmware', () => {
  for (const s of [
    '(?!x)a',
    '(?=a)b',
    '(a)\\1',
    '[z-a]',
    '\\u{110000}',
    '\\uDFFF',
    '\\u{}',
    '\ud800',
    'a{2,1}',
    'a{300}',
    '[',
    'x++',
    'a**',
    '[a&&b]',
    '[[0-9]]',
    '(a',
    'x$y',
    'a{1,999}',
    '(a{255}){255}',
    '(a|b)*a(a|b){12}',
    '[]',
    '\\',
    'a'.repeat(513)
  ])
    assert.throws(() => patternTables(s), /pattern/i, s)
})

test('forms own their named radio buttons, constraints and keyboard navigation', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `<script setup>
    const sent=ref(0)
    const changed=ref(0)
  </script>
  <template><main>
    <form><input type="radio" name="route" id="a" checked /></form>
    <form @submit.prevent="sent++">
      <input type="radio" name="route" id="b" />
      <input type="radio" name="route" id="c" disabled />
      <input type="radio" name="route" id="d" required @change="changed++" />
      <button>Send</button>
    </form>
    <output>{{sent}} / {{changed}}</output>
  </main></template>`
    ),
    400,
    300
  )
  ui.click('Send')
  assert.ok(ui.find('0 / 0'))
  assert.ok(ui.id('b').focused && ui.id('b').invalid)
  ui.app.key(65539)
  assert.ok(ui.id('a').checked && ui.id('d').checked && ui.id('d').focused)
  assert.ok(!ui.id('b').invalid)
  ui.app.key(65537)
  assert.ok(ui.id('a').checked && ui.id('b').checked && !ui.id('d').checked)
  ui.app.key(65538)
  assert.ok(ui.id('d').focused && ui.id('d').checked)
  ui.tap('b')
  ui.click('Send')
  assert.ok(ui.find('1 / 2'))
  assert.ok(ui.id('a').checked && ui.id('b').checked && !ui.id('d').checked)
})

test('validity is reactive before and after the field, and submits report an actionable error', async (t) => {
  const dir = await scratch(t, await fs.readFile(new URL('./fixtures/parcel.vue', import.meta.url), 'utf8'))
  const ui = await preview(dir, 600, 480)
  assert.ok(ui.find('Missing') && ui.find('Waiting'))
  ui.app.key(13)
  assert.ok(ui.id('code').invalid && ui.id('code').focused)
  assert.ok(ui.find('Fill in this field. / 1 / 0'))
  assert.ok(ui.rgb.includes(0x9a2c2a))
  ui.app.key(65540)
  assert.equal(ui.app.exited(), 0)
  assert.ok(!ui.rgb.includes(0x9a2c2a))
  ui.type('ab')
  ui.app.key(13)
  assert.ok(ui.find('Format') && ui.find('Match the requested format. / 2 / 0'))
  ui.type('17')
  assert.ok(ui.find('Ready to ship') && ui.find('OK'))
  ui.click('Reserve')
  assert.ok(ui.id('code').focused && ui.find('Reserved') && ui.find('Reserved code. / 3 / 0'))
  ui.app.key(8)
  ui.type('9')
  ui.app.key(13)
  assert.ok(ui.find('Sent / 3 / 1'))
  ui.click('Reset')
  assert.ok(ui.find('Missing') && ui.find('Waiting'))
  ui.click('Draft')
  assert.ok(ui.find('Sent / 3 / 2'))
})

test('validity flags compose, ignore barred fields and validate email lists entry by entry', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `<script setup>
    const mail=ref(null)
    const web=ref(null)
    const number=ref(null)
    const locked=ref(null)
    const size=ref(null)
    const clock=ref(null)
    const later=ref(null)
    const code=ref('')
    const saved=ref(0)
    const errors=ref(0)
    const reason=ref('')
    function read(event) {
      errors.value++
      if(event.currentTarget.validity.typeMismatch) reason.value=event.target.validationMessage
    }
  </script>
  <template><main>
    <p>{{ mail.validity.valid }} / {{ web.validity.typeMismatch }} / {{ locked.willValidate }}</p>
    <form @submit.prevent="saved++">
      <input id="mail" ref="mail" type="email" multiple pattern=".+@a\\.io" @invalid.prevent="read"
        value="x@a.io, y@a.io"/>
      <input ref="web" type="url" value="2bad:foo" @invalid.prevent="read"/>
      <input ref="number" type="number" min="2" max="4" step="2" value="7" @invalid.prevent="read"/>
      <input ref="locked" disabled required @invalid="read"/>
      <input ref="size" minlength="5" value="ab" @invalid.prevent="read"/>
      <input type="date" ref="clock" min="2024-01-02" value="2024-01-01" @invalid.prevent="read"/>
      <input ref="later" v-model.lazy="code" pattern="[a-z]{2}" />
      <button>Send</button>
    </form>
    <p>{{number.validity.rangeOverflow}} / {{number.validity.stepMismatch}} / {{clock.validity.rangeUnderflow}} / {{size.validity.tooShort}}</p>
    <p>Local {{ later.validity.patternMismatch }} ({{ code }})</p>
    <p>{{ saved }} / {{ errors }} / {{ reason }}</p>
    <p>Mail {{ mail.validity.typeMismatch }} / {{ mail.validity.patternMismatch }}</p>
  </main></template>`
    ),
    560,
    620
  )
  assert.ok(ui.find('true / true / false'))
  assert.ok(ui.find('true / true / true / true'))
  ui.click('Send')
  assert.ok(ui.find('0 / 4 / Enter a URL with a scheme.'))
  assert.ok(!ui.rgb.includes(0x9a2c2a))
  ui.tap('mail', 0.98)
  ui.app.key(65544)
  ui.type(',a@b.io')
  assert.ok(ui.find('Mail false / true'))
  ui.type(',a@a..io')
  assert.ok(ui.find('Mail true / true'))
  ui.app.key(9)
  for (let i = 0; i < 4; i++) ui.app.key(9)
  ui.type('ab7')
  assert.ok(ui.find('Local true ()'))
  ui.app.key(9)
  assert.ok(ui.find('Local true (ab7)'))
})

test('queued validity checks do not submit and tolerate reactive removal of a later invalid field', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `<script setup>
    const form=ref(null)
    const first=ref(null)
    const enabled=ref(true)
    const errors=ref(0)
    function remove(){
      errors.value++
      enabled.value=false
    }
  </script>
  <template><form ref="form" @submit.prevent="errors+=100">
    <input required ref="first" id="first" @invalid="remove"/>
    <input v-if="enabled" required @invalid="errors+=20"/>
    <button type="button" @click="form.checkValidity()">Check</button>
    <button type="button" @click="first.reportValidity()">Show</button>
    <p>{{errors}} / {{first.validationMessage}}</p>
  </form></template>`
    ),
    500,
    300
  )
  ui.click('Check')
  assert.ok(ui.find('1 / Fill in this field.') && !ui.id('first').focused)
  ui.click('Show')
  assert.ok(ui.find('2 / Fill in this field.') && ui.id('first').focused)
  ui.type('X')
  ui.click('Show')
  assert.ok(ui.find('2 /'))
})

test('invalid patterns and constraint APIs fail at the template or script source', async (t) => {
  for (const [body, expected] of [
    ['<input pattern="(?=ABC).*"/>', /Assertions/],
    ['<input :pattern="rule"/>', /literal pattern/],
    ['<input type="date" pattern=".*"/>', /Use pattern/],
    ['<input pattern="[0-9"/>', /Pattern at position/],
    ['<div ref="field">{{ field.validationMessage }}</div>', /input, textarea/],
    ['<input ref="field"/><p>{{field.validity.missing}}</p>', /validity flag/],
    ['<input ref="field"/><button @click="field.reportValidity(3)">Check</button>', /without arguments/]
  ]) {
    const dir = await scratch(
      t,
      `<script setup>const field=ref(null)</script>
      <template><main>${body.includes('ref="field"') ? '' : '<input ref="field"/>'}${body}</main></template>`
    )
    assert.throws(() => compile(dir, { check: true }), expected)
  }
})

test('form pseudo-classes follow eligible controls and a corrected field releases Escape', async (t) => {
  const ui = await preview(
    await scratch(
      t,
      `<template>
    <form><input id="code" required pattern="[12]{2}"/><input disabled required/><button>Check</button></form>
  </template><style>
    form:invalid {background:#fdefef}
    form:valid {background:#b3f1cd}
    input:valid {background:#f0fff2}
    input:invalid {background:#fffaf0}
    button:valid {background:#143465}
  </style>`
    ),
    400,
    270
  )
  assert.ok(ui.rgb.includes(0xfdefef) && ui.rgb.includes(0xfffaf0))
  assert.ok(!ui.rgb.includes(0xf0fff2) && !ui.rgb.includes(0x143465))
  ui.click('Check')
  ui.type('12')
  assert.ok(ui.rgb.includes(0xb3f1cd) && ui.rgb.includes(0xf0fff2))
  assert.ok(!ui.rgb.includes(0xfffaf0))
  ui.app.key(65540)
  assert.ok(ui.app.exited())
})
