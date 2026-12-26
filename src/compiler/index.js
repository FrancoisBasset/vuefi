import fs from 'node:fs'
import path from 'node:path'
import { projectFile, readComponent } from './source.js'
import { prepareDocument } from './metadata.js'
import { defaultFont } from './styles.js'
import { instantiate } from './template.js'
import { motionKeys } from './motion.js'
import { fonts } from './font.js'

export function compile(project, { check = false } = {}) {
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
  const sources = new Map()
  let counter = 0
  const build = {
    root,
    id: (prefix) => prefix + ++counter,
    globals: [],
    init: [],
    view: [],
    tick: [],
    mount: [],
    arrive: [],
    depart: [],
    unmount: [],
    frame: [],
    watch: [],
    watchInit: [],
    assets: [],
    clips: new Map(),
    dependencies: new Set(),
    players: 0,
    images: new Map(),
    imageSize: 0,
    vectorBytes: 0,
    fonts: new Map([
      [defaultFont, new Set(' ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/.:+-')]
    ]),
    features: new Set(),
    styleAssets: new Map(),
    families: [],
    extraGlyphs: new Set(),
    stack: [],
    calls: [],
    expandedCalls: 0,
    expressionCost: 0,
    elements: 0,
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
  instantiate(build, projectFile(root, filename))
  if (build.features.has('FILES')) build.features.add('STORAGE')
  if (build.fonts.size > 24) throw new Error('Use at most 24 combinations of font size and weight.')
  const flags = [
    'LOOPS',
    'TIME',
    'FILES',
    'STORAGE',
    'MEMORY',
    'MEDIA',
    'AUDIO',
    'ANIMATION',
    'ELAPSED',
    'VECTOR',
    'MOTION',
    'COMPOSITE',
    'PSEUDO',
    'GRID',
    'SURFACES',
    'SCROLLING',
    'WRAPPING'
  ].map((f) => `#define USE_${f} ${Number(build.features.has(f))}`)
  const body =
    [
      ...flags,
      ...(build.features.has('MOTION')
        ? [
            '#define MOTION_FIELDS(X) ' + motionKeys.map((k) => 'X(' + k + ')').join(' '),
            '#define MOTION_COUNT ' + motionKeys.length
          ]
        : []),
      '#define HAS_WATCHERS ' + Number(build.watch.length > 0),
      '#define HAS_MOUNT ' + Number(build.mount.length > 0),
      '#define HAS_DYNAMIC ' + Number(build.arrive.length > 0),
      '#define PLAYER_COUNT ' + build.players,
      '#include "base.h"',
      '#include "reactive.h"',
      '#include "media.h"',
      '#include "assets.h"',
      '#include "layout.h"',
      '#include "strings.h"',
      '#include "motion.h"',
      '#include "paint.h"',
      '#include "vector.h"',
      '#include "events.h"',
      '#include "platform.h"',
      ...build.globals,
      '#ifdef PREVIEW',
      'static const Binding bindings[] = {',
      ...build.refs.map(({ code }) => `{ &${code}, sizeof(${code}) },`),
      '{0,0}};',
      'EXPORT(binding) void *binding(int i) { return (u32)i < COUNT(bindings) ? bindings[i].ptr : 0; }',
      'EXPORT(binding_size) int binding_size(int i) { return (u32)i < COUNT(bindings) ? bindings[i].size : 0; }',
      'EXPORT(refresh) void refresh(void) { redraw(); }',
      '#endif',
      'static void app_init(void) {loop_reset();',
      ...build.init,
      ...build.watchInit,
      '}',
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
    audio: build.features.has('AUDIO'),
    files: [...sources.keys(), ...build.images.keys(), ...build.dependencies],
    // Never send source code to clients. The server compares this locally.
    stateLayout: build.features.has('FILES') ? null : JSON.stringify([build.instances, build.refs])
  }
}
