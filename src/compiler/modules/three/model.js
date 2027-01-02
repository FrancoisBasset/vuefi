// Static glTF 2.0 subset. Validate buffer ranges and indices on the host.
// Firmware receives bounded, indexed geometry, never a scene parser.
import { localBytes } from '../resolve.js'
import { constant, record, missing } from '../values.js'
import { geometryData } from './geometry.js'
import { instance, makeNode, material } from './objects.js'

function requireModel(ok, reason) {
  if (!ok) throw new Error('Invalid or unsupported glTF. ' + reason)
}
const integer = (n) => Number.isSafeInteger(n) && n >= 0
function at(list, index) {
  requireModel(
    Array.isArray(list) && integer(index) && list[index],
    'Check the scene, mesh and accessor indices.'
  )
  return list[index]
}
function values(a, n) {
  requireModel(
    Array.isArray(a) && a.length === n && a.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e8),
    'Use finite vectors of ' + n + ' components.'
  )
  return a
}
function unpack(bytes) {
  let binary
  if (bytes.length > 12 && bytes.readUInt32LE(0) === 0x46546c67) {
    requireModel(
      bytes.readUInt32LE(4) === 2 && bytes.readUInt32LE(8) === bytes.length,
      'Expected a GLB 2.0 file.'
    )
    let offset = 12
    function chunk(type) {
      requireModel(
        offset + 8 <= bytes.length && bytes.readUInt32LE(offset + 4) === type,
        'Check the GLB chunk headers.'
      )
      const size = bytes.readUInt32LE(offset)
      offset += 8
      requireModel(size % 4 === 0 && offset + size <= bytes.length, 'Check the GLB chunk lengths.')
      const part = bytes.subarray(offset, offset + size)
      offset += size
      return part
    }
    const manifest = chunk(0x4e4f534a)
    binary = chunk(0x004e4942)
    requireModel(bytes.length === offset, 'Keep only JSON and BIN chunks.')
    bytes = manifest
  }
  let doc
  try {
    doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new Error('Invalid glTF JSON.')
  }
  requireModel(
    doc?.asset?.version === '2.0' && doc.buffers?.length === 1,
    'Use glTF 2.0 with one embedded buffer.'
  )
  requireModel(
    !doc.extensionsRequired?.length && !doc.animations?.length && !doc.skins?.length,
    'Use static models without required extensions, skins or animation.'
  )
  const [buffer] = doc.buffers
  if (!binary) {
    const data = /^data:application\/(?:octet-stream|gltf-buffer);base64,([A-Za-z0-9+/]+={0,2})$/.exec(
      buffer.uri
    )
    requireModel(data, 'Embed the .bin file as base64 or use GLB.')
    binary = Buffer.from(data[1], 'base64')
  }
  requireModel(
    integer(buffer.byteLength) && buffer.byteLength <= binary.length && binary.length - buffer.byteLength < 4,
    'Check the embedded buffer length.'
  )
  return { doc, binary: binary.subarray(0, buffer.byteLength) }
}
function openAccessor({ doc, binary }, index, type) {
  const a = at(doc.accessors, index)
  requireModel(
    !a.sparse &&
      a.type === type &&
      integer(a.count) &&
      a.count > 0 &&
      a.count <= (type === 'SCALAR' ? 24576 : 4096),
    'Check vertex counts, attribute types or sparse data.'
  )
  const view = at(doc.bufferViews, a.bufferView)
  const size = type === 'SCALAR' ? 1 : type === 'VEC2' ? 2 : 3
  const width = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[a.componentType]
  requireModel(
    view.buffer === 0 &&
      integer(a.componentType) &&
      width &&
      (type === 'SCALAR' ? a.componentType !== 5126 : a.componentType === 5126),
    'Use float vertex attributes and unsigned integer indices.'
  )
  const base = view.byteOffset ?? 0,
    off = a.byteOffset ?? 0,
    stride = view.byteStride ?? size * width
  requireModel(
    [base, off, stride, view.byteLength].every(integer) &&
      base + view.byteLength <= binary.length &&
      stride >= size * width &&
      stride <= 252 &&
      stride % width === 0 &&
      (base + off) % width === 0 &&
      off + (a.count - 1) * stride + size * width <= view.byteLength,
    'Buffer range or stride is out of bounds.'
  )
  return Array.from({ length: a.count }, (_, i) => {
    const start = base + off + i * stride
    if (type === 'SCALAR') return binary.readUIntLE(start, width)
    return values(
      Array.from({ length: size }, (_, k) => binary.readFloatLE(start + k * 4)),
      size
    )
  })
}
function meshData(data, p) {
  requireModel(
    (p.mode ?? 4) === 4 && !p.targets && !p.extensions,
    'Use uncompressed triangle primitives without morph targets.'
  )
  const a = p.attributes
  requireModel(
    a && Object.keys(a).every((k) => ['POSITION', 'NORMAL', 'TEXCOORD_0'].includes(k)),
    'Use POSITION, NORMAL and TEXCOORD_0 attributes.'
  )
  const positions = openAccessor(data, a.POSITION, 'VEC3')
  const normals = a.NORMAL !== undefined ? openAccessor(data, a.NORMAL, 'VEC3') : null
  const texture = a.TEXCOORD_0 !== undefined ? openAccessor(data, a.TEXCOORD_0, 'VEC2') : null
  const indices =
    p.indices === undefined ? positions.map((_, i) => i) : openAccessor(data, p.indices, 'SCALAR')
  requireModel(
    (!normals || normals.length === positions.length) &&
      (!texture || texture.length === positions.length) &&
      indices.length % 3 === 0 &&
      indices.every((i) => i < positions.length),
    'Check the triangle index range and attribute counts.'
  )
  const faces = [],
    vertices = []
  if (normals)
    for (const [i, point] of positions.entries())
      vertices.push([...point, ...normals[i], ...(texture?.[i] ?? [0, 0])])
  else
    requireModel(indices.length <= 4096, 'Include NORMAL attributes for more than 4096 unindexed vertices.')
  for (let i = 0; i < indices.length; i += 3) {
    const face = indices.slice(i, i + 3)
    if (normals) {
      faces.push(face)
      continue
    }
    const [a, b, c] = face.map((i) => positions[i])
    const [x, y, z] = b.map((v, k) => v - a[k]),
      [r, s, t] = c.map((v, k) => v - a[k])
    const normal = [y * t - z * s, z * r - x * t, x * s - y * r]
    const len = Math.hypot(...normal) || 1
    for (const j of face)
      vertices.push([...positions[j], ...normal.map((v) => v / len), ...(texture?.[j] ?? [0, 0])])
    faces.push([i, i + 1, i + 2])
  }
  return { vertices, faces }
}
function surface(m, doc, index) {
  const mat = index === undefined ? {} : at(doc.materials, index)
  const pbr = mat.pbrMetallicRoughness ?? {}
  requireModel(
    !mat.extensions &&
      !mat.normalTexture &&
      !mat.emissiveTexture &&
      !mat.occlusionTexture &&
      !pbr.baseColorTexture &&
      !pbr.metallicRoughnessTexture &&
      ['BLEND', 'OPAQUE'].includes(mat.alphaMode ?? 'OPAQUE'),
    'Use solid baseColorFactor materials, OPAQUE or BLEND. PBR textures are unsupported.'
  )
  const color = values(pbr.baseColorFactor ?? [1, 1, 1, 1], 4)
  requireModel(
    color.every((c) => c >= 0 && c <= 1),
    'Use color components between 0 and 1.'
  )
  const rgb = color
    .slice(0, 3)
    .reduce(
      (c, v) => c * 256 + Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)),
      0
    )
  return material(
    m,
    'MeshLambertMaterial',
    record(
      new Map([
        ['color', constant(rgb)],
        ['opacity', constant(color[3])],
        ['transparent', constant(mat.alphaMode === 'BLEND')],
        ['side', constant(mat.doubleSided ? 2 : 0)]
      ])
    )
  )
}

