// Static path parsing and tessellation run on the build host.
// SVG elliptical endpoint conversion follows the algorithm in SVG 2,
// https://www.w3.org/TR/SVG2/implnote.html#ArcConversionEndpointToCenter
const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/
export function numericList(text, fail) {
  const values = []
  let rest = text.trim()
  while (rest) {
    const token = number.exec(rest)
    if (!token || Math.abs(Number(token[0])) > 1000000 || values.length >= 4096)
      fail('Invalid or oversized list of SVG coordinates.')
    values.push(Number(token[0]))
    rest = rest.slice(token[0].length).replace(/^[,\s]+/, '')
  }
  return values
}

function arc(x, y, rx, ry, degrees, large, sweep, X, Y, emit) {
  if (x === X && y === Y) return
  if (!rx || !ry) {
    emit(X, Y)
    return
  }
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  const phi = (degrees * Math.PI) / 180,
    c = Math.cos(phi),
    s = Math.sin(phi)
  const u = (c * (x - X) + s * (y - Y)) / 2,
    v = (c * (y - Y) - s * (x - X)) / 2
  const factor = Math.max(1, Math.hypot(u / rx, v / ry))
  rx *= factor
  ry *= factor
  const a = u / rx,
    b = v / ry
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 / (a * a + b * b) - 1))
  const cx = k * b,
    cy = -k * a
  const ox = (x + X) / 2 + c * rx * cx - s * ry * cy,
    oy = (y + Y) / 2 + s * rx * cx + c * ry * cy
  const start = Math.atan2(b - cy, a - cx)
  let delta = Math.atan2(-b - cy, -a - cx) - start
  if (!sweep && delta > 0) delta -= 2 * Math.PI
  if (sweep && delta < 0) delta += 2 * Math.PI
  const count = Math.max(2, Math.min(256, Math.ceil(Math.abs(delta) * Math.sqrt(rx + ry))))
  for (let i = 1; i < count; i++) {
    const t = start + (delta * i) / count,
      dx = rx * Math.cos(t),
      dy = ry * Math.sin(t)
    emit(ox + c * dx - s * dy, oy + s * dx + c * dy)
  }
  emit(X, Y)
}

export function pathPoints(data, fail) {
  let rest = data.trim(),
    cmd = '',
    previous = '',
    x = 0,
    y = 0,
    startX = 0,
    startY = 0,
    lastX = 0,
    lastY = 0
  const points = []
  function eat(n) {
    rest = rest.slice(n).replace(/^[,\s]+/, '')
  }
  function read(flag = false) {
    const token = (flag ? /^[01]/ : number).exec(rest)
    if (!token || Math.abs(Number(token[0])) > 1000000)
      fail('Expected SVG coordinates near "' + rest.slice(0, 20) + '".')
    eat(token[0].length)
    return Number(token[0])
  }
  function emit(X, Y, move = 0) {
    if (!(Math.abs(X) <= 1000000 && Math.abs(Y) <= 1000000) || points.length >= 2048)
      fail('Path too large. Keep coordinates within ±1000000 and at most 2048 tessellated points per shape.')
    points.push([X, Y, move])
  }
  if (!/^[Mm]/.test(rest)) fail('Start an SVG path with M or m.')
  while (rest) {
    if (/^[a-z]/i.test(rest)) {
      cmd = rest[0]
      eat(1)
    }
    if (!cmd) fail('Missing SVG path command.')
    const code = cmd.toUpperCase(),
      dx = cmd === code ? 0 : x,
      dy = cmd === code ? 0 : y
    const X = () => read() + dx,
      Y = () => read() + dy
    if (code === 'M') {
      startX = X()
      startY = Y()
      emit(startX, startY, 1)
      cmd = cmd === 'M' ? 'L' : 'l'
    } else if (code === 'L') emit(X(), Y())
    else if (code === 'V') emit(x, Y())
    else if (code === 'H') emit(X(), y)
    else if (code === 'Z') {
      emit(startX, startY)
      points.at(-1).push(1)
      cmd = ''
    } else if (code === 'A') arc(x, y, read(), read(), read(), read(true), read(true), X(), Y(), emit)
    else if (['C', 'S', 'T', 'Q'].includes(code)) {
      const cubic = code === 'C' || code === 'S'
      const smooth = code === 'S' || code === 'T'
      const reflect = smooth && (cubic ? ['C', 'S'] : ['Q', 'T']).includes(previous)
      const ax = smooth ? (reflect ? 2 * x - lastX : x) : X(),
        ay = smooth ? (reflect ? 2 * y - lastY : y) : Y()
      const bx = cubic ? X() : ax,
        by = cubic ? Y() : ay,
        ex = X(),
        ey = Y()
      const len = Math.hypot(ax - x, ay - y) + Math.hypot(bx - ax, by - ay) + Math.hypot(ex - bx, ey - by)
      const count = Math.max(4, Math.min(128, Math.ceil(1.8 * Math.sqrt(len))))
      for (let j = 1; j <= count; j++) {
        const t = j / count,
          u = 1 - t
        const point = (start, a, b, end) =>
          cubic
            ? u * u * u * start + 3 * u * u * t * a + 3 * u * t * t * b + t * t * t * end
            : u * u * start + 2 * u * t * a + t * t * end
        emit(point(x, ax, bx, ex), point(y, ay, by, ey))
      }
      lastX = bx
      lastY = by
    } else fail('Unknown SVG command ' + cmd + '.')
    ;[x, y] = points.at(-1)
    previous = code
  }
  return points
}
