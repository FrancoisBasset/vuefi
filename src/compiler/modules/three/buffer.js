// Static BufferGeometry. The source arrays and index list are validated at
// build time. Keep a runtime bitmask as well, so conditional setup cannot
// silently construct a mesh with an attribute that wasn't actually installed.
import { geometryData } from './geometry.js'
import { missing } from '../values.js'

function values(arg) {
  const list = arg?.items ?? arg?.literalData
  if (!list?.length || list.some((x) => x.type !== 'number' || !x.known))
    throw new Error('Use a nonempty array of literal numbers for a static geometry.')
  if (arg.type === 'typed') arg.frozen = true
  return list.map((x) => Math.fround(x.value))
}
export function attribute(args) {
  if (args.length !== 2 || ![2, 3].includes(args[1]?.value))
    throw new Error('Use a static position, normal or uv attribute with itemSize 3, 3 or 2.')
  const list = values(args[0]),
    step = args[1].value
  if (list.length % step) throw new Error('Buffer attribute length must be divisible by itemSize.')
  return {
    type: 'attribute',
    items3: Array.from({ length: list.length / step }, (_, i) => list.slice(step * i, step * i + step)),
    step
  }
}
export function definition(m) {
  const status = m.id()
  m.build.globals.push('static int ' + status + ';')
  m.emit(status + '=0;')
  return { status, mask: 0 }
}
export function bufferCall(m, geometry, key, args) {
  const data = geometry.definition
  function set(bit) {
    if (data.stream || data.mask & bit)
      throw new Error('Define each BufferGeometry attribute once, before creating the first mesh.')
    data.mask |= bit
    m.emit(data.status + '|=' + bit + ';')
  }
  if (key === 'setAttribute' && args.length === 2) {
    const name = args[0]?.value
    const slot = new Map([
      ['position', 1],
      ['normal', 2],
      ['uv', 4]
    ]).get(name)
    if (!slot || args[1].type !== 'attribute' || args[1].step !== (slot === 4 ? 2 : 3))
      throw new Error('Give position and normal three components, uv two. Use a Float32BufferAttribute.')
    set(slot)
    data[name] = args[1].items3
    return geometry
  }
  if (key === 'setIndex' && args.length === 1) {
    set(8)
    data.indices = values(args[0])
    return geometry
  }
  if (key === 'computeVertexNormals' && !args.length) {
    set(16)
    return missing
  }
}
function compile(data) {
  const { position, uv, normal } = data
  if (!position || (uv && uv.length !== position.length) || (normal && normal.length !== position.length))
    throw new Error('Include position and use the same vertex count for all BufferGeometry attributes.')
  const indices = data.indices ?? position.map((_, i) => i)
  if (indices.length % 3 || indices.some((i) => !Number.isInteger(i) || i < 0 || i >= position.length))
    throw new Error('Use triangle indices in range, in groups of three.')
  const faces = [],
    normals = position.map(() => [0, 0, 0])
  for (let i = 0; i < indices.length; i += 3) {
    const face = indices.slice(i, i + 3)
    faces.push(face)
    const [a, b, c] = face.map((i) => position[i])
    const [x, y, z] = b.map((v, k) => v - a[k]),
      [r, s, t] = c.map((v, k) => v - a[k])
    const cross = [y * t - z * s, z * r - x * t, x * s - y * r]
    for (const j of face) for (let k = 0; k < 3; k++) normals[j][k] += cross[k]
  }
  const vertices = position.map((point, i) => {
    const dir = normal && !(data.mask & 16) ? normal[i] : normals[i]
    const len = Math.hypot(...dir) || 1
    return [...point, ...dir.map((x) => x / len), ...(uv?.[i] ?? [0, 0])]
  })
  return { vertices, faces }
}
export function bindBuffer(m, geometry) {
  const data = geometry.definition
  data.stream ??= geometryData(m, 'custom/' + geometry.code, () => compile(data))
  m.emit(`check(${data.status}==${data.mask},L"Missing BufferGeometry setup");
    ${geometry.code}=(T3Geometry){${data.stream},{1,1,1}};`)
}
