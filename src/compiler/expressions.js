import { scheduleFrame } from './lifecycle.js'
import { importedValue } from './modules/bridge.js'
import { webMember, webCall } from './web.js'
import { routeMember, queryAll } from './router/bindings.js'
import { networkObject, networkField } from './network.js'
import { validationTarget, validityMember } from './validity.js'
import { dataId } from './dataset.js'
import { pureCall } from './script.js'
import { builtin, templateString, stringify } from './strings.js'
import { arrayItem } from './state.js'
import { vectorReturn } from './canvas.js'
import { mediaValue, peakAt } from './media.js'
// Typed expression lowering. All identifiers in emitted C come from the compiler.
// A value carries a native representation, never a JS value evaluated at build time.
export const num = (code) => ({ type: 'number', code })
export const bool = (code) => ({ type: 'boolean', code })
export const str = (code) => ({ type: 'string', code })
export const cType = (type) => (type === 'string' ? 'Text' : 'int')
export const scalar = (v) => ['number', 'boolean', 'string'].includes(v.type)
export const property = (n) => (!n.computed && n.property?.type === 'Identifier' ? n.property.name : null)
export const named = (n, name) => n?.type === 'Identifier' && n.name === name

export function expect(ctx, node, value, type) {
  if (value.json && type === 'number') return `async_number(t,${value.json})`
  if (value.json && type === 'boolean') return `async_bool(t,${value.json})`
  if (value.type !== type) ctx.source.fail(node, `Expected ${type}, got ${value.type}.`)
  return value.code
}
export function truth(ctx, node, value = expr(ctx, node)) {
  if (value.json) return `json_truth(&t->json,${value.json})`
  if (!scalar(value)) ctx.source.fail(node, 'Expected a number, boolean or string condition.')
  return value.type === 'string' ? `(*${value.code} != 0)` : value.code
}

