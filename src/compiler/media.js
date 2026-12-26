import fs from 'node:fs'
import { canvasContext } from './canvas.js'
import { identify } from '../media/convert.js'
import { profile } from '../media/profile.js'
import { expect, expr, property, bool, num, str } from './expressions.js'
import { handler } from './script.js'
import { defaultFont } from './styles.js'

export const mediaEvents = new Set([
  'play',
  'pause',
  'ended',
  'timeupdate',
  'seeking',
  'seeked',
  'volumechange',
  'loadedmetadata',
  'error',
  'ratechange'
])
const flags = new Set(['autoplay', 'loop', 'muted', 'controls'])
export const isPlayer = (el) => ['video', 'audio'].includes(el.tag)
const attr = (el, name) => el.props.find((p) => p.type === 6 && p.name === name)
const options = new Set([
  'src',
  'poster',
  'quality',
  'fps',
  'storage',
  'ref',
  'width',
  'height',
  'volume',
  'playback-rate',
  'preload',
  'playsinline',
  'controlslist'
])
export function mediaProp(p) {
  if (p.type === 6) return flags.has(p.name) || options.has(p.name)
  if (!p.arg?.isStatic || p.modifiers.length) return false
  if (p.name === 'bind')
    return (
      flags.has(p.arg.content) ||
      ['volume', 'playback-rate', 'current-time', 'src', 'file'].includes(p.arg.content)
    )
  return p.name === 'on' && mediaEvents.has(p.arg.content)
}
function player(ctx) {
  const i = ctx.build.players++
  if (i >= 16) ctx.source.fail(ctx.source.template, 'Use up to 16 media elements in an application.')
  ctx.build.features.add('MEDIA')
  return { type: 'player', ref: true, code: `players[${i}]` }
}
export function templateRef(ctx, id) {
  const found = []
  function visit(el) {
    if (attr(el, 'ref')?.value?.content === id.name) found.push(el)
    for (const c of el.children) if (c.type === 1) visit(c)
  }
  visit(ctx.source.template)
  if (found.length !== 1) ctx.source.fail(id, `Use ref="${id.name}" on exactly one element.`)
  if (isPlayer(found[0])) return { ...player(ctx), tag: found[0].tag }
  if (found[0].tag === 'img' && /\.gif$/i.test(attr(found[0], 'src')?.value?.content))
    return { ...player(ctx), tag: 'video', animated: true }
  const code = ctx.build.id('element')
  ctx.build.globals.push(`static u64 ${code};`)
  const context = found[0].tag === 'canvas' ? canvasContext(ctx, found[0]) : undefined
  return { type: 'element', ref: true, code, tag: found[0].tag, context }
}
export function mediaValue(code, p) {
  if (p === 'currentTime') return num(`(${code}.ms/1000)`)
  if (p === 'duration') return num(`((${code}.duration+999)/1000)`)
  if (p === 'paused') return bool(`(!${code}.playing)`)
  if (p === 'peakLeft' || p === 'peakRight') return num(`player_peak(&${code},${Number(p === 'peakRight')})`)
  if (p === 'audioAvailable') return bool('sys.audio')
  if (p === 'error') return str(`media_error(&${code})`)
  if (['ended', 'muted', 'loop', 'playing', 'fullscreen'].includes(p)) return bool(`${code}.${p}`)
  if (['volume', 'durationMs', 'currentTimeMs', 'playbackRate'].includes(p))
    return num(`${code}.${{ durationMs: 'duration', currentTimeMs: 'ms', playbackRate: 'rate' }[p] || p}`)
}
const commands = new Map(
  Object.entries({
    play: ['PLAY'],
    pause: ['PAUSE'],
    stop: ['STOP'],
    toggle: ['TOGGLE'],
    load: ['LOAD'],
    seek: ['SEEK', 'number'],
    seekMs: ['SEEK_MS', 'number'],
    setVolume: ['VOLUME', 'number'],
    setMuted: ['MUTE', 'boolean'],
    setLoop: ['LOOP', 'boolean'],
    setPlaybackRate: ['RATE', 'number'],
    requestFullscreen: ['FULL'],
    exitFullscreen: ['INLINE']
  })
)
export function mediaAction(ctx, object, member, args, at) {
  const name = property(member)
  const [cmd, type] = commands.get(name) ?? []
  if (!cmd || args.length !== Number(!!type))
    ctx.source.fail(at, 'Unknown media operation or wrong argument count. See docs/media.md.')
  const arg = type ? expect(ctx, args[0], expr(ctx, args[0]), type) : '0'
  return `media_command(&${object.code},MEDIA_${cmd},${arg});`
}
export function mediaAssignment(ctx, object, n) {
  const method = {
    currentTime: 'seek',
    currentTimeMs: 'seekMs',
    muted: 'setMuted',
    volume: 'setVolume',
    loop: 'setLoop',
    playbackRate: 'setPlaybackRate'
  }[property(n.left)]
  if (!method || n.operator !== '=')
    ctx.source.fail(n, 'Assign currentTime, currentTimeMs, volume, muted, loop or playbackRate with =.')
  return mediaAction(ctx, object, { property: { type: 'Identifier', name: method } }, [n.right], n)
}

