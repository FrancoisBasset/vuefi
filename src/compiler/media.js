import { localGIF, onlineSource } from './remote.js'
import fs from 'node:fs'
import path from 'node:path'
import { fileFormats, directFormat, includeReader } from './formats.js'
import { captions } from './captions.js'
import { canvasContext } from './canvas.js'
import { isMovie, videoLimit, rangeThreshold } from '../media/parts.js'
import { identify } from '../media/convert.js'
import { profile } from '../media/profile.js'
import { expect, expr, property, bool, num, str } from './expressions.js'
import { handler } from './script.js'

export const mediaEvents = new Set([
  'play',
  'pause',
  'ended',
  'timeupdate',
  'seeking',
  'seeked',
  'volumechange',
  'loadedmetadata',
  'load',
  'buffering',
  'canplay',
  'progress',
  'error',
  'ratechange',
  'cuechange',
  'trackchange'
])
const flags = new Set(['autoplay', 'loop', 'muted', 'controls'])
export const isPlayer = (el) => ['video', 'audio'].includes(el.tag)
const attr = (el, name) => el.props.find((p) => p.type === 6 && p.name === name)
const options = new Set([
  'src',
  'direct',
  'poster',
  'quality',
  'compression',
  'fps',
  'storage',
  'formats',
  'ref',
  'width',
  'height',
  'volume',
  'balance',
  'playback-rate',
  'caption-track',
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
      ['balance', 'volume', 'playback-rate', 'current-time', 'caption-track', 'src', 'file'].includes(
        p.arg.content
      )
    )
  return p.name === 'on' && mediaEvents.has(p.arg.content)
}
function player(ctx) {
  const i = ctx.build.players++
  if (i >= 16) ctx.source.fail(ctx.source.template, 'Use up to 16 media elements in an application.')
  ctx.build.features.add('MEDIA')
  return { type: 'player', ref: true, code: `players[${i}]` }
}
export function templateRef(ctx, id, list = false) {
  const found = []
  function visit(el) {
    if (attr(el, 'ref')?.value?.content === id.name) found.push(el)
    for (const c of el.children) if (c.type === 1) visit(c)
  }
  visit(ctx.source.template)
  if (list && !found.length) return null
  if (found.length !== 1) ctx.source.fail(id, `Use ref="${id.name}" on exactly one element.`)
  // Expressions can precede or follow the media binding. Keep a shared
  // request and link every source variant to it as the template is lowered.
  const remotePlayer =
    isPlayer(found[0]) &&
    onlineSource(
      ctx,
      found[0].props.find((p) => p.name === 'src' || (p.name === 'bind' && p.arg?.content === 'src'))
    )
  const waveform =
    remotePlayer ||
    attr(found[0], 'direct') ||
    found[0].props.some((p) => p.name === 'bind' && p.arg?.content === 'file')
      ? null
      : { clips: new Set(), requested: false }
  if (list) {
    const target = found[0]
    const animated = target.tag === 'img' && localGIF(attr(target, 'src')?.value?.content)
    if (!isPlayer(target) && !animated)
      ctx.source.fail(
        id,
        'Use ref([]) for a repeated video or audio player. Use ref(null) for a single element.'
      )
    return {
      type: 'player-list',
      group: ++ctx.build.mediaGroups,
      ref: true,
      tag: animated ? 'video' : target.tag,
      waveform,
      animated,
      hasTracks: target.children.some((c) => c.tag === 'track')
    }
  }
  if (isPlayer(found[0]))
    return {
      ...player(ctx),
      tag: found[0].tag,
      waveform,
      hasTracks: found[0].children.some((c) => c.tag === 'track')
    }
  if (found[0].tag === 'img' && localGIF(attr(found[0], 'src')?.value?.content))
    return { ...player(ctx), tag: 'video', animated: true }
  const code = ctx.build.id('element')
  ctx.build.globals.push(`static u64 ${code};`)
  const context = found[0].tag === 'canvas' ? canvasContext(ctx, found[0]) : undefined
  const tag = found[0].tag
  const field =
    ['select', 'textarea'].includes(tag) ||
    (tag === 'input' &&
      !['submit', 'reset', 'button', 'image'].includes(attr(found[0], 'type')?.value?.content))
  const fileImage =
    tag === 'img' &&
    (found[0].props.some((p) => p.name === 'bind' && p.arg?.content === 'file') ||
      onlineSource(
        ctx,
        found[0].props.find((p) => p.name === 'src' || (p.name === 'bind' && p.arg?.content === 'src'))
      ))
  return { type: 'element', ref: true, code, tag, context, field, fileImage }
}
export function peakAt(ctx, call) {
  const player = expr(ctx, call.callee.object)
  const args = call.arguments
  if (player.type !== 'player' || player.animated || !player.waveform)
    ctx.source.fail(
      call,
      'Use peakAt() on an audio or video ref with a project src. Direct sources, network streams and files chosen at runtime have no peak index.'
    )
  const channel =
    args.length === 2
      ? 0
      : ['both', 'left', 'right'].indexOf(args[2]?.type === 'StringLiteral' ? args[2].value : '')
  if (args.length < 2 || args.length > 3 || channel < 0)
    ctx.source.fail(
      call,
      "Use peakAt(column, columns) or peakAt(column, columns, 'left' | 'right' | 'both')."
    )
  const [col, count] = args.slice(0, 2).map((a) => expect(ctx, a, expr(ctx, a), 'number'))
  if (args[1].type === 'NumericLiteral' && (args[1].value < 1 || args[1].value > 4096))
    ctx.source.fail(args[1], 'Use 1 to 4096 waveform columns.')
  player.waveform.requested = true
  for (const clip of player.waveform.clips) clip.peaks = true
  ctx.build.features.add('WAVEFORM')
  return num(`media_peak_at(&${player.code},${col},${count},${channel})`)
}
const captionFields = [
  'captionTrack',
  'captionCount',
  'captionLanguage',
  'captionLabel',
  'cueText',
  'cueCount',
  'cueId',
  'cueVoice',
  'cueStartMs',
  'cueEndMs'
]
export function mediaValue(code, p, video = false) {
  if (p === 'buffering') return bool(`${code}.buffering`)
  if (p === 'ready') return bool(`media_ready(&${code})`)
  const metric = ['bytesLoaded', 'totalBytes', 'bufferedBytes', 'progress', 'loadedMiB'].indexOf(p)
  if (metric >= 0) return num(`media_transfer(&${code},${metric})`)
  if (video) {
    if (p === 'captionTrack') return num(`(${code}.tracks ? ${code}.track : -1)`)
    if (p === 'captionCount') return num(`(${code}.tracks ? ${code}.tracks->count : 0)`)
    if (p === 'captionLanguage' || p === 'captionLabel')
      return str(
        `(${code}.tracks && ${code}.track>=0 ? ${code}.tracks->items[${code}.track].${p === 'captionLabel' ? 'label' : 'lang'} : L"")`
      )
    if (p === 'cueCount') return num(`(${code}.cue ? ${code}.cue->count : 0)`)
    if (p === 'cueId' || p === 'cueVoice')
      return str(`(${code}.cue ? ${code}.cue->panels[0]->${p === 'cueId' ? 'id' : 'voice'} : L"")`)
    if (p === 'cueStartMs' || p === 'cueEndMs')
      return num(`(${code}.cue ? ${code}.cue->panels[0]->${p === 'cueStartMs' ? 'start' : 'end'} : 0)`)
    if (p === 'cueText') return str(`(${code}.cue ? ${code}.cue->text : L"")`)
  }
  if (p === 'sizeMiB') return num(`(${code}.clip ? (int)(${code}.clip->bytes >> 20) : 0)`)
  if (p === 'currentTime') return num(`(${code}.ms/1000)`)
  if (p === 'duration') return num(`((${code}.duration+999)/1000)`)
  if (p === 'paused') return bool(`(!${code}.playing)`)
  if (p === 'peakLeft' || p === 'peakRight') return num(`player_peak(&${code},${Number(p === 'peakRight')})`)
  if (p === 'audioAvailable') return bool('sys.audio')
  if (p === 'error') return str(`media_error(&${code})`)
  if (['ended', 'muted', 'loop', 'playing', 'fullscreen'].includes(p)) return bool(`${code}.${p}`)
  if (['balance', 'volume', 'durationMs', 'currentTimeMs', 'playbackRate'].includes(p))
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
    setBalance: ['BALANCE', 'number'],
    setMuted: ['MUTE', 'boolean'],
    setLoop: ['LOOP', 'boolean'],
    setPlaybackRate: ['RATE', 'number'],
    setCaptionTrack: ['TRACK', 'number'],
    nextCaptionTrack: ['NEXT_TRACK'],
    requestFullscreen: ['FULL'],
    exitFullscreen: ['INLINE']
  })
)
export function mediaAction(ctx, object, member, args, at) {
  const name = property(member)
  const [cmd, type] = commands.get(name) ?? []
  if ((cmd === 'TRACK' || cmd === 'NEXT_TRACK') && !object.hasTracks)
    ctx.source.fail(at, 'Add a <track> inside the video to choose subtitles.')
  if (!cmd || args.length !== Number(!!type))
    ctx.source.fail(at, 'Unknown media operation or wrong argument count. See docs/media.md.')
  const arg = type ? expect(ctx, args[0], expr(ctx, args[0]), type) : '0'
  return `media_command(&${object.code},MEDIA_${cmd},${arg});`
}
export function mediaAssignment(ctx, object, n) {
  const method = {
    currentTime: 'seek',
    captionTrack: 'setCaptionTrack',
    currentTimeMs: 'seekMs',
    muted: 'setMuted',
    volume: 'setVolume',
    balance: 'setBalance',
    loop: 'setLoop',
    playbackRate: 'setPlaybackRate'
  }[property(n.left)]
  if (!method || n.operator !== '=')
    ctx.source.fail(
      n,
      'Assign currentTime, currentTimeMs, volume, balance, muted, loop, captionTrack or playbackRate with =.'
    )
  return mediaAction(ctx, object, { property: { type: 'Identifier', name: method } }, [n.right], n)
}

