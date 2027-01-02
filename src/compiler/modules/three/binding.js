import { scheduleFrame } from '../../lifecycle.js'
import { loadModel } from './model.js'
import { bufferCall } from './buffer.js'
import { constant, missing, num, bool, tuple, numeric } from '../values.js'
import {
  vectors,
  materials,
  handle,
  instance,
  create,
  isNode,
  loadTexture,
  colorCode,
  type,
  arg
} from './objects.js'

const constants = new Map([
  ['FrontSide', 0],
  ['BackSide', 1],
  ['DoubleSide', 2]
])
const vectorFields = new Map([
  ['position', 'Vector3'],
  ['scale', 'Vector3'],
  ['rotation', 'Euler'],
  ['up', 'Vector3'],
  ['quaternion', 'Quaternion']
])
const numericFields = new Map([
  ['PerspectiveCamera', ['near', 'far', 'fov', 'aspect', 'zoom']],
  ['OrthographicCamera', ['near', 'far', 'left', 'right', 'top', 'bottom', 'zoom']],
  ['AmbientLight', ['intensity']],
  ['DirectionalLight', ['intensity']],
  ['PointLight', ['intensity', 'distance']]
])
const owned = (o) => o?.type === 'three'
export function threeBinding(binding) {
  if (binding.library !== 'three') return binding
  if (constants.has(binding.key)) return constant(constants.get(binding.key))
  return binding
}
function edit(m, v) {
  if (v.orient) m.emit(v.orient)
}
function change(m, o, code) {
  m.emit(o.code + '=' + code + ';')
  edit(m, o)
  return o
}
function vector(m, o, k, a) {
  const size = vectors.get(o.kind)
  const id = o.code
  if ((k === 'set' && a.length === size) || (k === 'setScalar' && a.length === 1 && size !== 4)) {
    const parts = k === 'set' ? a : Array(size).fill(a[0])
    return change(m, o, `(T3Vector){${parts.map(numeric).join(',')}}`)
  }
  if (k === 'copy' && a.length === 1) return change(m, o, type(a[0], o.kind))
  if (k === 'clone' && !a.length) return instance(m, 'T3Vector', o.kind, id)
  if (k === 'normalize' && !a.length) return change(m, o, `${size === 4 ? 't3_qunit' : 't3_unit'}(${id})`)
  if (k === 'length' && !a.length)
    return num(size === 4 ? `v_sqrt(t3_dot(${id},${id})+${id}.w*${id}.w)` : `t3_length(${id})`)
  if (size === 4) {
    if (k === 'setFromAxisAngle' && a.length === 2)
      return change(m, o, `t3_axis(${type(a[0], 'Vector3')},${arg(a, 1)})`)
    if (k === 'setFromEuler' && a.length === 1) return change(m, o, `t3_euler(${type(a[0], 'Euler')})`)
    if (k === 'multiply' && a.length === 1) return change(m, o, `t3_qmul(${id},${type(a[0], 'Quaternion')})`)
    if (k === 'identity' && !a.length) return change(m, o, '(T3Vector){0,0,0,1}')
    return
  }
  if (k === 'lengthSq' && !a.length) return num(`t3_dot(${id},${id})`)
  if (k === 'multiplyScalar' && a.length === 1) return change(m, o, `t3_scale(${id},${numeric(a[0])})`)
  if (k === 'divideScalar' && a.length === 1)
    return change(m, o, `t3_scale(${id},mod_div(1,${numeric(a[0])}))`)
  if (k === 'dot' && a.length === 1) return num(`t3_dot(${id},${type(a[0], o.kind)})`)
  if (k === 'distanceTo' && a.length === 1) return num(`t3_length(t3_sub(${id},${type(a[0], o.kind)}))`)
  if (k === 'lerp' && a.length === 2) return change(m, o, `t3_mix(${id},${type(a[0], o.kind)},${arg(a, 1)})`)
  if (k === 'applyMatrix4' && a.length === 1 && size === 3)
    return change(m, o, `t3_apply(&${type(a[0], 'Matrix4')},${id})`)
  if (k === 'applyQuaternion' && a.length === 1 && size === 3) {
    const r = m.id()
    m.emit(`T3Matrix ${r}=t3_rotate(${type(a[0], 'Quaternion')});`)
    return change(m, o, `t3_direction(&${r},${id})`)
  }
  if (size === 2 && k === 'cross' && a.length === 1) {
    const b = type(a[0], 'Vector2')
    return num(`(${id}.x*${b}.y-${id}.y*${b}.x)`)
  }
  for (const [name, fn] of [
    ['add', 'add'],
    ['sub', 'sub'],
    ['cross', 'cross'],
    ['multiply', 'product']
  ]) {
    if (name === k && a.length === 1) return change(m, o, `t3_${fn}(${id},${type(a[0], o.kind)})`)
    if (name + 'Vectors' === k && a.length === 2)
      return change(m, o, `t3_${fn}(${type(a[0], o.kind)},${type(a[1], o.kind)})`)
  }
}
function matrix(m, o, k, a) {
  if (k === 'identity' && !a.length) return change(m, o, 't3_id()')
  if (k === 'copy' && a.length === 1) return change(m, o, type(a[0], 'Matrix4'))
  if (k === 'clone' && !a.length) return instance(m, 'T3Matrix', o.kind, o.code)
  if (['makeTranslation', 'makeScale'].includes(k) && a.length === 3)
    return change(m, o, `t3_${k === 'makeScale' ? 'resize' : 'translate'}(${a.map(numeric).join(',')})`)
  if (/^makeRotation[XYZ]$/.test(k) && a.length === 1) {
    const axis = ['X', 'Y', 'Z'].map((x) => Number(k.endsWith(x)))
    return change(m, o, `t3_rotate(t3_axis(t3_xyz(${axis.join(',')}),${arg(a, 0)}))`)
  }
  if (k === 'makeRotationFromQuaternion' && a.length === 1)
    return change(m, o, 't3_rotate(' + type(a[0], 'Quaternion') + ')')
  if (k === 'multiplyMatrices' && a.length === 2)
    return change(m, o, `t3_multiply(${type(a[0], 'Matrix4')},${type(a[1], 'Matrix4')})`)
  if (['multiply', 'premultiply'].includes(k) && a.length === 1) {
    const pair = [o.code, type(a[0], 'Matrix4')]
    if (k === 'premultiply') pair.reverse()
    return change(m, o, 't3_multiply(' + pair.join(',') + ')')
  }
}
function renderer(m, o, k, a, n) {
  const id = o.code
  if (k === 'setAnimationLoop') {
    if (n !== m.origin || a.length !== 1 || !['handler', 'function', 'null'].includes(a[0].type))
      throw new Error(
        'Use renderer.setAnimationLoop(handler) or renderer.setAnimationLoop(null) in your component.'
      )
    m.build.scheduledFrames ??= []
    const next = a[0].type === 'null' ? '0' : scheduleFrame(m.ctx, n, id)
    m.emit(`cancel_frame(${id}.animation,0);${id}.animation=${next};`)
  } else if (k === 'render' && a.length === 2) {
    if (
      !['Scene', 'Group', 'Object3D'].includes(a[0].kind) ||
      !['PerspectiveCamera', 'OrthographicCamera'].includes(a[1].kind)
    )
      throw new Error('Use renderer.render(scene, camera).')
    m.emit(`t3_render(&${id},&${a[0].code},&${a[1].code});`)
  } else if (k === 'setSize' && a.length === 2) {
    if (a[0].value !== o.width || a[1].value !== o.height)
      throw new Error(
        'Match renderer.setSize() to the static width and height of <canvas>. Resize the display with CSS.'
      )
  } else if (k === 'setClearColor' && (a.length === 1 || a.length === 2)) {
    m.emit(`${id}.clear=${colorCode(a[0])};${id}.alpha=mod_byte(255*${arg(a, 1, 1)});`)
    return o
  } else if (k === 'clear' && !a.length)
    m.emit(`t3_clear_frame(&${id},${id}.clear,${id}.alpha);t3_resolve(&${id});`)
  else return
  return missing
}
function node(m, o, k, a) {
  const id = o.code
  if ((k === 'add' || k === 'remove') && a.length && a.every(isNode)) {
    for (const child of a) m.emit(`t3_${k === 'add' ? 'attach' : 'remove'}(&${id},&${child.code});`)
  } else if (k === 'clear' && !a.length) m.emit(`t3_clear(&${id});`)
  else if (k === 'lookAt' && (a.length === 3 || a.length === 1)) {
    const target = a.length === 1 ? type(a[0], 'Vector3') : 't3_xyz(' + a.map(numeric).join(',') + ')'
    m.emit(`${id}.target=${target};${id}.orient=2;`)
  } else if (/^rotate[XYZ]$/.test(k) && a.length === 1) {
    const axis = ['X', 'Y', 'Z'].map((x) => Number(k.endsWith(x)))
    m.emit(
      `${id}.quaternion=t3_qmul(${id}.orient==1?${id}.quaternion:t3_euler(${id}.rotation),t3_axis(t3_xyz(${axis.join(',')}),${arg(a, 0)}));${id}.orient=1;`
    )
  } else if (k === 'updateProjectionMatrix' && o.kind.endsWith('Camera') && !a.length) {
    // Projection coefficients are recomputed by t3_view on every render.
    return missing
  } else return
  return o
}
export function threeCall(m, fn, a, n, construct) {
  const { obj: o, name: k } = fn
  if (fn.library !== 'three' && o?.library !== 'three' && !owned(o)) return
  m.build.features.add('THREE')
  if (fn.library === 'three' && construct) return create(m, fn.key, a)
  if (o?.library === 'three' && o.key === 'MathUtils') {
    if (k === 'degToRad' && a.length === 1) return num('(' + arg(a, 0) + '*V_PI/180.)')
    if (k === 'radToDeg' && a.length === 1) return num('(' + arg(a, 0) + '*180./V_PI)')
    if (k === 'clamp' && a.length === 3) return num('v_bound(' + a.map(numeric).join(',') + ')')
    if (k === 'lerp' && a.length === 3)
      return num('(' + arg(a, 0) + '*(1-' + arg(a, 2) + ')+' + arg(a, 1) + '*' + arg(a, 2) + ')')
  }
  if (!owned(o)) throw new Error('Use an exported THREE constructor or a supported MathUtils function.')
  if (
    k === 'dispose' &&
    !a.length &&
    (o.geometry === true || materials.has(o.kind) || o.kind.endsWith('Renderer'))
  ) {
    m.emit(o.code + '.disposed=1;')
    return missing
  }
  if (vectors.has(o.kind)) return vector(m, o, k, a)
  if (o.kind === 'Matrix4') return matrix(m, o, k, a)
  if (o.definition) return bufferCall(m, o, k, a)
  if (o.kind === 'GLTFLoader' && k === 'load') return loadModel(m, a, n)
  if (o.kind === 'TextureLoader' && k === 'load' && a.length === 1) return loadTexture(m, a[0], n)
  if (o.kind === 'Color') {
    if (['set', 'setHex', 'copy'].includes(k) && a.length === 1) return change(m, o, colorCode(a[0]))
    if (k === 'getHex' && !a.length) return num(o.code)
    if (k === 'getHexString' && !a.length) return { type: 'string', code: `(mod_hex(${o.code})+1)` }
    if (k === 'setRGB' && a.length === 3)
      return change(m, o, 'mod_rgb(' + a.map((v) => '255*(' + numeric(v) + ')').join(',') + ')')
  }
  if (isNode(o)) return node(m, o, k, a)
  if (o.kind.endsWith('Renderer')) return renderer(m, o, k, a, n)
}
export function threeMember(m, o, key) {
  if (!owned(o)) return
  const id = o.code
  const value = (name) => ({ ...num(id + '.' + name), mutable: true })
  const flag = (name) => ({ ...bool(id + '.' + name), mutable: true })
  if (vectors.has(o.kind) && 'xyzw'.slice(0, vectors.get(o.kind)).split('').includes(key)) return value(key)
  if (o.kind === 'Matrix4' && key === 'elements')
    return tuple(Array.from({ length: 16 }, (_, i) => value('e[' + i + ']')))
  if (isNode(o)) {
    if (vectorFields.has(key)) {
      const orient = key === 'rotation' ? id + '.orient=0;' : key === 'quaternion' ? id + '.orient=1;' : ''
      return handle(vectorFields.get(key), id + '.' + key, { orient })
    }
    if (key === 'visible') return flag(key)
    if (key === 'material' && o.material) return o.material
    if (key === 'geometry' && o.geometry) return o.geometry
    if (numericFields.get(o.kind)?.includes(key)) return value(key)
    if (key === 'color' && o.kind.endsWith('Light')) return handle('Color', id + '.color')
    if (key === 'background' && o.kind === 'Scene') return handle('Color', id + '.background')
  }
  if (materials.has(o.kind)) {
    if (key === 'color') return handle('Color', id + '.color')
    if (['side', 'opacity'].includes(key)) return value(key)
    if (['transparent', 'wireframe'].includes(key)) return flag(key)
    if (key === 'depthTest' || key === 'depthWrite')
      return flag(key === 'depthTest' ? 'testDepth' : 'writeDepth')
  }
  if (o.kind.endsWith('Renderer') && key === 'info') {
    const render = new Map([
      ['calls', num(id + '.calls')],
      ['triangles', num(id + '.triangles')]
    ])
    return { type: 'object', fields: new Map([['render', { type: 'object', fields: render }]]) }
  }
}
export function threeWrite(m, o, key, v, op) {
  if (!owned(o)) return
  if (
    op === '=' &&
    ((o.kind === 'Scene' && key === 'background') ||
      (key === 'color' && (o.kind.endsWith('Light') || materials.has(o.kind))))
  ) {
    m.emit(o.code + '.' + key + '=' + (key === 'background' && v.type === 'null' ? -1 : colorCode(v)) + ';')
    return v
  }
  if (o.orient) m.emit(o.orient)
}
