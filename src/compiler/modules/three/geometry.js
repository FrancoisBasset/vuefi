// Parameterised unit meshes. Reuse an indexed stream across instances and
// apply dimensions through the model matrix (including the normal matrix).
import { numeric, constant } from '../values.js'

function grid(w, h, point, skipNorth = false, skipSouth = false) {
  const vertices = [],
    faces = []
  for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) vertices.push(point(x / w, y / h))
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const a = y * (w + 1) + x,
        b = a + 1,
        c = a + w + 1,
        d = c + 1
      if (!skipNorth || y > 0) faces.push([a, b, c])
      if (!skipSouth || y + 1 < h) faces.push([b, d, c])
    }
  return { vertices, faces }
}
function planar(w, h) {
  return grid(w, h, (u, v) => [u - 0.5, v - 0.5, 0, 0, 0, 1, u, v])
}
function box() {
  const vertices = [],
    faces = []
  for (const [x, y, z, sign] of [
    [0, 1, 2, 1],
    [0, 1, 2, -1],
    [2, 1, 0, -1],
    [2, 1, 0, 1],
    [0, 2, 1, -1],
    [0, 2, 1, 1]
  ]) {
    const base = vertices.length
    const square = grid(1, 1, (u, v) => {
      const p = [0, 0, 0, 0, 0, 0, u, v],
        s = z === 2 ? sign : -sign
      p[x] = (u - 0.5) * s
      p[y] = v - 0.5
      p[z] = sign * 0.5
      p[z + 3] = sign
      return p
    })
    vertices.push(...square.vertices)
    faces.push(...square.faces.map((f) => f.map((i) => base + i)))
  }
  return { vertices, faces }
}
function sphere(w, h) {
  const result = grid(
    w,
    h,
    (u, v) => {
      const longitude = u * 2 * Math.PI,
        latitude = v * Math.PI
      const x = -Math.cos(longitude) * Math.sin(latitude),
        y = Math.cos(latitude),
        z = Math.sin(longitude) * Math.sin(latitude)
      return [x, y, z, x, y, z, u, 1 - v]
    },
    true,
    true
  )
  for (const f of result.faces) f.reverse()
  return result
}
// A circular tube swept around a circle or a (p, q) curve on a torus.
// The torus normal is perpendicular to the curve's tangent even at the
// seam. Their cross product completes a continuous orthonormal frame.
function torus(w, h, radius, tube, p, q) {
  return grid(w, h, (u, v) => {
    const theta = 2 * Math.PI * u,
      phi = 2 * Math.PI * v
    const x = Math.cos(p * theta),
      y = Math.sin(p * theta),
      c = Math.cos(q * theta),
      s = Math.sin(q * theta)
    const orbit = q ? radius * (1 + c / 2) : radius
    const center = [orbit * x, orbit * y, (radius * s) / 2]
    const a = (radius * q) / 2,
      b = p * orbit,
      length = Math.hypot(a, b)
    const n = [c * x, c * y, s]
    const binormal = [(a * y - b * s * x) / length, (-a * x - b * s * y) / length, (b * c) / length]
    const normal = n.map((k, i) => k * Math.cos(phi) + binormal[i] * Math.sin(phi))
    return [...center.map((k, i) => k + tube * normal[i]), ...normal, u, v]
  })
}
function cylinder(w, taper) {
  const vertices = [],
    faces = []
  const side = grid(w, 1, (u, v) => {
    const x = Math.sin(2 * Math.PI * u),
      z = Math.cos(2 * Math.PI * u)
    const s = taper ? 1 - v : 1,
      n = taper ? Math.SQRT1_2 : 1
    return [x * s, v - 0.5, z * s, x * n, taper ? n : 0, z * n, u, v]
  })
  vertices.push(...side.vertices)
  faces.push(...side.faces)
  for (const s of taper ? [-1] : [-1, 1]) {
    const center = vertices.length
    vertices.push([0, s * 0.5, 0, 0, s, 0, 0.5, 0.5])
    for (let i = 0; i < w; i++) {
      const x = Math.sin((s * i * 2 * Math.PI) / w),
        z = Math.cos((s * i * 2 * Math.PI) / w)
      vertices.push([x, s * 0.5, z, 0, s, 0, x * 0.5 + 0.5, z * 0.5 + 0.5])
      faces.push([center, center + 1 + i, center + 1 + ((i + 1) % w)])
    }
  }
  return { vertices, faces }
}
function detail(arg, base, minimum = 1) {
  const n = (arg ?? constant(base)).value
  if (!Number.isInteger(n) || n < minimum || n > 128)
    throw new Error('Use a constant segment count between ' + minimum + ' and 128.')
  return n
}
export function geometryData(m, key, create) {
  const b = m.build,
    cache = (b.meshes ??= new Map())
  if (cache.has(key)) return cache.get(key)
  const { vertices, faces } = create()
  if (!vertices.length || vertices.length > 4096 || !faces.length || faces.length > 8192)
    throw new Error('Use 1..4096 vertices and 1..8192 triangles per geometry.')
  if (
    vertices.some(
      (row) => row.length !== 8 || row.some((value) => !Number.isFinite(value) || Math.abs(value) > 1e8)
    ) ||
    faces.some((f) => f.length !== 3 || f.some((i) => !Number.isInteger(i) || i < 0 || i >= vertices.length))
  )
    throw new Error('Invalid 3D coordinates or geometry index.')
  b.vectorBytes += vertices.length * 32 + faces.length * 6
  if (b.vectorBytes > 32 * 1024 * 1024) throw new Error('The combined drawing buffers exceed 32 MiB.')
  const id = m.id()
  const points = vertices.map((v) => '{' + v.map((x) => Math.fround(x)).join(',') + '}').join(',\n')
  const indexes = faces.map((v) => '{' + v.join(',') + '}').join(',')
  b.globals.push(
    `static const T3Vertex ${id}v[]={\n${points}\n};\nstatic const T3Face ${id}f[]={${indexes}};`
  )
  const data = `${id}v,${id}f,${vertices.length},${faces.length}`
  cache.set(key, data)
  return data
}
export function shape(m, name, args) {
  let data, scale
  const size = (i) => numeric(args[i] ?? constant(1))
  if (name === 'BoxGeometry' && args.length <= 3) {
    data = geometryData(m, 'box', box)
    scale = [size(0), size(1), size(2)]
  } else if (name === 'PlaneGeometry' && args.length <= 4) {
    const w = detail(args[2], 1),
      h = detail(args[3], 1)
    data = geometryData(m, `plane/${w}/${h}`, () => planar(w, h))
    scale = [size(0), size(1), 1]
  } else if (name === 'SphereGeometry' && args.length <= 3) {
    const w = detail(args[1], 32, 3),
      h = detail(args[2], 16, 2)
    data = geometryData(m, `sphere/${w}/${h}`, () => sphere(w, h))
    scale = Array(3).fill(size(0))
  } else if (
    (name === 'TorusGeometry' && args.length <= 4) ||
    (name === 'TorusKnotGeometry' && args.length <= 6)
  ) {
    const knot = name === 'TorusKnotGeometry'
    const radius = (args[0] ?? constant(1)).value,
      tube = (args[1] ?? constant(0.4)).value
    if (!Number.isFinite(radius) || !Number.isFinite(tube) || tube <= 0 || radius <= tube)
      throw new Error('Use two positive literal radii, with the tube smaller than the torus.')
    const w = detail(args[knot ? 2 : 3], knot ? 64 : 48, 3),
      h = detail(args[knot ? 3 : 2], knot ? 8 : 12, 3)
    const p = knot ? detail(args[4], 2) : 1,
      q = knot ? detail(args[5], 3) : 0
    const spec = [w, h, radius, tube, p, q]
    data = geometryData(m, 'tube/' + spec.join('/'), () => torus(...spec))
    scale = [1, 1, 1]
  } else if (name === 'CircleGeometry' && args.length <= 2) {
    const w = detail(args[1], 32, 3)
    data = geometryData(m, 'circle/' + w, () =>
      grid(
        w,
        1,
        (u, v) => {
          const t = -2 * Math.PI * u,
            x = v * Math.cos(t),
            y = v * Math.sin(t)
          return [x, y, 0, 0, 0, 1, 0.5 + 0.5 * x, 0.5 + 0.5 * y]
        },
        true
      )
    )
    scale = [size(0), size(0), 1]
  } else if (name === 'RingGeometry' && args.length <= 3) {
    const inner = (args[0] ?? constant(0.5)).value,
      outer = (args[1] ?? constant(1)).value,
      w = detail(args[2], 32, 3)
    if (!(Number.isFinite(inner) && Number.isFinite(outer) && inner >= 0 && outer > inner))
      throw new Error('Use increasing literal radii for a ring.')
    data = geometryData(m, 'ring/' + inner + '/' + outer + '/' + w, () =>
      grid(w, 1, (u, v) => {
        const t = -2 * Math.PI * u,
          r = inner + (outer - inner) * v
        return [r * Math.cos(t), r * Math.sin(t), 0, 0, 0, 1, u, v]
      })
    )
    scale = [1, 1, 1]
  } else if (name === 'ConeGeometry' && args.length <= 3) {
    const w = detail(args[2], 32, 3)
    data = geometryData(m, 'cone/' + w, () => cylinder(w, true))
    scale = [size(0), size(1), size(0)]
  } else if (name === 'CylinderGeometry' && args.length <= 4 && size(0) === size(1)) {
    const w = detail(args[3], 32, 3)
    data = geometryData(m, 'cylinder/' + w, () => cylinder(w, false))
    scale = [size(0), size(2), size(0)]
  } else throw new Error('Unsupported THREE.' + name + ' geometry or segment options.')
  return `(T3Geometry){${data},{${scale.join(',')}}}`
}
