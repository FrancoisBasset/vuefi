import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import * as THREE from 'three'
import { PNG } from 'pngjs'
import { compile } from '../src/compiler/index.js'
import { preview, example } from './support.js'
import { project, app } from './module-support.js'

const canvas = '<canvas id="scene" ref="screen" width="160" height="160" />'
const core = `
    import * as THREE from 'three'
    const screen=ref(null)
    const scene=new THREE.Scene()
    const renderer=new THREE.WebGLRenderer({canvas:screen.value})
    const camera=new THREE.OrthographicCamera(-1,1,1,-1,0.1,10)
`
const sample = (ui, x = 80, y = 80, width = 400) => {
  const box = ui.id('scene')
  return ui.rgb[(box.y + y) * width + box.x + x]
}

test('vector, Euler, quaternion and matrix math agree with the installed Three reference', async (t) => {
  const dir = await project(
    t,
    `
    import { Vector2, Vector3, Quaternion, Euler, Matrix4, MathUtils, Color } from 'three'
    const point=new Vector3(3,4,0)
    const axis=new Vector3(0,0,1)
    const q=new Quaternion().setFromEuler(new Euler(0.13,-0.26,0.47))
    const offset=new Matrix4().makeTranslation(1,2,3)
    const transform=new Matrix4().makeRotationFromQuaternion(q).premultiply(offset)
    const a=point.clone().applyQuaternion(q).multiplyScalar(1000)
    const b=point.clone().applyMatrix4(transform).multiplyScalar(1000)
    const c=new Vector2(3,4)
    const shade=new Color('#de7')
    const r=MathUtils.clamp(113,0,100)
  `,
    `<p>{{a.x}} {{a.y}} {{a.z}}</p><p>{{b.x}} {{b.y}} {{b.z}}</p><p>{{point.dot(axis)}} {{point.length()}} {{c.lengthSq()}} {{r}}</p><p>{{shade.getHexString()}}</p>`
  )
  const ui = await preview(dir)
  const point = new THREE.Vector3(3, 4, 0)
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.13, -0.26, 0.47))
  const transform = new THREE.Matrix4()
    .makeRotationFromQuaternion(q)
    .premultiply(new THREE.Matrix4().makeTranslation(1, 2, 3))
  const round = (v) => v.multiplyScalar(1000).toArray().map(Math.trunc).join(' ')
  assert.deepEqual(ui.texts(), [
    round(point.clone().applyQuaternion(q)),
    round(point.clone().applyMatrix4(transform)),
    '0 5 25 100',
    'ddee77'
  ])
})

test('depth, camera clipping, parenting, visibility, color and transparency change real pixels', async (t) => {
  const dir = await project(
    t,
    core +
      `
    const nearMat=new THREE.MeshBasicMaterial({color:0xff0000})
    const near=new THREE.Mesh(new THREE.PlaneGeometry(1,1),nearMat)
    const far=new THREE.Mesh(new THREE.PlaneGeometry(1.6,1.6),new THREE.MeshBasicMaterial({color:0x0000ff}))
    const group=new THREE.Group()
    function redraw(){ renderer.render(scene,camera) }
    onMounted(()=>{
      camera.position.z=3
      near.position.z=1
      group.add(near)
      scene.add(group,far)
      renderer.setClearColor(0x282828)
      redraw()
    })
    function flip(){
      nearMat.transparent=true
      nearMat.opacity=0.5
      redraw()
    }
    function slide(){
      nearMat.transparent=false
      near.material.color.setHex(0x00ff00)
      group.position.x=0.75
      redraw()
    }
    function clip(){camera.near=2.5;camera.updateProjectionMatrix();redraw()}
    function hide(){far.visible=false;redraw()}
  `,
    canvas +
      `<button id="flip" @click="flip">Alpha</button><button id="slide" @click="slide">Slide</button>
    <button id="clip" @click="clip">Clip</button><button id="hide" @click="hide">Hide</button>`
  )
  const ui = await preview(dir, 400, 480)
  assert.equal(sample(ui), 0xff0000)
  assert.equal(sample(ui, 20), 0x0000ff)
  assert.equal(sample(ui, 1), 0x282828)
  ui.tap('flip')
  assert.equal(sample(ui), 0x80007f)
  ui.tap('slide')
  assert.equal(sample(ui), 0x0000ff)
  assert.equal(sample(ui, 120), 0x00ff00)
  ui.tap('clip')
  assert.equal(sample(ui, 120), 0x0000ff)
  ui.tap('hide')
  assert.equal(sample(ui, 120), 0x282828)
})

