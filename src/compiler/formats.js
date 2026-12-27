// File readers are chosen while lowering each template, before the C
// compiler runs. Aliases share a decoder but keep their own extension.
const audio = new Map([
  ['wav', 'WAVE'],
  ['mp3', 'MP3'],
  ['aac', 'AAC'],
  ['m4a', 'M4A'],
  ['mp4', 'M4A'],
  ['m4v', 'M4A'],
  ['mov', 'M4A'],
  ['ogg', 'VORBIS'],
  ['oga', 'VORBIS'],
  ['vfm', 'VFM']
])
const movies = new Map([
  ['vfm', 'VFM'],
  ['avi', 'AVI'],
  ['mp4', 'MOVIE'],
  ['mov', 'MOVIE'],
  ['m4v', 'MOVIE']
])

function names(list) {
  return list.length === 1 ? list[0] : list.slice(0, -1).join(', ') + ' or ' + list.at(-1)
}

export function directFormat({ source }, src, video, extension) {
  const options = video ? movies : audio
  if (!options.has(extension))
    source.fail(
      src,
      `The direct reader accepts ${names([...options.keys()])}. Remove direct for automatic conversion.`
    )
  return extension
}

export function fileFormats({ build, source, loop }, attr, video, direct) {
  const options = video ? movies : audio
  if (video) {
    build.features.add('FILE_VIDEO')
    build.features.add('MJPEG')
  }
  const allowed = [...options.keys()]
  const list = direct
    ? [...direct]
    : attr
      ? (attr.value?.content ?? '')
          .toLowerCase()
          .split(',')
          .map((ext) => ext.trim().replace(/^\./, ''))
      : allowed
  if (list.some((ext) => !options.has(ext))) {
    source.fail(
      attr,
      `Use a comma-separated formats list for <${video ? 'video' : 'audio'} :file>, choosing from ${allowed.join(', ')}.`
    )
  }
  if (new Set(list).size !== list.length) source.fail(attr, 'List each file extension only once in formats.')
  if (video && list.some((ext) => options.get(ext) === 'MOVIE')) {
    build.movies += build.occurrences(loop)
    build.features.add('M4A')
    build.features.add('AAC')
  }
  const id = build.id('formats')
  const rows = list.map((ext) => {
    const format = options.get(ext)
    if (format !== 'VFM') build.features.add(format)
    if (format === 'M4A') build.features.add('AAC')
    return `{L"${ext}",STREAM_${format}}`
  })
  // Both labels are constructed from checked ASCII extensions. The
  // same table controls messages, path validation and codec dispatch.
  const label = names(list.map((ext) => ext.toUpperCase()))
  const path = names(list.map((ext) => '.' + ext))
  build.globals.push(
    `static const FileType ${id}_types[]={${rows.join(',')}};`,
    `static const FilePolicy ${id}={L"Select ${label}",L"Use an absolute ${path} path",${id}_types,COUNT(${id}_types)};`
  )
  return '&' + id
}
