import { picture } from '../../images.js'
import { constant, condition, int, numeric } from '../values.js'
import { shape } from './geometry.js'
import { attribute, definition, bindBuffer } from './buffer.js'

export const nodes = new Map(
  Object.entries({
    Object3D: 'OBJECT',
    Group: 'OBJECT',
    Scene: 'SCENE',
    Mesh: 'MESH',
    PerspectiveCamera: 'PERSPECTIVE',
    OrthographicCamera: 'ORTHO',
    AmbientLight: 'AMBIENT',
    DirectionalLight: 'DIRECTIONAL',
    PointLight: 'POINT'
  })
)
export const vectors = new Map([
  ['Vector2', 2],
  ['Vector3', 3],
  ['Euler', 3],
  ['Quaternion', 4]
])
export const materials = new Map([
  ['MeshBasicMaterial', 'BASIC'],
  ['MeshLambertMaterial', 'LAMBERT'],
  ['MeshStandardMaterial', 'LAMBERT'],
  ['MeshNormalMaterial', 'NORMAL']
])
export const handle = (kind, code, extra) => ({ type: 'three', kind, code, stable: true, ...extra })
export const isNode = (value) => nodes.has(value?.kind)
export function type(v, kind) {
  if (v?.kind !== kind) throw new Error('Expected THREE.' + kind + '.')
  return v.code
}
export function arg(args, index, base = 0) {
  return numeric(args[index] ?? constant(base))
}
export function options(value, allowed) {
  const fields = value?.fields ?? new Map()
  if (value && !value.fields) throw new Error('Pass a literal object of Three options.')
  for (const name of fields.keys())
    if (!allowed.includes(name))
      throw new Error('Unsupported Three option "' + name + '". See docs/three.md.')
  return (key, base) => fields.get(key) ?? (base === undefined ? undefined : constant(base))
}
const named = new Map(
  Object.entries({
    white: 0xffffff,
    black: 0,
    red: 0xff0000,
    green: 0x008000,
    blue: 0xff,
    yellow: 0xffff00,
    orange: 0xffa500,
    cyan: 0xffff,
    magenta: 0xff00ff,
    gray: 0x808080
  })
)
export function colorCode(v) {
  if (v?.kind === 'Color') return v.code
  if (v?.type === 'string' && !v.known) return 'mod_parse_rgb(' + v.code + ')'
  if (v?.type === 'number') return `(${int(v)}&0xffffff)`
  if (typeof v?.value === 'string') {
    const input = v.value.toLowerCase()
    if (named.has(input)) return String(named.get(input))
    if (/^#([\da-f]{3}|[\da-f]{6})$/.test(input)) {
      const hex = input.slice(1)
      return String(Number.parseInt(hex.length === 6 ? hex : hex.replace(/./g, '$&$&'), 16))
    }
  }
  throw new Error('Use a numeric RGB color, literal #rgb, #rrggbb or a Color.')
}