test('local PNG texture orientation and optional supersampling on transparent edges', async (t) => {
  const png = new PNG({ width: 2, height: 2 })
  const palette = [0xff0000, 0x00ff00, 0x0000ff, 0xffff00]
  palette.forEach((v, i) => png.data.writeUInt32BE(v * 256 + 255, i * 4))
  const dir = await project(
    t,
    core.replace('canvas:screen.value', 'canvas:screen.value,antialias:true,alpha:true') +
      `
    const map=new THREE.TextureLoader().load('./pixels.png')
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(1.5,1.5),new THREE.MeshBasicMaterial({map}))
    onMounted(()=>{
      scene.add(mesh)
      camera.position.z=2
      renderer.render(scene,camera)
    })
    function tilt(){
      mesh.rotation.z=0.35
      renderer.render(scene,camera)
    }
  `,
    canvas + '<button id="tilt" @click="tilt">Tilt</button>',
    { 'pixels.png': PNG.sync.write(png) }
  )
  const ui = await preview(dir, 400, 400)
  const colors = () => [sample(ui, 42, 42), sample(ui, 119, 42), sample(ui, 42, 119), sample(ui, 119, 119)]
  assert.deepEqual(colors(), palette)
  ui.tap('tilt')
  const border = new Set()
  for (let y = 0; y < 160; y++) for (let x = 0; x < 160; x++) border.add(sample(ui, x, y))
  assert.ok(border.size > 9)
})

test('recursive requestAnimationFrame in onMounted rotates a mesh with stable storage and stops on click', async (t) => {
  const dir = await project(
    t,
    `
    import * as THREE from 'three'
    const screen=ref(null)
    const ticks=ref(0)
    const token=ref(0)
    onMounted(()=>{
      const camera=new THREE.PerspectiveCamera(54,1,0.1,100)
      camera.position.z=3
      const renderer=new THREE.WebGLRenderer({canvas:screen.value})
      renderer.setSize(160,160)
      const scene=new THREE.Scene()
      const box=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshNormalMaterial())
      scene.add(box)
      function draw(){
        box.rotation.y+=0.04
        box.rotation.x+=0.01
        renderer.render(scene,camera)
        token.value=requestAnimationFrame(draw)
        ticks.value++
      }
      draw()
    })
  `,
    canvas + '<p>{{ticks}}</p><button id="stop" @click="cancelAnimationFrame(token)">Stop</button>'
  )
  const ui = await preview(dir, 400, 400)
  const before = ui.rgb.slice()
  const bytes = ui.app.memory.buffer.byteLength
  assert.ok(ui.find('1'))
  for (let i = 0; i < 200; i++) ui.app.advance(16)
  assert.ok(ui.find('201'))
  assert.ok(ui.rgb.filter((p, i) => p !== before[i]).length > 1400)
  assert.equal(ui.app.memory.buffer.byteLength, bytes)
  ui.tap('stop')
  for (let i = 0; i < 5; i++) ui.app.advance(16)
  assert.ok(ui.find('201'))
  assert.equal(ui.fault(), '')
  ui.app.unmount()
})