export function loadModel(m, args, n) {
  const [file, callback] = args
  if (
    args.length !== 2 ||
    !file.known ||
    typeof file.value !== 'string' ||
    !/^\.{1,2}\/.+\.(gltf|glb)$/.test(file.value) ||
    callback.type !== 'function'
  )
    throw new Error('Use loader.load("./model.gltf", model => scene.add(model.scene)).')
  const path = m.ctx.source.resolve(file.value, n, '')
  m.build.dependencies.add(path)
  const data = unpack(localBytes(path)),
    { doc } = data
  const visited = new Set()
  let draws = 0
  function group(parent, list, depth) {
    requireModel(depth <= 24 && Array.isArray(list), 'Keep scene depth below 24.')
    for (const key of list) {
      requireModel(!visited.has(key) && visited.size < 256, 'Use up to 256 distinct nodes, without cycles.')
      visited.add(key)
      const node = at(doc.nodes, key)
      requireModel(
        !node.matrix && !node.extensions && node.camera === undefined && node.skin === undefined,
        'Use only translation, quaternion rotation and scale on nodes.'
      )
      const g = makeNode(m, 'Group', []),
        id = g.code
      m.emit('t3_attach(&' + parent.code + ',&' + id + ');')
      for (const [field, target, length] of [
        ['translation', 'position', 3],
        ['scale', 'scale', 3],
        ['rotation', 'quaternion', 4]
      ]) {
        if (!node[field]) continue
        const vec = values(node[field], length)
        m.emit(id + '.' + target + '=(T3Vector){' + vec.join(',') + '};')
        if (field === 'rotation') m.emit(id + '.orient=1;')
      }
      if (node.mesh !== undefined) {
        const mesh = at(doc.meshes, node.mesh)
        requireModel(Array.isArray(mesh.primitives) && mesh.primitives.length, 'Include triangle primitives.')
        for (const [i, primitive] of mesh.primitives.entries()) {
          requireModel(++draws <= 128, 'Use up to 128 primitives per scene.')
          const key = path + '#' + node.mesh + ':' + i
          const stream = geometryData(m, key, () => meshData(data, primitive))
          const geom = instance(m, 'T3Geometry', 'BufferGeometry', '(T3Geometry){' + stream + ',{1,1,1}}', {
            geometry: true
          })
          const child = makeNode(m, 'Mesh', [geom, surface(m, doc, primitive.material)])
          m.emit('t3_attach(&' + id + ',&' + child.code + ');')
        }
      }
      if (node.children) group(g, node.children, depth + 1)
    }
  }
  const scene = makeNode(m, 'Group', [])
  group(scene, at(doc.scenes, doc.scene ?? 0).nodes, 0)
  requireModel(draws > 0, 'No meshes in the default scene.')
  m.call(callback, [record(new Map([['scene', scene]]))], n)
  return missing
}