function firmware(ctx, n, field) {
  const { features } = ctx.build
  switch (field) {
    case 'network':
      return networkObject(ctx)
    case 'selection':
    case 'selectionTruncated':
      features.add('SELECTION')
      return field === 'selection' ? str('selection_text') : bool('selection_truncated')
    case 'clipboard':
      features.add('SELECTION')
      return str('clipboard')
    case 'document':
      return ctx.source.document
    case 'elapsedMs':
      features.add('ELAPSED')
      features.add('ANIMATION')
      return num('elapsed_time')
    case 'clock':
    case 'date':
      features.add('TIME')
      return str('sys.' + field)
    case 'vendor':
    case 'version':
    case 'status':
      return str('sys.' + field)
    case 'width':
    case 'height':
      return num('sys.' + field)
    case 'memory':
      features.add('MEMORY')
      return num('sys.memory')
    case 'pointerSensitivity':
      return num('pointer_sensitivity')
    case 'pointerAcceleration':
      return num('pointer_acceleration')
    case 'pointer':
      return bool('sys.pointer')
    case 'audio':
    case 'audioAvailable':
      features.add('AUDIO')
      return field === 'audio' ? { ...bool('sys.audio'), audioBus: true, firmware: true } : bool('sys.audio')
    case 'audioDevice':
      features.add('AUDIO')
      return str('sys.audio_device')
    case 'drivers':
      features.add('DEVICES')
      return { type: 'drivers', firmware: true }
    case 'devices':
      features.add('DEVICES')
      features.add('AUDIO')
      return {
        type: 'array',
        item: 'hardware',
        code: 'pci_inventory',
        length: 'num_pci_devices',
        firmware: true
      }
    case 'devicesTruncated':
      features.add('DEVICES')
      return bool('device_limit')
    case 'volume':
      features.add('VOLUMES')
      features.add('FILES')
      return num('sys.volume')
    case 'volumes':
      features.add('VOLUMES')
      features.add('FILES')
      return { type: 'array', item: 'volume', code: 'sys.volumes', length: 'sys.volume_count' }
    case 'filePage':
      features.add('FILES')
      return num('sys.file_page')
    case 'moreFiles':
      features.add('FILES')
      return bool('sys.more_files')
    case 'path':
      features.add('FILES')
      return str('directory_path()')
    case 'files':
      features.add('FILES')
      return { type: 'array', item: 'file', code: 'sys.files', length: 'sys.file_count' }
    default:
      ctx.source.fail(n, `Unknown firmware property. See docs/uefi.md for the uefi API.`)
  }
}
function member(ctx, n) {
  const p = property(n)
  if (named(n.object, 'uefi')) return firmware(ctx, n, p)
  const object = expr(ctx, n.object)
  if (object.type === 'router' || object.type.startsWith('route')) return routeMember(ctx, n, object, p)
  const web = webMember(ctx, n, object, p)
  if (web) return web
  if (object.type === 'download') {
    if (['name', 'type', 'status', 'error', 'url'].includes(p)) return str('download.' + p)
    if (['ready', 'active'].includes(p)) return bool('download.' + p)
    if (p === 'totalKiB' || p === 'receivedKiB')
      return num('((int)((download.' + (p === 'totalKiB' ? 'total' : 'written') + '+1023)/1024))')
    if (p === 'progress') return num('(download.total?(int)(download.written*100/download.total):0)')
    ctx.source.fail(
      n,
      'Read download.name, type, url, status, error, ready, active, totalKiB, receivedKiB or progress.'
    )
  }
  if (object.type === 'radio') {
    if (['name', 'title', 'error', 'status'].includes(p)) return str('station.' + p)
    if (['playing', 'buffering'].includes(p)) return bool('station.' + p)
    if (['volume', 'bitrate', 'frequency', 'seconds', 'peak', 'receivedKiB'].includes(p))
      return num('station.' + p)
    if (p === 'bufferedMs') return num('(station.count/48)')
    ctx.source.fail(
      n,
      'Read radio.status, playing, buffering, error, bufferedMs, name, title, bitrate, frequency, volume, seconds, peak or receivedKiB.'
    )
  }
  if (object.type === 'drivers') {
    if (['snp', 'managedNetwork', 'wifi', 'supplicant', 'audioIo'].includes(p))
      return bool('firmware_drivers.' + p)
    ctx.source.fail(n, 'Read uefi.drivers.snp, managedNetwork, wifi, supplicant or audioIo.')
  }
  if (object.type === 'network') return networkField(ctx, n, p)
  if (object.audioBus) {
    ctx.build.features.add('OUTPUTS')
    if (p === 'devices')
      return { type: 'array', item: 'output', code: 'outputs', length: 'output_count', firmware: true }
    if (p === 'available') return bool('sys.audio')
    if (p === 'status') {
      ctx.build.features.add('DEVICES')
      return str('audio_status()')
    }
    if (p === 'testTransferMs') return num('test_transfer_ms')
    if (p === 'usbStatus') return str('sys.usb_audio')
    if (p === 'selected') return num('current_output')
    if (p === 'volume') return num('master_volume')
    if (p === 'muted') return bool('master_muted')
    if (p === 'testing') return bool('(test_frames > 0)')
    ctx.source.fail(
      n,
      'Read audio.devices, selected, available, status, usbStatus, volume, muted, testing or testTransferMs.'
    )
  }
  if (object.type === 'accessPoint') {
    if (['ssid', 'security'].includes(p)) return str(object.code + '.' + p)
    if (p === 'signal') return num(object.code + '.signal')
    if (['secure', 'supported'].includes(p)) return bool(object.code + '.' + p)
  }
  if (object.type === 'output') {
    if (['name', 'driver'].includes(p)) return str(object.code + '.' + p)
    if (['pin', 'rate'].includes(p)) return num(object.code + '.' + p)
    if (['active', 'present'].includes(p)) return bool(object.code + '.' + p)
  }
  if (object.type === 'imagedata') {
    if (p === 'data') return { ...object, type: 'channels' }
    if (p === 'width' || p === 'height') return num(String(object[p]))
  }
  if (object.type === 'channels') {
    if (p === 'length') return num(String(object.size))
    if (n.computed) {
      const index = expect(ctx, n.property, expr(ctx, n.property), 'number')
      return {
        ...num(`${object.code}[index_of(${index},${object.size})]`),
        pixel: { buffer: object.code, index, size: object.size }
      }
    }
  }
  if (p === 'value' && (object.ref || object.computed)) return { ...object, computed: false, ref: false }
  if (object.type === 'player-list') {
    if (p === 'length') return num(`row_media_length(${object.group})`)
    if (n.computed) {
      const index = expect(ctx, n.property, expr(ctx, n.property), 'number')
      return { ...object, type: 'player', ref: false, code: `(*row_media_at(${object.group},${index}))` }
    }
    ctx.source.fail(n, 'Read .length or index the player list with an integer.')
  }
  if (object.type === 'player') {
    if (object.animated && p === 'complete') return bool(`(${object.code}.duration > 0)`)
    if (object.animated && (p === 'naturalWidth' || p === 'naturalHeight'))
      return num(
        `(${object.code}.duration ? ${object.code}.bounds.${p === 'naturalWidth' ? 'width' : 'height'} : 0)`
      )
    if (object.tag === 'video' && ['frameRateNumerator', 'frameRateDenominator'].includes(p))
      return num(`media_rate(&${object.code},${Number(p === 'frameRateDenominator')})`)
    if (object.tag === 'video' && ['frameRate', 'currentFrame', 'frameCount'].includes(p)) {
      const player = object.code
      const value =
        p === 'currentFrame'
          ? `media_frame(&${player})`
          : `${player}.clip->${p === 'frameRate' ? 'fps' : 'frames'}`
      return num(`(${player}.duration ? ${value} : 0)`)
    }
    if (object.tag === 'video' && (p === 'videoWidth' || p === 'videoHeight'))
      return num(
        `(${object.code}.duration ? ${object.code}.bounds.${p === 'videoWidth' ? 'width' : 'height'} : 0)`
      )
    const value = mediaValue(object.code, p, object.tag === 'video')
    if (value) return value
  }
  if (object.type === 'dataset') {
    const name = n.computed && n.property.type === 'StringLiteral' ? n.property.value : p
    if (!name) ctx.source.fail(n, 'Use dataset.name or a literal data key.')
    return str(`data_read(${object.code},${dataId(ctx, n, name)})`)
  }
  if (object.type === 'validity' || object.type === 'element' || object.validationKey) {
    const value = validityMember(ctx, object, p, n)
    if (value) return value
  }
  if (object.type === 'element') {
    if (p === 'dataset') return { type: 'dataset', code: object.code }
    const metric = [
      'scrollLeft',
      'scrollTop',
      'scrollWidth',
      'scrollHeight',
      'clientWidth',
      'clientHeight'
    ].indexOf(p)
    if (metric >= 0) {
      ctx.build.features.add('SCROLLING')
      return {
        ...num(`element_metric(${object.code},${metric})`),
        ...(metric < 2 ? { scrollAxis: metric, scrollKey: object.code } : {})
      }
    }
    if (object.context && ['width', 'height'].includes(p)) return num(String(object.context[p]))
    if (p === 'selectionStart' || p === 'selectionEnd')
      return num(`element_selection(${object.code},${Number(p === 'selectionEnd')})`)
    if (object.tag === 'img') {
      if (object.fileImage) {
        if (p === 'currentFrame') return num(`picture_motion(${object.code},GIF_FRAME)`)
        if (['playing', 'paused', 'ended', 'animated'].includes(p))
          return bool(`picture_motion(${object.code},GIF_${p.toUpperCase()})`)
      }
      if (p === 'error') return str(`picture_error(${object.code})`)
      if (p === 'complete') return bool(`picture_info(${object.code},2)`)
      if (p === 'naturalWidth' || p === 'naturalHeight')
        return num(`picture_info(${object.code},${Number(p === 'naturalHeight')})`)
    }
    if (p === 'open') return bool(`element_open(${object.code})`)
    if (p === 'focused') return bool(`element_focused(${object.code})`)
  }
  if (p === 'length') {
    if (object.type === 'array') return { ...num(object.length), storage: object.storage }
    if (object.type === 'string') return num(`length(${object.code})`)
  }
  if (object.type === 'array' && n.computed) {
    const index = expect(ctx, n.property, expr(ctx, n.property), 'number')
    return arrayItem(object, `index_of(${index}, ${object.length})`)
  }
  if (object.type === 'props') {
    const name = n.computed && n.property.type === 'StringLiteral' ? n.property.value : p
    if (object.fields.has(name)) {
      const field = object.fields.get(name)
      if (field.code?.startsWith('element_metric(')) ctx.build.features.add('SCROLLING')
      return field
    }
  }
  if (object.type === 'hardware') {
    if (['type', 'id', 'codec', 'driver', 'status', 'state'].includes(p)) return str(object.code + '.' + p)
    if (p === 'classId') return str(object.code + '.class_id')
    if (['rate', 'pin', 'dac', 'mixer'].includes(p)) return num(object.code + '.' + p)
  }
  if (object.type === 'volume') {
    if (['name', 'label', 'prefix'].includes(p)) return str(object.code + '.' + p)
    if (p === 'boot') return bool(object.code + '.boot')
    if (p === 'readOnly') return bool(object.code + '.read_only')
    if (p === 'sizeMiB') return num(object.code + '.capacity')
    if (p === 'freeMiB') return num(object.code + '.available')
  }
  if (object.type === 'file') {
    if (p === 'path') return str(`entry_path(${object.code}.name)`)
    if (p === 'name') return str(object.code + '.name')
    if (p === 'size') return num(object.code + '.size')
    if (p === 'sizeMiB') return num(object.code + '.size_mib')
    if (p === 'directory') return bool(object.code + '.directory')
  }
  ctx.source.fail(n, `Unsupported property on ${object.type}.`)
}
function binary(ctx, n) {
  let a = expr(ctx, n.left),
    b = expr(ctx, n.right),
    op = n.operator
  if (a.json && ['number', 'boolean'].includes(b.type))
    a = { type: b.type, code: expect(ctx, n.left, a, b.type) }
  if (b.json && ['number', 'boolean'].includes(a.type))
    b = { type: a.type, code: expect(ctx, n.right, b, a.type) }
  if (['===', '!==', '==', '!='].includes(op)) {
    if (!scalar(a)) ctx.source.fail(n, 'Only scalar values can be compared.')
    expect(ctx, n.right, b, a.type)
    const test = a.type === 'string' ? `equal(${a.code},${b.code})` : `(${a.code} == ${b.code})`
    return bool(op[0] === '!' ? `(!${test})` : test)
  }
  if (op === '&&' || op === '||') {
    expect(ctx, n.left, a, 'boolean')
    expect(ctx, n.right, b, 'boolean')
    return bool(`(${a.code} ${op} ${b.code})`)
  }
  if (op === '+' && (a.type === 'string' || b.type === 'string'))
    return str(`concat(${stringify(ctx, n, a)}, ${stringify(ctx, n, b)})`)
  const x = expect(ctx, n.left, a, 'number'),
    y = expect(ctx, n.right, b, 'number')
  if (['<', '<=', '>', '>='].includes(op)) return bool(`(${x} ${op} ${y})`)
  if (['+', '-', '*', '^', '&', '|'].includes(op)) return num(`(${x} ${op} ${y})`)
  if (op === '/' || op === '%') return num(`${op === '/' ? 'divide' : 'modulo'}(${x}, ${y})`)
  ctx.source.fail(n, `Unsupported operator ${op}.`)
}
export function expr(ctx, n) {
  // Lowering computed values substitutes earlier expressions. Count the
  // expanded form so even a short chain of repeated references stays bounded.
  let lowered = lower(ctx, n)
  // Record actual reads, so a conditional effect subscribes only to its
  // active branch. C lvalues are lowered separately, without read markers.
  if (ctx.track && scalar(lowered)) {
    if (lowered.derive) lowered = { ...lowered, ...lowered.derive(ctx.track) }
    else if (lowered.storage) {
      const key = lowered.storage
      if (!ctx.track.has(key)) ctx.track.set(key, ctx.build.id('dependency'))
      lowered = { ...lowered, storage: null, code: `(observe(&${ctx.track.get(key)}),${lowered.code})` }
    }
  }
  const cost = lowered.code?.length ?? 1
  ctx.build.expressionCost += cost
  if (cost > 65536 || ctx.build.expressionCost > 8 * 1024 * 1024)
    ctx.source.fail(n, 'Expression expansion is too large. Use smaller computed values or a local variable.')
  return lowered
}

