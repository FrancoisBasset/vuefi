// WebVTT is parsed on the host. Players only need a sorted array per
// language, with immutable text that remains valid through event dispatch.
import fs from 'node:fs'
import { defaultFont } from './styles.js'
import { parseWebVTT, intervals } from './vtt.js'
export { parseWebVTT }

const attr = (el, name) => el.props.find((p) => p.type === 6 && p.name === name)

function compileTrack(ctx, src, cues, fail) {
  const { build, source } = ctx
  const literal = (text) => source.literal(text, src)
  const rows = intervals(cues, fail)
  const id = build.id('cues')
  const panels = cues.map((cue, i) => {
    const { start, end, text, id: name = '', voice = '', styles, layout = {} } = cue
    const { snap = 0, line = 0, vertical = 0, position = 5000, anchor = 1, size = 10000, align = 1 } = layout
    let mask = '0'
    if (styles) {
      mask = `${id}_style_${i}`
      build.assets.push(`static const u8 ${mask}[]={${styles.join(',')}};`)
    }
    const boldFont = defaultFont.replace('/0', '/1')
    for (let k = 0; k < text.length; k++) {
      if (text[k] === '\n') continue
      const font = styles && styles[k] & 1 ? boldFont : defaultFont
      if (!build.fonts.has(font)) build.fonts.set(font, new Set())
      build.fonts.get(font).add(text[k])
    }
    return `{${start},${end},${literal(text)},${literal(name)},${literal(voice)},${mask},${snap},${line},${vertical},${position},${anchor},${size},${align}}`
  })
  const items = rows.map(({ start, end, text, active }) => {
    const refs = active.map((i) => `&${id}_panels[${i}]`)
    return `{${start},${end},${literal(text)},${active.length},{${refs.join(',')}}}`
  })
  build.assets.push(`static const CaptionPanel ${id}_panels[]={${panels.join(',')}};`)
  build.assets.push(`static const Cue ${id}[] = {${items.join(',')}};`)
  return `${id},${rows.length}`
}

export function captions(ctx, tracks) {
  if (!tracks.length) return '0'
  const { source, build } = ctx
  if (tracks.length > 8) source.fail(tracks[8], 'Use at most eight WebVTT tracks per video.')
  let initial = -1
  const entries = tracks.map((el, index) => {
    for (const p of el.props)
      if (
        p.type !== 6 ||
        !['src', 'kind', 'srclang', 'label', 'default'].includes(p.name) ||
        (p.name !== 'default' && !p.value?.content)
      )
        source.fail(p, 'Use a literal src, kind, srclang and label, and an optional default flag.')
    const src = attr(el, 'src')
    if (!src || !['subtitles', 'captions'].includes(attr(el, 'kind')?.value.content ?? 'subtitles'))
      source.fail(el, 'Use a subtitles or captions track with a local .vtt src.')
    const lang = attr(el, 'srclang')?.value.content || ''
    const label = attr(el, 'label')?.value.content || lang || 'Track ' + (index + 1)
    if (lang && (!/^[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8})*$/.test(lang) || lang.length > 35))
      source.fail(el, 'Use a language such as srclang="en" or srclang="fr-CA".')
    if (label.length > 64) source.fail(el, 'Use up to 64 characters in a track label.')
    const flag = attr(el, 'default')
    if (flag) {
      if (initial >= 0 || (flag.value?.content && flag.value.content !== 'default'))
        source.fail(flag, 'Mark only one caption track with default.')
      initial = index
    }
    const file = source.resolve(src.value.content, src, '.vtt')
    if (fs.statSync(file).size > 65536) source.fail(src, 'Keep WebVTT tracks under 64 KiB.')
    const fail = (message) => source.fail(src, src.value.content + ' · ' + message)
    const cues = parseWebVTT(fs.readFileSync(file, 'utf8'), fail)
    build.dependencies.add(file)
    const track = compileTrack(ctx, src, cues, fail)
    return `{${source.literal(lang, el)},${source.literal(label, el)},${track}}`
  })
  const id = build.id('tracks')
  build.features.add('CAPTIONS')
  build.assets.push(
    `static const CaptionList ${id}={${entries.length},${Math.max(0, initial)},{${entries.join(',')}}};`
  )
  return '&' + id
}
