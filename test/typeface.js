import fs from 'node:fs/promises'
import path from 'node:path'
import opentype from 'opentype.js'

// A glyph with a known advance and a cubic outline. Generated locally so
// firmware tests never depend on installed desktop fonts.
export function makeTypeface(width = 800, symbolCode = 0xe014) {
  const symbol = new opentype.Path()
  symbol.moveTo(20, 0)
  symbol.lineTo(20, 560)
  symbol.curveTo(20, 810, 620, 810, 620, 560)
  symbol.lineTo(620, 0)
  symbol.close()
  // Three distinct angular outlines make visual order testable by comparing
  // pixels. This synthetic face exists only in temporary test projects.
  const strokes = [
    [
      [70, 0],
      [70, 90],
      [460, 90],
      [460, 550],
      [70, 550],
      [70, 640],
      [550, 640],
      [550, 90],
      [640, 90],
      [640, 0]
    ],
    [
      [60, 640],
      [610, 640],
      [610, 550],
      [520, 550],
      [520, 0],
      [430, 0],
      [430, 550],
      [60, 550]
    ],
    [
      [110, 640],
      [380, 640],
      [380, 0],
      [290, 0],
      [290, 550],
      [110, 550]
    ]
  ]
  const rtl = strokes.map((points, i) => {
    const shape = new opentype.Path()
    for (const [j, [x, y]] of points.entries())
      if (j) shape.lineTo(x, y)
      else shape.moveTo(x, y)
    shape.close()
    return new opentype.Glyph({
      name: 'letter' + i,
      unicode: [0x05d1, 0x05d3, 0x05d5][i],
      advanceWidth: 680,
      path: shape
    })
  })
  const font = new opentype.Font({
    familyName: 'VueFI Test',
    styleName: 'Regular',
    unitsPerEm: 1000,
    ascender: 800,
    descender: -200,
    glyphs: [
      new opentype.Glyph({ name: '.notdef', advanceWidth: 600, path: new opentype.Path() }),
      ...rtl,
      new opentype.Glyph({ name: 'signal', unicode: symbolCode, advanceWidth: width, path: symbol }),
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
      <p>Gate <bdi id="sign">{{bold ? 'Bay 28' : 'בדו 12'}}</bdi></p>
      <p dir="auto" id="route">12 בדו</p>
      <p id="reordered" dir="ltr">ודב 12</p>
      <p id="override"><bdo dir="rtl">123</bdo></p>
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