test('both glTF and GLB are compiled into the same bounded mesh data and rendered offline', async (t) => {
  const original = await fs.readFile(path.join(example('three'), 'crystal.gltf'))
  const doc = JSON.parse(original)
  const bin = Buffer.from(doc.buffers[0].uri.split(',')[1], 'base64')
  delete doc.buffers[0].uri
  const pack = (type, data, pad) => {
    const part = Buffer.alloc(8 + Math.ceil(data.length / 4) * 4, pad)
    part.writeUInt32LE(part.length - 8)
    part.writeUInt32LE(type, 4)
    data.copy(part, 8)
    return part
  }
  const bytes = Buffer.concat([
    Buffer.alloc(12),
    pack(0x4e4f534a, Buffer.from(JSON.stringify(doc)), 32),
    pack(0x004e4942, bin, 0)
  ])
  bytes.write('glTF')
  bytes.writeUInt32LE(2, 4)
  bytes.writeUInt32LE(bytes.length, 8)
  const head =
    core +
    `
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
    const loader=new GLTFLoader()
    onMounted(()=>{
      camera.position.z=3
      scene.add(new THREE.AmbientLight(0xffffff,0.9))
      loader.load('./stone.glb', model => scene.add(model.scene))
      renderer.render(scene,camera)
    })`
  const dir = await project(t, head, canvas, { 'stone.glb': bytes, 'stone.gltf': original })
  const glb = compile(dir)
  assert.ok(glb.files.includes(path.join(dir, 'stone.glb')))
  assert.ok(glb.modules.some((unit) => unit.source.endsWith('/GLTFLoader.js') && unit.adapter === 'three'))
  const first = await preview(dir, 400, 400)
  assert.notEqual(sample(first), 0)
  await fs.writeFile(path.join(dir, 'App.vue'), app(head.replace('stone.glb', 'stone.gltf'), canvas))
  const second = await preview(dir, 400, 400)
  assert.deepEqual(first.rgb, second.rgb)
  for (const modify of [
    (d) => {
      d.bufferViews[0].byteLength = 4
    },
    (d) => {
      d.buffers[0].uri = 'file:///abc'
    },
    (d) => {
      d.nodes[0].children = [0]
    },
    (d) => {
      d.accessors[0].count = 5000000
    },
    (d) => {
      d.animations = [{}]
    },
    (d) => {
      d.meshes[0].primitives[0].mode = 1
    }
  ]) {
    const changed = JSON.parse(original)
    modify(changed)
    await fs.writeFile(path.join(dir, 'stone.gltf'), JSON.stringify(changed))
    assert.throws(() => compile(dir), /unsupported glTF/)
  }
})

test('unsupported Three features report a source location before C compilation', async (t) => {
  const dir = await project(t, '', '<p/>')
  for (const [code, reason] of [
    ['const shader=new THREE.ShaderMaterial()', 'ShaderMaterial'],
    ['const camera2=new THREE.OrthographicCamera(); camera2.nothing()', 'nothing'],
    ['const m=new THREE.MeshBasicMaterial({fog:true})', 'fog'],
    ['renderer.setSize(300,600)', 'setSize'],
    ['const mat=new THREE.MeshBasicMaterial({color:"not a color"})', 'RGB'],
    ['const shape=new THREE.SphereGeometry(3,256,256)', 'segment'],
    ['const x=new THREE.TextureLoader().load("https://example.org/a.png")', 'local'],
    ['const tex=new THREE.WebGLRenderTarget(60,40)', 'WebGLRenderTarget']
  ]) {
    await fs.writeFile(path.join(dir, 'App.vue'), app(core + code, canvas))
    assert.throws(
      () => compile(dir),
      (e) => {
        assert.match(e.message, /App\.vue:\d+:\d+/)
        assert.match(e.message, new RegExp(reason, 'i'))
        return true
      }
    )
  }
})

