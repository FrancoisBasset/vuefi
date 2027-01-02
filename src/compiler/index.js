import { runScheduledFrames } from './lifecycle.js'
import { Modules, compileWithCDN } from './modules/graph.js'
import { networkConfig, readConfig } from './network.js'
import { geometryProgram } from './lengths.js'
import fs from 'node:fs'
import path from 'node:path'
import { projectFile, readComponent } from './source.js'
import { isOutlet, records } from './router/records.js'
import { publicRoutes, routeProgram } from './router/program.js'
import { guardProgram } from './router/guards.js'
import { prepareDocument } from './metadata.js'
import { collectUtilities, nativeStyles } from './tailwind/index.js'
import { utilities, utilitiesSync } from './tailwind/engine.js'
import { defaultFont } from './styles.js'
import { instantiate } from './template.js'
import { relationFlags } from './selectors.js'
import { motionKeys } from './motion.js'
import { fonts } from './font.js'
import { maxEdge, maxFps, maxPixels, timeLimit } from '../media/profile.js'

// Pick one text ABI before allocating refs, records or watcher snapshots.
// Larger edit buffers cost nothing in applications without long textareas.
function textCapacity(build, entry) {
  const files = new Set([entry])
  let limit = 255
  for (const file of files) {
    const source = build.load(file)
    if (
      /\bfetch\s*\(/.test(source.script) ||
      /https?:\/\//i.test(source.style?.source ?? '') ||
      /<(?:img|video|audio)\b[^>]*(?:(?:v-bind)?:src\s*=|https?:\/\/)/i.test(source.template.loc.source)
    ) {
      build.networkText = true
      limit = Math.max(limit, 1023)
    }
    const add = (path, at, imported = false) => {
      if (/\.(vue|html?)$/i.test(path || '')) files.add(source.resolve(path, at, '', imported))
    }
    if (files.size > 2048) source.fail(source.template, 'Too many local components.')
    for (const n of source.program.body) if (n.type === 'ImportDeclaration') add(n.source.value, n, true)
    function visit(el) {
      if (!build.router && isOutlet(el.tag)) {
        build.router = records(build)
        limit = Math.max(limit, 1023)
        for (const file of build.router.files) files.add(file)
      }
      for (const p of el.props) {
        if (p.type !== 6) continue
        const value = p.value?.content
        if (el.tag === 'textarea' && p.name === 'maxlength' && /^\d+$/.test(value) && Number(value) <= 4095)
          limit = Math.max(limit, Number(value))
        if (
          (['embed', 'iframe'].includes(el.tag) && p.name === 'src') ||
          (el.tag === 'object' && p.name === 'data') ||
          (['a', 'area'].includes(el.tag) && p.name === 'href' && el.props.some((p) => p.name === 'target'))
        )
          add(value, p)
      }
      for (const child of el.children) if (child.type === 1) visit(child)
    }
    visit(source.template)
    for (const entry of source.maps.values()) visit(entry.el)
  }
  return (limit + 4) & ~3
}
function prepare(
  project,
  { check = false, mediaCache, editable = false, prefix = '', acerApp, defaultTailwind = true } = {}
) {
  let root
  try {
    root = fs.realpathSync(project)
  } catch (error) {
    if (error.code === 'ENOENT')
      throw new Error(
        'Project directory not found at ' + path.resolve(project) + '. Check the path or run vuefi new.'
      )
    throw error
  }
  const filename = path.join(root, 'App.vue')
  if (!fs.existsSync(filename))
    throw new Error('No App.vue in ' + root + '. Run vuefi new to create a project.')
  const settings = readConfig(root)
  if (prefix && settings.config?.network?.driver === 'acer9560')
    throw new Error('Build the Acer application as a single project, outside apps/.')
  acerApp ??= settings.config?.network?.driver === 'acer9560'
  const sources = new Map()
  let counter = 0
  const build = {
    root,
    acerApp,
    sourceName: (file) => path.join(prefix, path.relative(root, file)),
    id: (prefix) => prefix + ++counter,
    globals: [],
    init: [],
    view: [],
    tick: [],
    mount: [],
    netEvents: [],
    tasks: [],
    progress: [],
    arrive: [],
    depart: [],
    unmount: [],
    frame: [],
    watch: [],
    watchInit: [],
    assets: [],
    clips: new Map(),
    mediaCache,
    styleValues: editable ? [] : null,
    attachments: new Map(),
    dependencies: new Set(),
    players: 0,
    repeatedPlayers: 0,
    mediaGroups: 0,
    movies: 0,
    pictureCount: 0,
    onlineImages: 0,
    wallpapers: new Map(),
    bitmapCount: 0,
    images: new Map(),
    imageShapes: new Map(),
    imageSize: 0,
    vectorBytes: 0,
    fonts: new Map([
      [defaultFont, new Set(' ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/.:+-#')]
    ]),
    features: new Set(),
    geometry: new Map(),
    styleAssets: new Map(),
    areaNames: new Map(),
    siblingBits: 0,
    elementTypes: new Map(),
    dataNames: new Map(),
    families: [],
    extraGlyphs: new Set(),
    stack: [],
    calls: [],
    expandedCalls: 0,
    expressionCost: 0,
    elements: 0,
    nodes: 0,
    loopBounds: new Map(),
    occurrences(loop) {
      return loop ? (this.loopBounds.get(loop) ?? 512) : 1
    },
    refs: [],
    instances: [],
    load(file) {
      if (!sources.has(file)) {
        const source = readComponent(root, file, build)
        prepareDocument(source, build)
        sources.set(file, source)
      }
      return sources.get(file)
    }
  }
  build.modules = new Modules(build)
  const entry = projectFile(root, filename)
  build.textCap = textCapacity(build, entry)
  const styles = (settings.config?.tailwind ?? defaultTailwind) ? collectUtilities(sources) : null
  return { build, settings, entry, sources, styles, check }
}

// Keep the synchronous compiler API for embedders. The CLI and live server
// run Tailwind asynchronously in this process, including on the first build.
export function compile(project, options) {
  const input = prepare(project, options)
  return generate(input, utilitiesSync(input.styles))
}
export async function compileForBuild(project, options) {
  return compileWithCDN(project, options, async () => {
    const input = prepare(project, options)
    input.build.asyncModules = true
    return generate(input, await utilities(input.styles))
  })
}
function generate({ build, settings, entry, sources, styles, check }, css) {
  const { acerApp } = build
  nativeStyles(build, sources, styles, css)
  instantiate(build, entry)
  // Template refs have fixed slots. The remaining players are shared
  // by live v-for rows and keep their identities across permutations.
  const repeated = Math.min(16 - build.players, build.repeatedPlayers)
  if (build.repeatedPlayers && !repeated)
    throw new Error('Reserve at least one of the 16 media players for v-for.')
  // Keep only binding metadata per possible node. Pixel storage is allocated on demand.
  const onlinePictures = Math.min(512, build.onlineImages)
  const remotePictures = onlinePictures + build.wallpapers.size
  if (remotePictures) {
    build.features.add('REMOTE')
    build.features.add('ANIMATION')
    if (!acerApp) build.features.add('VOLUMES')
  }
  if (build.features.has('REMOTE')) {
    build.features.add('NETWORK')
    build.features.add('WEB')
  }
  if (build.features.has('WEB')) build.features.add('TLS')
  if (build.features.has('OUTPUTS')) build.features.add('MEDIA')
  if (build.features.has('VOLUMES')) build.features.add('STORAGE')
  if (build.features.has('FILES')) build.features.add('STORAGE')
  if (build.fonts.size > 24) throw new Error('Use at most 24 combinations of font size and weight.')
  const flags = [
    'NETWORK',
    'NET_STATS',
    'RADIO',
    'DOWNLOAD',
    'ASYNC',
    'WEB',
    'REMOTE',
    'REMOTE_MEDIA',
    'JSON',
    'TLS',
    'LOOPS',
    'HELD_KEYS',
    'DRAG',
    'GAUGES',
    'CURSOR_IMAGES',
    'TIME',
    'FILES',
    'VOLUMES',
    'STORAGE',
    'NAVIGATION',
    'FRAME_LOAD',
    'MEMORY',
    'MEDIA',
    'DIRECT',
    'VIDEO',
    'MJPEG',
    'AVI',
    'MOVIE',
    'CAPTIONS',
    'RICH_CHOICES',
    'LISTBOX',
    'FIELDS',
    'PATTERNS',
    'VALIDITY',
    'CUSTOM_VALIDITY',
    'PARAGRAPHS',
    'DIRECTION',
    'AUDIO',
    'OUTPUTS',
    'DEVICES',
    'REPORT',
    'WAVEFORM',
    'MP3',
    'VORBIS',
    'AAC',
    'WAVE',
    'M4A',
    'SELECTION',
    'GEOMETRY',
    'SPACING',
    'ANIMATION',
    'ELAPSED',
    'VECTOR',
    'MOTION',
    'COMPOSITE',
    'PSEUDO',
    'GENERATED',
    'SIBLINGS',
    'STRUCTURAL',
    'RELATIONS',
    'DATASET',
    'GRID',
    'BOX_MODEL',
    'INTRINSIC',
    'FIT_LENGTH',
    'TRACK_SIZING',
    'GRID_BASELINE',
    'TABLES',
    'COLLAPSE',
    'RATIO',
    'FIT_POSITION',
    'SURFACES',
    'CURRENT_COLOR',
    'OUTLINES',
    'BG_REPEAT',
    'DECORATIONS',
    'BACKDROP',
    'CONIC',
    'DROP_SHADOW',
    'HUE',
    'EDGES',
    'SCROLLING',
    'ALIGNMENT',
    'STRUTS',
    'WRAPPING'
  ].map((f) => `#define USE_${f} ${Number(build.features.has(f))}`)
  // All component branches and projected slots are already expanded here.
  // Reserve two generations for control identity. The hash table requires a
  // power of two. Dynamic loop bounds keep the normal 512-element ceiling.
  const limit = Math.min(512, 2 ** Math.ceil(Math.log2(Math.max(32, 2 * build.nodes))))
  // A file picker can open any supported resolution. Otherwise size the
  // shared frame to the largest decoded asset, including conditional sources.
  const clips = [...build.clips.values()]
  const checks = clips
    .filter((c) => c.direct)
    .flatMap((c) =>
      [...c.checks].map(([video, binding]) => ({
        ...binding,
        id: c.id,
        video,
        file: c.file,
        ext: c.ext,
        ranged: c.ranged,
        size: c.size
      }))
    )
  const capacity = build.features.has('FILE_VIDEO')
    ? maxPixels
    : Math.max(1, ...clips.map((c) => (c.direct ? 0 : c.width * c.height)))
  const body =
    [
      ...flags,
      ...(build.router ? ['#define USE_ROUTER 1'] : []),
      ...networkConfig(build, settings),
      ...relationFlags(build),
      '#define MAX_NODES ' + limit,
      '#define MOVIE_COUNT ' + Math.min(build.movies, build.players + repeated),
      '#define CSS_TYPES ' + (build.elementTypes.size + 1),
      '#define TEXT_CAP ' + build.textCap,
      ...(build.features.has('MOTION')
        ? [
            '#define MOTION_FIELDS(X) ' + motionKeys.map((k) => 'X(' + k + ')').join(' '),
            '#define MOTION_COUNT ' + motionKeys.length
          ]
        : []),
      '#define HAS_WATCHERS ' + Number(build.watch.length > 0),
      '#define HAS_MOUNT ' + Number(build.mount.length > 0),
      '#define HAS_DYNAMIC ' + Number(build.arrive.length > 0),
      '#define PLAYER_COUNT ' + Math.max(Number(build.features.has('OUTPUTS')), build.players + repeated),
      '#define REPEATED_PLAYERS ' + repeated,
      '#define VIDEO_CAPACITY ' + capacity,
      '#define VIDEO_MAX_EDGE ' + maxEdge,
      '#define VIDEO_MAX_PIXELS ' + maxPixels,
      '#define VIDEO_MAX_FPS ' + maxFps,
      '#define MEDIA_SECONDS ' + timeLimit,
      '#define REMOTE_PICTURES ' + onlinePictures,
      '#define REMOTE_WALLS ' + build.wallpapers.size,
      '#define PICTURE_COUNT ' + (build.pictureCount + remotePictures),
      '#define BITMAP_COUNT ' + (build.bitmapCount + remotePictures),
      '#include "base.h"',
      '#include "reactive.h"',
      '#include "media.h"',
      '#include "assets.h"',
      ...geometryProgram(build),
      '#include "layout.h"',
      '#include "dataset.h"',
      '#include "bitmap.h"',
      '#include "strings.h"',
      '#include "motion.h"',
      '#include "paint.h"',
      '#include "vector.h"',
      '#if USE_JSON',
      '#include "net/json.h"',
      '#endif',
      '#if USE_NETWORK',
      '#include "net/online.h"',
      '#endif',
      ...(build.router ? routeProgram(build.router) : []),
      '#include "events.h"',
      '#include "platform.h"',
      ...(build.styleValues?.length
        ? [
            'extern int vuefi_css[];',
            'EXPORT(style_bytes) int style_bytes(void) { return ' + build.styleValues.length + ' * 4; }',
            'EXPORT(style_table) int *style_table(void) { return vuefi_css; }'
          ]
        : []),
      ...(build.features.has('MODULES') ? ['#include "modules/native.h"'] : []),
      ...(build.features.has('NANOID') ? ['#include "modules/id.h"'] : []),
      ...(build.features.has('THREE') ? ['#include "three/render.h"'] : []),
      ...(build.scheduledFrames ? ['#include "animation.h"'] : []),
      ...build.globals,
      ...(build.tasks.length
        ? [
            ...build.tasks,
            'static void app_async(AsyncTask *t){switch(t->handler){',
            ...build.tasks.map((_, i) => `case ${i + 1}: task_${i + 1}(t); break;`),
            '}}',
            'static void app_progress(AsyncTask *t){switch(t->progress){',
            ...build.progress.map((code, i) => `case ${i + 1}: { ${code} }break;`),
            '}}'
          ]
        : []),
      '#ifdef PREVIEW',
      ...(build.router ? ['#include "routing/preview.h"'] : []),
      ...(checks.length
        ? [
            '#include "direct.h"',
            'EXPORT(check_media) Text check_media(int i) { switch(i){',
            ...checks.map(
              ({ video, policy, id }, i) =>
                `case ${i}:return direct_check(&${id},${policy},${Number(video)});`
            ),
            'default:return L"Unknown project source";}}'
          ]
        : []),
      'static const Binding bindings[] = {',
      ...build.refs.map(({ code }) => `{ &${code}, sizeof(${code}) },`),
      '{0,0}};',
      'EXPORT(binding) void *binding(int i) { return (u32)i < COUNT(bindings) ? bindings[i].ptr : 0; }',
      'EXPORT(binding_size) int binding_size(int i) { return (u32)i < COUNT(bindings) ? bindings[i].size : 0; }',
      'EXPORT(refresh) void refresh(void) { redraw(); }',
      '#endif',
      ...(build.router ? guardProgram(build.router) : []),
      'static void app_init(void) {loop_reset();',
      ...build.init,
      ...build.watchInit,
      '}',
      ...(build.features.has('NETWORK')
        ? ['static void app_network(int event){loop_reset();next_string=0;', ...build.netEvents, '}']
        : []),
      'static void app_mount(void){loop_reset();next_string=0;',
      ...build.mount,
      '}',
      'static void app_unmount(void){loop_reset();next_string=0;',
      ...build.unmount,
      '}',
      'static int app_sync(void){loop_reset();int dirty=0;',
      ...build.depart,
      ...build.arrive,
      'return dirty;}',
      'static int app_watch(void){loop_reset();int dirty=0;next_string=0;',
      ...build.watch,
      'return dirty;}',
      'static int app_frame(int delta){loop_reset();int dirty=0;next_string=0;',
      ...runScheduledFrames(build),
      ...build.frame,
      'return dirty;}',
      'static void app_tick(void) {loop_reset(); next_string = 0;',
      ...build.tick,
      '}',
      'static void app_view(int action) {loop_reset();',
      ...build.view,
      '}'
    ].join('\n') + '\n'
  return {
    body,
    assets: check ? null : fonts(build.fonts, build) + build.assets.join('\n'),
    clips: build.clips,
    checks,
    styleValues: build.styleValues,
    attachments: build.attachments,
    wuffs: build.bitmapCount + remotePictures > 0 || build.features.has('MJPEG'),
    mp3: build.features.has('MP3'),
    vorbis: build.features.has('VORBIS'),
    aac: build.features.has('AAC'),
    movies: build.features.has('MOVIE'),
    web: build.features.has('WEB'),
    tls: build.features.has('TLS'),
    anchors: build.anchors,
    network: build.features.has('NETWORK'),
    intel9560: !!build.intel9560,
    acer9560: !!build.acer9560,
    acerApp,
    networkAdapter: build.features.has('NETWORK') ? (build.usbNetwork ? 'usb' : 'virtio') : null,
    audio: build.features.has('AUDIO'),
    stream: build.features.has('STREAM'),
    files: [...sources.keys(), ...build.images.keys(), ...build.dependencies],
    routes: publicRoutes(build.router),
    modules: build.modules.report(),
    entropy: build.features.has('NANOID'),
    // Never send source code to clients. The server compares this locally.
    stateLayout: build.features.has('FILES')
      ? null
      : JSON.stringify([build.textCap, build.instances, build.refs])
  }
}
