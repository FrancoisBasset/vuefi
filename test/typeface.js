import fs from 'node:fs/promises'
import path from 'node:path'
import opentype from 'opentype.js'

// A glyph with a known advance and a cubic outline. Generated locally so
// firmware tests never depend on installed desktop fonts.
export function makeTypeface(width = 800) {
  const symbol = new opentype.Path()
  symbol.moveTo(20, 0)
  symbol.lineTo(20, 560)
  symbol.curveTo(20, 810, 620, 810, 620, 560)
  symbol.lineTo(620, 0)
  symbol.close()
  const font = new opentype.Font({
    familyName: 'VueFI Test',
    styleName: 'Regular',
    unitsPerEm: 1000,
    ascender: 800,
    descender: -200,
    glyphs: [
      new opentype.Glyph({ name: '.notdef', advanceWidth: 600, path: new opentype.Path() }),
      new opentype.Glyph({ name: 'signal', unicode: 0xe014, advanceWidth: width, path: symbol }),
      new opentype.Glyph({ name: 'A', unicode: 65, advanceWidth: width, path: symbol })
    ]
  })
  return Buffer.from(font.toArrayBuffer())
}
export async function makeTypeProject(dir) {
  await fs.writeFile(path.join(dir, 'board.otf'), makeTypeface())
  await fs.writeFile(
    path.join(dir, 'App.vue'),
    `<script setup>
    const bold=ref(false)
    </script><template><main>
      <h1>Grüße · Łódź · Αθήνα · Київ · Hà Nội</h1>
      <div><p id="mark" :class="{heavy:bold}">A&#57364;</p><p>Signal</p></div>
      <button @click="bold=!bold">Change</button>
    </main></template><style>
      @font-face { font-family: "Board"; src: url('./board.otf') format('opentype'); }
      main{background:#102039;color:white;font-size:20px}
      div{display:flex;flex-direction:row;align-items:center}
      #mark{font-family:Board, sans-serif;color:#95f5bb;font-size:2em}
      #mark.heavy{font-weight:bold;font-size:3em;color:#ff9456}
    </style>`
  )
}