export function instance(m, ctype, kind, init, extra) {
  // One fixed slot per constructor site. Surface and depth storage are
  // shared with neither the stack nor a temporary JS allocator.
  const id = m.id()
  m.build.globals.push(`static ${ctype} ${id};`)
  if (ctype === 'T3Node') {
    const detach = `t3_remove(${id}.parent,&${id});t3_clear(&${id});`
    m.emit(detach)
    m.build.unmount.push(detach)
  }
  m.emit(`${id}=${init};`)
  return handle(kind, id, extra)
}
export function material(m, name, params) {
  const get = options(params, [
    'color',
    'side',
    'wireframe',
    'opacity',
    'transparent',
    'depthTest',
    'depthWrite',
    'map'
  ])
  const flag = (k, base = false) => condition(get(k, base))
  const texture = get('map')
  const init = `(T3Material){.shading=T3_${materials.get(name)},.color=${colorCode(get('color', 0xffffff))},.side=${int(get('side', 0))},.wireframe=${flag('wireframe')},.transparent=${flag('transparent')},.testDepth=${flag('depthTest', true)},.writeDepth=${flag('depthWrite', true)},.opacity=${numeric(get('opacity', 1))},.texture=${texture ? type(texture, 'Texture') : '0'}}`
  return instance(m, 'T3Material', name, init, { texture })
}
function renderer(m, name, params) {
  const get = options(params, ['canvas', 'alpha', 'antialias'])
  const aa = get('antialias', false)
  if (aa.type !== 'boolean' || !aa.known) throw new Error('Use a literal boolean for antialias.')
  const surface = get('canvas')?.context
  if (!surface)
    throw new Error('Bind a <canvas ref="canvas"> and pass { canvas: canvas.value } to the renderer.')
  const { width, height } = surface
  const depth = m.id()
  const count = width * height * (aa.value ? 4 : 1)
  m.build.vectorBytes += (aa.value ? 8 : 4) * count
  if (m.build.vectorBytes > 32 * 1024 * 1024)
    throw new Error('Three rendering buffers exceed 32 MiB. Reduce the canvas size.')
  m.build.globals.push(`static float ${depth}[${count}];`)
  if (aa.value) m.build.globals.push(`static u8 ${depth}_aa[${4 * count}];`)
  const r = instance(
    m,
    'T3Renderer',
    name,
    `(T3Renderer){.surface=${surface.code},.depth=${depth},.samples=${aa.value ? depth + '_aa' : 0},.alpha=(${condition(get('alpha', false))}?0:255)}`,
    { width, height }
  )
  m.build.unmount.push(`${r.code}.disposed=1;v_reset(${surface.code},1);`)
  return r
}
export function loadTexture(m, v, n) {
  if (v?.type !== 'string' || !v.known || !/^\.{1,2}\/.+\.(png|jpe?g|bmp|webp)$/i.test(v.value))
    throw new Error('TextureLoader.load needs a local literal picture, such as ./map.png.')
  const id = picture(m.ctx, { loc: n.loc, value: { content: v.value } })
  return handle('Texture', '(&' + id + ')')
}
export function makeNode(m, name, args) {
  const kind = nodes.get(name)
  const object = instance(m, 'T3Node', name, 't3_node(T3_' + kind + ')')
  const id = object.code
  if (kind === 'MESH' && args.length === 2) {
    const [geometry, mat] = args
    if (!geometry.geometry || !materials.has(mat.kind))
      throw new Error('Use new THREE.Mesh(geometry,material).')
    if (geometry.definition) bindBuffer(m, geometry)
    object.material = mat
    object.geometry = geometry
    m.emit(`${id}.geometry=&${geometry.code};${id}.material=&${mat.code};`)
  } else if (kind === 'PERSPECTIVE' && args.length <= 4) {
    m.emit(
      `${id}.fov=${arg(args, 0, 50)};${id}.aspect=${arg(args, 1, 1)};${id}.near=${arg(args, 2, 0.1)};${id}.far=${arg(args, 3, 2000)};`
    )
  } else if (kind === 'ORTHO' && args.length <= 6) {
    for (const [index, key] of ['left', 'right', 'top', 'bottom', 'near', 'far'].entries())
      m.emit(`${id}.${key}=${arg(args, index, [-1, 1, 1, -1, 0.1, 2000][index])};`)
  } else if (
    ['AMBIENT', 'DIRECTIONAL', 'POINT'].includes(kind) &&
    args.length <= (kind === 'POINT' ? 3 : 2)
  ) {
    m.emit(
      `${id}.color=${colorCode(args[0] ?? constant(0xffffff))};${id}.intensity=${arg(args, 1, 1)};${id}.distance=${arg(args, 2)};`
    )
    if (kind === 'DIRECTIONAL') m.emit(id + '.position.y=1;')
  } else if (!['SCENE', 'OBJECT'].includes(kind) || args.length)
    throw new Error('Unsupported THREE.' + name + ' arguments.')
  return object
}
export function create(m, name, args) {
  if (m.ctx.loop) throw new Error('Construct Three objects outside v-for.')
  if (nodes.has(name)) return makeNode(m, name, args)
  if (vectors.has(name) && args.length <= vectors.get(name)) {
    const parts = [0, 1, 2, 3].map((i) => arg(args, i, i === 3 && name === 'Quaternion' ? 1 : 0))
    return instance(m, 'T3Vector', name, `(T3Vector){${parts.join(',')}}`)
  }
  if (name === 'Matrix4' && !args.length) return instance(m, 'T3Matrix', name, 't3_id()')
  if (name === 'Color' && args.length <= 1)
    return instance(m, 'int', name, colorCode(args[0] ?? constant(0xffffff)))
  if (name === 'BufferGeometry' && !args.length)
    return instance(m, 'T3Geometry', name, '(T3Geometry){0}', { geometry: true, definition: definition(m) })
  if (name === 'Float32BufferAttribute' || (name === 'BufferAttribute' && args[0]?.element === 'float'))
    return attribute(args)
  if (name.endsWith('Geometry'))
    return instance(m, 'T3Geometry', name, shape(m, name, args), { geometry: true })
  if (materials.has(name) && args.length <= 1) return material(m, name, args[0])
  if (['WebGLRenderer', 'SoftwareRenderer'].includes(name) && args.length === 1)
    return renderer(m, name, args[0])
  if (['TextureLoader', 'GLTFLoader'].includes(name) && !args.length) return handle(name, '')
  throw new Error('Unsupported THREE.' + name + ' constructor or options. See docs/three.md.')
}