test('animation requests are one-shot and page exit releases scheduled work', async (t) => {
  const dir = await project(
    t,
    `const router=useRouter()`,
    '<RouterView /><button id="leave" @click="router.push(\'/away\')">Leave</button><button id="back" @click="router.back()">Back</button>',
    {
      'pages/index.vue': app(
        core +
          `
      const step=ref(0)
      function frame(){ step.value++;renderer.render(scene,camera);requestAnimationFrame(frame) }
      onMounted(()=>{ camera.position.z=3;requestAnimationFrame(frame) })
    `,
        canvas + '<p>Step {{step}}</p>'
      ),
      'pages/away.vue': app(
        'const tick=ref(0);onMounted(()=>requestAnimationFrame(()=>tick.value++))',
        '<p>Away {{tick}}</p>'
      )
    }
  )
  const ui = await preview(dir)
  for (let i = 0; i < 4; i++) {
    ui.app.advance(16)
    assert.ok(ui.find('Step 1'))
    ui.tap('leave')
    ui.app.advance(16)
    ui.app.advance(16)
    assert.ok(ui.find('Away 1'))
    ui.tap('back')
    assert.ok(ui.find('Step 0'))
  }
})

test('static BufferGeometry accepts typed attributes, validates indices and clips a crossing triangle', async (t) => {
  const head =
    core +
    `
    const geometry=new THREE.BufferGeometry()
    const vertices=new Float32Array([-1.5,-0.75,0,1.5,-0.75,0,0,1.5,0])
    geometry.setAttribute('position',new THREE.BufferAttribute(vertices,3))
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,0.5,1],2))
    geometry.setIndex([0,1,2])
    geometry.computeVertexNormals()
    const material=new THREE.MeshLambertMaterial({color:0x42b883})
    const part=new THREE.Mesh(geometry,material)
    onMounted(()=>{
      camera.position.z=3
      const light=new THREE.DirectionalLight()
      light.position.set(0,0,1)
      scene.add(part,light)
      renderer.render(scene,camera)
    })
  `
  const dir = await project(t, head, canvas)
  const ui = await preview(dir, 400, 400)
  for (const [x, y] of [
    [80, 80],
    [0, 130],
    [159, 130],
    [80, 0]
  ])
    assert.equal(sample(ui, x, y), 0x42b883)
  assert.equal(sample(ui, 10, 10), 0)
  for (const [invalid, error] of [
    [head.replace('setIndex([0,1,2])', 'setIndex([0,1,3])'), /indices in range/],
    [head.replace('[0,0,1,0,0.5,1]', '[0,0]'), /vertex count/],
    [head.replace('vertices,3', 'vertices,2'), /components|divisible/],
    [head.replace('new THREE.Mesh(geometry', 'new THREE.Mesh(new THREE.BufferGeometry()'), /Include position/]
  ]) {
    await fs.writeFile(path.join(dir, 'App.vue'), app(invalid, canvas))
    assert.throws(() => compile(dir), error)
  }
})

test('setAnimationLoop replaces a renderer callback, supplies a timestamp and can stop from inside', async (t) => {
  const dir = await project(
    t,
    core +
      `
    const ticks=ref(0)
    const time=ref(0)
    function animate(ms){
      ticks.value++
      time.value=ms
      renderer.render(scene,camera)
      if(ticks.value === 2)renderer.setAnimationLoop(null)
    }
    renderer.setAnimationLoop(()=>ticks.value+=10)
    onMounted(()=>{
      camera.position.z=3
      renderer.setAnimationLoop(animate)
    })
    function restart(){
      renderer.setAnimationLoop(animate)
      renderer.setAnimationLoop(animate)
    }
  `,
    canvas +
      `<p>Frame {{ticks}} at {{time}}</p>
    <button id="restart" @click="restart">Restart</button>
    <button id="dispose" @click="renderer.dispose()">Dispose</button>`
  )
  const ui = await preview(dir, 400, 400)
  assert.ok(ui.find('Frame 0 at 0'))
  ui.app.advance(16)
  assert.ok(ui.find('Frame 1 at 16'))
  ui.app.advance(19)
  ui.app.advance(16)
  assert.ok(ui.find('Frame 2 at 35'))
  ui.tap('restart')
  ui.app.advance(16)
  assert.ok(ui.find('Frame 3 at 67'))
  ui.tap('dispose')
  ui.app.advance(16)
  ui.app.advance(16)
  assert.ok(ui.find('Frame 3 at 67'))
  assert.equal(ui.fault(), '')
})