function lower(ctx, n) {
  const { source, vars } = ctx
  if (ctx.build.modules?.units.size) {
    const imported = importedValue(ctx, n)
    if (imported) return imported
  }
  switch (n.type) {
    case 'VueFIResolved':
      return n.value
    case 'TemplateLiteral':
      return templateString(ctx, n)
    case 'NumericLiteral':
      if (!Number.isInteger(n.value) || n.value > 2147483647) source.fail(n, 'Use signed 32-bit integers.')
      return num(String(n.value))
    case 'BooleanLiteral':
      return bool(n.value ? '1' : '0')
    case 'StringLiteral':
      return str(source.literal(n.value, n))
    case 'Identifier': {
      if (ctx.imports?.has(n.name)) return str(source.literal(n.name, n))
      if (!vars.has(n.name))
        source.fail(n, `Unknown variable "${n.name}". Declare it in <script setup> with const or ref().`)
      const value = vars.get(n.name)
      if (value.document !== undefined && value.document !== ctx.job?.document)
        source.fail(n, 'Read JSON fields before parsing another JSON document.')
      if (value.response !== undefined && value.response !== ctx.job?.response)
        source.fail(n, 'Read the response before the next fetch.')
      return value
    }
    case 'MemberExpression':
      return member(ctx, n)
    case 'UnaryExpression': {
      if (n.operator === '!') return bool(`(!${truth(ctx, n.argument)})`)
      if (['+', '-'].includes(n.operator)) {
        const code = expect(ctx, n, expr(ctx, n.argument), 'number')
        return num(`(${n.operator}(${code}))`)
      }
      break
    }
    case 'LogicalExpression':
    case 'BinaryExpression':
      return binary(ctx, n)
    case 'ConditionalExpression': {
      const condition = truth(ctx, n.test)
      const a = expr(ctx, n.consequent),
        b = expr(ctx, n.alternate)
      if (!scalar(a)) source.fail(n, 'Use scalar values in a conditional expression.')
      expect(ctx, n.alternate, b, a.type)
      return { type: a.type, code: `(${condition} ? ${a.code} : ${b.code})` }
    }
    case 'CallExpression': {
      if (named(n.callee, 'requestAnimationFrame')) return num(scheduleFrame(ctx, n))
      if (named(n.callee.object, 'performance') && property(n.callee) === 'now' && !n.arguments.length) {
        ctx.build.features.add('ANIMATION')
        ctx.build.features.add('ELAPSED')
        return num('elapsed_time')
      }
      if (n.callee.type === 'MemberExpression' && property(n.callee) === 'queryAll')
        return queryAll(ctx, n, expr(ctx, n.callee.object))
      const web = webCall(ctx, n)
      if (web) return web
      if (n.callee.type === 'MemberExpression' && property(n.callee) === 'peakAt') return peakAt(ctx, n)
      if (
        n.callee.type === 'MemberExpression' &&
        named(n.callee.object, 'uefi') &&
        property(n.callee) === 'isKeyDown'
      ) {
        if (n.arguments.length !== 1)
          source.fail(n, 'Use uefi.isKeyDown("ArrowLeft") or an integer key code.')
        const key = expr(ctx, n.arguments[0])
        ctx.build.features.add('HELD_KEYS')
        if (key.type === 'string') return bool(`held_named(${key.code})`)
        return bool(`key_held(${expect(ctx, n, key, 'number')})`)
      }
      if (n.callee.type === 'MemberExpression' && property(n.callee) === 'checkValidity') {
        const object = expr(ctx, n.callee.object)
        validationTarget(ctx, object, n, true)
        if (n.arguments.length) source.fail(n, 'Call checkValidity() without arguments.')
        ctx.build.features.add('VALIDITY')
        return bool(`(!validity_of(${object.code}).errors)`)
      }
      const vector = vectorReturn(ctx, n)
      if (vector) return vector
      if (n.callee.type === 'Identifier' && ctx.methods.has(n.callee.name)) return pureCall(ctx, n)
      const value = builtin(ctx, n)
      if (value) return value
      source.fail(n, 'Expected a supported function returning a value. See docs/reactivity.md.')
      break
    }
  }
  source.fail(n, `Unsupported expression (${n.type}). Use integers, strings, refs and simple operators.`)
}