function clip(ctx, src, video, storage, options) {
  const { source, build } = ctx
  if (!src?.value) source.fail(src, 'Provide a local src="./media.mp4" or a <source> element.')
  if (!src.value.content.startsWith('.'))
    source.fail(src, 'Use a local relative media path inside the project.')
  const file = source.resolve(src.value.content, src, '')
  const key = storage + ':' + (video ? `video:${options.quality}:${options.fps}:` : 'audio:') + file
  if (build.clips.has(key)) return build.clips.get(key).id
  const fail = (message) => source.fail(src, message)
  try {
    const info = identify(file, video, options)
    const id = build.id('clip')
    if (!video && !info.audio) fail('This file has no audio stream.')
    if (info.audio) build.features.add('AUDIO')
    build.clips.set(key, { file, id, fail, storage, ...info })
    build.dependencies.add(file)
    return id
  } catch (e) {
    fail(e.message)
  }
}
function captions(ctx, el) {
  const { build, source } = ctx
  for (const p of el.props)
    if (p.type !== 6 || !['src', 'kind', 'srclang', 'label', 'default'].includes(p.name))
      source.fail(p, 'Use a local WebVTT track.')
  const src = attr(el, 'src')
  if (!src?.value || !['subtitles', 'captions'].includes(attr(el, 'kind')?.value?.content ?? 'subtitles'))
    source.fail(el, 'Use a subtitles or captions track with a local .vtt src.')
  const file = source.resolve(src.value.content, src, '.vtt')
  if (fs.statSync(file).size > 65536) source.fail(src, 'Keep WebVTT tracks under 64 KiB.')
  const [head, ...parts] = fs
    .readFileSync(file, 'utf8')
    .trim()
    .replaceAll('\r', '')
    .split(/\n{2,}/)
  if (head !== 'WEBVTT' || !parts.length || parts.length > 512)
    source.fail(src, 'Use WEBVTT followed by 1..512 subtitle cues.')
  const cues = []
  function clock(text) {
    const m = /^(?:(\d{2}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/.exec(text)
    if (!m) source.fail(src, 'Use hh:mm:ss.mmm timestamps in ' + src.value.content)
    return ((Number(m[1] || 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Number(m[4])
  }
  let end = 0
  for (const cue of parts) {
    const lines = cue.split('\n')
    if (!lines[0].includes('-->')) lines.shift()
    const time = lines.shift()?.split(/\s+-->\s+/)
    if (time?.length !== 2) source.fail(src, 'Expected a WebVTT timestamp range.')
    const start = clock(time[0]),
      stop = clock(time[1]),
      text = lines.join(' ')
    if (start < end || start >= stop || text.length > 160 || !text || /[<>]/.test(text))
      source.fail(src, 'Use ordered, non-overlapping WebVTT cues with 1..160 plain characters.')
    end = stop
    for (const char of text) build.fonts.get(defaultFont).add(char)
    cues.push(`{${start},${stop},${source.literal(text, src)}}`)
  }
  build.dependencies.add(file)
  const id = build.id('captions')
  build.assets.push(`static const Cue ${id}[] = {${cues.join(',')},{0,0,0}};`)
  return id
}

export function compileMedia(ctx, el, node, picture) {
  const { build, source } = ctx,
    video = el.tag === 'video'
  if (video) build.features.add('VIDEO')
  if (ctx.loop) source.fail(el, 'Place each media player outside v-for. Use a bound source to switch clips.')
  const ref = attr(el, 'ref')
  const binding = ref ? ctx.vars.get(ref.value?.content) : player(ctx)
  if (binding?.type !== 'player')
    source.fail(ref, 'Declare const player = ref(null) for the corresponding ref="player".')
  const v = binding.code
  const sources = [],
    tracks = []
  for (const c of el.children) {
    if (c.type === 3 || c.type === 2) continue
    if (c.tag === 'source') {
      const src = attr(c, 'src')
      if (!src || c.props.some((p) => p.type !== 6 || !['src', 'type'].includes(p.name)))
        source.fail(c, 'Use <source src="./file.mp4" type="video/mp4">.')
      sources.push(src)
    } else if (c.tag === 'track') tracks.push(c)
    else source.fail(c, 'Inside media use <source> and <track>.')
  }
  if (tracks.length > 1 || (!video && tracks.length)) source.fail(el, 'Use one subtitle track on a video.')
  const store = attr(el, 'storage')
  const storage = store ? store.value?.content : 'auto'
  if (!['auto', 'external', 'embedded'].includes(storage))
    source.fail(store, 'Use storage="auto", "embedded" or "external".')
  const staticSrc = attr(el, 'src'),
    dynamicSrc = el.props.find((p) => p.name === 'bind' && p.arg?.content === 'src'),
    file = el.props.find((p) => p.name === 'bind' && p.arg?.content === 'file')
  if (!!staticSrc + !!dynamicSrc + !!sources.length + !!file !== 1)
    source.fail(
      el,
      'Provide one src or nested <source> alternatives. Use :file for a VFM or a PCM WAV audio file.'
    )
  const quality = attr(el, 'quality'),
    rate = attr(el, 'fps')
  let options
  if (quality || rate) {
    if (!video || file)
      source.fail(quality || rate, 'Use quality and fps on a video with a local source, before conversion.')
    if ((quality && !quality.value) || (rate && !rate.value))
      source.fail(quality || rate, 'Set quality and fps to literal values.')
  }
  if (video) {
    try {
      options = profile({ quality: quality?.value.content, fps: rate?.value.content })
    } catch (e) {
      source.fail(rate || quality || el, e.message)
    }
  }
  let clipCode,
    fileCode = '0'
  if (file) {
    if (store) source.fail(store, ':file reads from the volume directly. Omit storage.')
    fileCode = expect(ctx, file, expr(ctx, source.expr(file.exp)), 'string')
    clipCode = '0'
    build.features.add('STREAM')
    if (video) build.features.add('FILE_VIDEO')
    build.features.add('VOLUMES')
    build.features.add('AUDIO')
  } else if (dynamicSrc) {
    const choose = (n) => {
      if (n.type === 'StringLiteral')
        return '&' + clip(ctx, { value: { content: n.value }, loc: dynamicSrc.loc }, video, storage, options)
      if (n.type !== 'ConditionalExpression')
        source.fail(dynamicSrc, "Use :src=\"active ? './a.mp4' : './b.mp4'\".")
      return `(${expect(ctx, n.test, expr(ctx, n.test), 'boolean')}?${choose(n.consequent)}:${choose(n.alternate)})`
    }
    clipCode = choose(source.expr(dynamicSrc.exp))
  } else {
    let id, reason
    for (const src of staticSrc ? [staticSrc] : sources) {
      try {
        id = clip(ctx, src, video, storage, options)
        break
      } catch (e) {
        reason = e
      }
    }
    if (!id) throw reason
    clipCode = '&' + id
  }
  const values = {
    autoplay: '0',
    controls: '0',
    loop: '0',
    muted: '0',
    volume: '100',
    'playback-rate': '100',
    'current-time': '0'
  }
  const listeners = []
  const bound = new Set(),
    events = []
  for (const p of el.props) {
    if (!mediaProp(p)) continue
    const name = p.type === 6 ? p.name : p.arg.content
    if (p.type === 7 && p.name === 'on') {
      listeners.push('(1u<<EV_' + name.toUpperCase() + ')')
      const fields = new Map(
        [
          'currentTime',
          'currentTimeMs',
          'duration',
          'durationMs',
          'muted',
          'paused',
          'volume',
          'error',
          'ended'
        ].map((k) => [k, mediaValue(v, k)])
      )
      const vars = new Map(ctx.vars).set('$event', { type: 'props', fields })
      events.push(
        `if(action==count-1&&event_kind==EV_${name.toUpperCase()}) { ${handler({ ...ctx, vars }, source.expr(p.exp))} return; }`
      )
      continue
    }
    if (p.type === 7) {
      if (name === 'src' || name === 'file') continue
      const value = expr(ctx, source.expr(p.exp))
      if (attr(el, name)) source.fail(p, 'Duplicate media attribute.')
      values[name] = expect(ctx, p, value, flags.has(name) ? 'boolean' : 'number')
      bound.add(name)
    } else if (flags.has(name)) {
      if (p.value && p.value.content !== '' && p.value.content !== name)
        source.fail(p, 'Use boolean attributes or a bound boolean.')
      values[name] = '1'
    } else if (['volume', 'playback-rate', 'width', 'height'].includes(name)) {
      const n = Number(p.value?.content)
      const [min, max] = name === 'volume' ? [0, 100] : name === 'playback-rate' ? [25, 400] : [1, 8192]
      if (!Number.isInteger(n) || n < min || n > max) source.fail(p, `Use ${name} between ${min} and ${max}.`)
      if (name === 'width' || name === 'height')
        build.view.push(`if(!${node}->s.${name}) ${node}->s.${name}=${n};`)
      else values[name] = String(n)
    } else if (name === 'preload' && p.value?.content !== 'auto')
      source.fail(p, 'Use preload="auto" for local media.')
    else if (name === 'controlslist') source.fail(p, 'Use custom controls with a template ref.')
  }
  const poster = attr(el, 'poster')
  if (poster && !video) source.fail(poster, 'A poster is only available on a video.')
  const image = poster ? '&' + picture(ctx, poster) : '0'
  const cues = tracks.length ? captions(ctx, tracks[0]) : '0'
  const flagsCode = ['loop', 'muted', 'volume', 'playback-rate', 'current-time'].reduce(
    (mask, k, i) => mask | (bound.has(k) ? 1 << i : 0),
    0
  )
  build.view.push(
    ...events,
    `if (action<0) { media_bind(${node}, &${v}, ${clipCode}, ${fileCode}, ${video ? 1 : 0}, ${image}, ${cues}, ${values.controls}, ${values.autoplay}, ${values.loop}, ${values.muted}, ${values.volume}, ${values['playback-rate']}, ${values['current-time']}, ${flagsCode});`,
    `${v}.pending &= (${listeners.join('|') || 0}); }`
  )
}