function clip(ctx, src, video, storage, options, waveform, direct) {
  const { source, build } = ctx
  if (!src?.value) source.fail(src, 'Provide a local src="./media.mp4" or a <source> element.')
  const file = source.resolve(src.value.content, src, '')
  if (direct) {
    const ext = directFormat(ctx, src, video, path.extname(file).slice(1).toLowerCase())

    const key = storage + ':direct:' + file
    if (!build.clips.has(key)) {
      const stat = fs.statSync(file)
      const movie = isMovie(ext) || ext === 'm4a'
      const ranged = movie && stat.size > rangeThreshold
      if (!stat.isFile() || !stat.size || stat.size > (movie ? videoLimit : 256 * 1024 * 1024))
        source.fail(
          src,
          movie ? 'Use a nonempty local movie up to 128 GiB.' : 'Use a nonempty local file up to 256 MiB.'
        )
      const id = build.id('direct')
      const fail = (message) => source.fail(src, message)
      build.clips.set(key, {
        file,
        id,
        fail,
        storage,
        direct: true,
        size: stat.size,
        ext,
        ranged,
        checks: new Map()
      })
      build.dependencies.add(file)
    }
    const item = build.clips.get(key)
    direct.add(item)
    item.checks.set(video, { fail: (message) => source.fail(src, message) })
    return item.id
  }
  const key =
    storage +
    ':' +
    (video ? `video:${options.quality}:${options.fps}:${options.compression}:` : 'audio:') +
    file
  function use(entry) {
    if (entry.movie) {
      includeReader(build.features, true, 'mp4')
      build.features.add('STREAM')
      build.movies += build.occurrences(ctx.loop)
    }
    if (waveform) {
      waveform.clips.add(entry)
      if (waveform.requested) entry.peaks = true
    }
    return entry.id
  }
  if (build.clips.has(key)) return use(build.clips.get(key))
  const fail = (message) => source.fail(src, message)
  try {
    const info = build.mediaCache
      ? build.mediaCache.probe(file, video, options, identify)
      : identify(file, video, options)
    const id = build.id('clip')
    if (!video && !info.audio) fail('This file has no audio stream.')
    if (info.audio) build.features.add('AUDIO')
    if (info.compression === 'jpeg') build.features.add('MJPEG')
    build.clips.set(key, { file, id, fail, storage, ...info })
    build.dependencies.add(file)
    return use(build.clips.get(key))
  } catch (e) {
    fail(e.message)
  }
}
export function compileMedia(ctx, el, node, picture) {
  const { build, source } = ctx,
    video = el.tag === 'video'
  if (video) build.features.add('VIDEO')
  const ref = attr(el, 'ref')
  const waveform = ref && ctx.vars.get(ref.value?.content)?.waveform
  let v,
    group = 0
  if (ctx.loop) {
    if (ref) {
      const binding = ctx.vars.get(ref.value?.content)
      if (binding?.type !== 'player-list')
        source.fail(
          ref,
          'A scalar ref cannot refer to a list. Declare const ' +
            (ref.value?.content || 'players') +
            ' = ref([]) for a player in v-for.'
        )
      group = binding.group
    }
    build.features.add('MEDIA')
    build.repeatedPlayers += build.occurrences(ctx.loop)
    v = '(*row_player)'
  } else {
    const binding = ref ? ctx.vars.get(ref.value?.content) : player(ctx)
    if (binding?.type !== 'player')
      source.fail(ref, 'Declare const player = ref(null) for the corresponding ref="player".')
    v = binding.code
  }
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
  if (!video && tracks.length) source.fail(el, 'Use subtitle tracks on a video.')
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
      'Provide one src or nested <source> alternatives. Use :file for VFM, MJPEG AVI, H.264 Baseline in MP4, M4V or MOV, PCM WAV, MP3, AAC-LC (ADTS, M4A, MP4, M4V, MOV) or Ogg Vorbis.'
    )
  const remote = onlineSource(ctx, staticSrc || dynamicSrc)
  const directAttr = attr(el, 'direct')
  if (remote && (store || directAttr))
    source.fail(
      store || directAttr,
      'Remote players always read their original source. Remove storage and direct.'
    )
  const direct = directAttr ? new Set() : null
  if (direct) {
    if (directAttr.value && !['', 'direct'].includes(directAttr.value.content))
      source.fail(directAttr, 'Use the boolean attribute direct to keep the original file.')
    if (file)
      source.fail(directAttr, ':file already opens the original. Use direct only on a project source.')
    build.features.add('DIRECT')
    build.features.add('STREAM')
    build.features.add('AUDIO')
  }
  const quality = attr(el, 'quality'),
    compression = attr(el, 'compression'),
    rate = attr(el, 'fps')
  let options
  if (quality || rate || compression) {
    if (direct)
      source.fail(
        quality || rate || compression,
        'Remove direct to change quality, fps or compression at build time.'
      )
    if (!video || file || remote)
      source.fail(
        quality || rate || compression,
        'Use quality, fps and compression on a video with a local source, before conversion.'
      )
    if ((quality && !quality.value) || (rate && !rate.value) || (compression && !compression.value))
      source.fail(quality || rate || compression, 'Set quality, fps and compression to literal values.')
  }
  if (video) {
    try {
      options = profile({
        quality: quality?.value.content,
        fps: rate?.value.content,
        compression: compression?.value.content
      })
    } catch (e) {
      source.fail(compression || rate || quality || el, e.message)
    }
  }
  const formats = attr(el, 'formats')
  if (formats && !file && !remote)
    source.fail(formats, 'Use formats only with :file. A project source already determines the decoder.')
  let clipCode,
    policy = '0',
    fileCode = '0'
  let preload = remote ? 1 : 0
  if (remote) {
    const url = staticSrc?.value?.content
    const ext = url && path.extname(new URL(url).pathname).slice(1).toLowerCase()
    if (
      ext === 'vfs' ||
      formats?.value?.content?.split(',').some((v) => v.trim().replace(/^\./, '').toLowerCase() === 'vfs')
    )
      source.fail(formats || staticSrc, 'Use a single movie URL. Split manifests are for local drives only.')
    const selected = formats || (ext ? { loc: staticSrc.loc, value: { content: ext } } : undefined)
    if (staticSrc && !selected)
      source.fail(
        staticSrc,
        'Specify formats for an endpoint without a file extension, for example formats="mp4".'
      )
    policy = fileFormats(ctx, selected, video, undefined, true)
    build.features.add('REMOTE')
    build.features.add('REMOTE_MEDIA')
    build.features.add('STREAM')
    build.features.add('VOLUMES')
    build.features.add('AUDIO')
    fileCode = staticSrc
      ? source.literal(url, staticSrc)
      : expect(ctx, dynamicSrc, expr(ctx, source.expr(dynamicSrc.exp)), 'string')
    clipCode = '0'
  } else if (file) {
    if (store) source.fail(store, ':file reads from the volume directly. Omit storage.')
    fileCode = expect(ctx, file, expr(ctx, source.expr(file.exp)), 'string')
    clipCode = '0'
    build.features.add('STREAM')
    policy = fileFormats(ctx, formats, video)
    build.features.add('VOLUMES')
    build.features.add('AUDIO')
  } else if (dynamicSrc) {
    const choose = (n) => {
      if (n.type === 'StringLiteral')
        return (
          '&' +
          clip(
            ctx,
            { value: { content: n.value }, loc: dynamicSrc.loc },
            video,
            storage,
            options,
            waveform,
            direct
          )
        )
      if (n.type !== 'ConditionalExpression')
        source.fail(dynamicSrc, "Use :src=\"active ? './a.mp4' : './b.mp4'\".")
      return `(${expect(ctx, n.test, expr(ctx, n.test), 'boolean')}?${choose(n.consequent)}:${choose(n.alternate)})`
    }
    clipCode = choose(source.expr(dynamicSrc.exp))
  } else {
    let id, reason
    for (const src of staticSrc ? [staticSrc] : sources) {
      try {
        id = clip(ctx, src, video, storage, options, waveform, direct)
        break
      } catch (e) {
        reason = e
      }
    }
    if (!id) throw reason
    clipCode = '&' + id
  }
  if (direct) {
    policy = fileFormats(ctx, null, video, new Set([...direct].map((item) => item.ext)))
    for (const item of direct) item.checks.get(video).policy = policy
  }
  const values = {
    autoplay: '0',
    controls: '0',
    loop: '0',
    muted: '0',
    volume: '100',
    balance: '0',
    'playback-rate': '100',
    'current-time': '0',
    'caption-track': '-1'
  }
  const listeners = []
  const bound = new Set(),
    events = []
  for (const p of el.props) {
    if (!mediaProp(p)) continue
    const name = p.type === 6 ? p.name : p.arg.content
    if (['caption-track', 'cuechange', 'trackchange'].includes(name) && !tracks.length)
      source.fail(p, 'Add a <track> inside the video to choose subtitles.')
    if (p.type === 7 && p.name === 'on') {
      const event = name === 'load' ? 'MEDIA_LOAD' : name.toUpperCase()
      listeners.push('media_bit(EV_' + event + ')')
      const fields = new Map(
        [
          'currentTime',
          'currentTimeMs',
          'duration',
          'durationMs',
          'muted',
          'paused',
          'volume',
          'balance',
          'playbackRate',
          'playing',
          'error',
          'ended',
          'buffering',
          'ready',
          'bytesLoaded',
          'bufferedBytes',
          'totalBytes',
          'loadedMiB',
          'progress',
          ...(video ? captionFields : [])
        ].map((k) => [k, mediaValue(v, k, video)])
      )
      const vars = new Map(ctx.vars).set('$event', { type: 'props', fields })
      const locate = ctx.loop
        ? `Player *row_player=row_media_lookup(${node}->key);if(!row_player)return;`
        : ''
      events.push(
        `if(action==count-1&&event_kind==EV_${event}) { ${locate}${handler({ ...ctx, vars }, source.expr(p.exp))} return; }`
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
    } else if (name === 'caption-track') {
      const value = p.value?.content
      if (!/^(?:-1|\d+)$/.test(value) || Number(value) >= tracks.length)
        source.fail(p, 'Use -1 for no captions or a zero-based track number.')
      values[name] = String(Number(value))
      bound.add(name)
    } else if (['balance', 'volume', 'playback-rate', 'width', 'height'].includes(name)) {
      const n = Number(p.value?.content)
      const [min, max] =
        name === 'balance'
          ? [-100, 100]
          : name === 'volume'
            ? [0, 100]
            : name === 'playback-rate'
              ? [25, 400]
              : [1, 8192]
      if (!p.value?.content.trim() || !Number.isInteger(n) || n < min || n > max)
        source.fail(p, `Use ${name} between ${min} and ${max}.`)
      if (name === 'width' || name === 'height')
        build.view.push(`if(!${node}->s.${name}) ${node}->s.${name}=${n};`)
      else values[name] = String(n)
    } else if (name === 'preload' && remote) {
      preload = 1 + ['auto', 'metadata', 'none'].indexOf(p.value?.content)
      if (!preload) source.fail(p, 'Use preload="auto", "metadata" or "none" for a remote player.')
    } else if (name === 'preload' && p.value?.content !== 'auto')
      source.fail(p, 'Use preload="auto" for local media.')
    else if (name === 'controlslist') source.fail(p, 'Use custom controls with a template ref.')
  }
  const poster = attr(el, 'poster')
  if (poster && !video) source.fail(poster, 'A poster is only available on a video.')
  const image = poster ? '&' + picture(ctx, poster) : '0'
  const cues = captions(ctx, tracks)
  const flagsCode = [
    'loop',
    'muted',
    'volume',
    'playback-rate',
    'current-time',
    'caption-track',
    'balance'
  ].reduce((mask, k, i) => mask | (bound.has(k) ? 1 << i : 0), 0)
  const args = [
    node,
    clipCode,
    fileCode,
    video ? 1 : 0,
    image,
    cues,
    values.controls,
    values.autoplay,
    values.loop,
    values.muted,
    values.volume,
    values['playback-rate'],
    values['current-time'],
    values['caption-track'],
    values.balance,
    flagsCode,
    listeners.join('|') || 0,
    policy,
    preload
  ].join(',')
  const bind = ctx.loop
    ? `queue_row_media(${group},(MediaBinding){${args}});`
    : `media_bind(&${v},(MediaBinding){${args}});`
  build.view.push(...events, `if(action<0){${bind}}`)
}
