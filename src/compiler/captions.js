// WebVTT is parsed on the host. Players only need a sorted array per
// language, with immutable text that remains valid through event dispatch.
import fs from 'node:fs'
import { defaultFont } from './styles.js'

const attr = (el, name) => el.props.find((p) => p.type === 6 && p.name === name)
const entities = { amp: '&', lt: '<', gt: '>', nbsp: '\u00a0' }

export function parseWebVTT(input, fail) {
  const blocks = input
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trimEnd()
    .split(/\n(?:[ \t]*\n)+/)
  const header = blocks.shift()
  if (!/^WEBVTT(?:[ \t][^\n]*)?$/.test(header) || header.includes('-->'))
    fail('Use a WEBVTT header followed by a blank line and timed captions.')
  const cues = []
  function clock(text) {
    const m = /^(?:(\d{2}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/.exec(text)
    if (!m) fail('Use hh:mm:ss.mmm timestamps without positioning options.')
    return ((Number(m[1] || 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Number(m[4])
  }
  for (const block of blocks) {
    if (/^NOTE(?:[ \t\n]|$)/.test(block)) continue
    const lines = block.split('\n')
    if (!lines[0].includes('-->')) lines.shift()
    const time = lines
      .shift()
      ?.trim()
      .split(/\s+-->\s+/)
    if (time?.length !== 2) fail('Expected a WebVTT timestamp range for cue ' + (cues.length + 1) + '.')
    const start = clock(time[0]),
      end = clock(time[1])
    const raw = lines.map((line) => line.trim()).join('\n')
    if (start < (cues.at(-1)?.end || 0) || start >= end || !raw || lines.length > 3 || /[<>]/.test(raw))
      fail('Use ordered, non-overlapping WebVTT cues with one to three plain text lines.')
    const text = raw.replace(/&(amp|lt|gt|nbsp);/g, (_, name) => entities[name])
    if (text.length > 160) fail('Use up to 160 characters per WebVTT cue.')
    cues.push({ start, end, text })
  }
  if (!cues.length || cues.length > 512) fail('Use 1..512 WebVTT cues per track.')
  return cues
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
    const cues = parseWebVTT(fs.readFileSync(file, 'utf8'), (message) =>
      source.fail(src, src.value.content + ' · ' + message)
    )
    build.dependencies.add(file)
    const id = build.id('cues')
    const items = cues.map(({ start, end, text }) => {
      for (const char of text) if (char !== '\n') build.fonts.get(defaultFont).add(char)
      return `{${start},${end},${source.literal(text, src)}}`
    })
    build.assets.push(`static const Cue ${id}[] = {${items.join(',')}};`)
    return `{${source.literal(lang, el)},${source.literal(label, el)},${id},${cues.length}}`
  })
  const id = build.id('tracks')
  build.features.add('CAPTIONS')
  build.assets.push(
    `static const CaptionList ${id}={${entries.length},${Math.max(0, initial)},{${entries.join(',')}}};`
  )
  return '&' + id
}
