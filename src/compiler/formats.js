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
  ['m4v', 'MOVIE'],
  ['vfs', 'MOVIE']
])

function names(list) {
  return list.length === 1 ? list[0] : list.slice(0, -1).join(', ') + ' or ' + list.at(-1)
}

export function directFormat({ source }, src, video, extension) {
  const options = video ? movies : audio
  if (!options.has(extension) || extension === 'vfs')
    source.fail(
      src,
      `The direct reader accepts ${names([...options.keys()].filter((e) => e !== 'vfs'))}. Remove direct for automatic conversion.`
    )
  return extension
}

// The build-time verifier selects exactly the readers used by direct sources.
// A file picker elsewhere in the program does not enlarge the verifier.
export function includeReader(features, video, ext) {
  const format = (video ? movies : audio).get(ext)
  if (!format) throw new Error('Unsupported media extension.')
  if (video) {
    features.add('FILE_VIDEO')
    features.add('MJPEG')
    features.add('VIDEO')
  }
  if (format !== 'VFM') features.add(format)
  if (format === 'MOVIE') features.add('M4A')
  if (format === 'MOVIE' || format === 'M4A') features.add('AAC')
  return format
}

export function fileFormats({ build, source, loop }, attr, video, direct, remote = false) {
  const options = video ? movies : audio
  const allowed = [...options.keys()].filter((e) => !remote || e !== 'vfs')
  const list = direct
    ? [...direct]
    : attr
      ? (attr.value?.content ?? '')
          .toLowerCase()
          .split(',')
          .map((ext) => ext.trim().replace(/^\./, ''))
      : allowed
  if (list.some((ext) => !allowed.includes(ext))) {
    source.fail(
      attr,
      `Use a comma-separated formats list for <${video ? 'video' : 'audio'} ${remote ? 'src' : ':file'}>, choosing from ${allowed.join(', ')}.`
    )
  }
  if (new Set(list).size !== list.length) source.fail(attr, 'List each file extension only once in formats.')
  if (video && list.some((ext) => options.get(ext) === 'MOVIE')) build.movies += build.occurrences(loop)
  const id = build.id('formats')
  const rows = list.map((ext) => {
    const format = includeReader(build.features, video, ext)
    return `{L"${ext}",STREAM_${format}}`
  })
  // Both labels are constructed from checked ASCII extensions. The
  // same table controls messages, path validation and codec dispatch.
  const label = names(list.map((ext) => ext.toUpperCase()))
  const path = names(list.map((ext) => '.' + ext))
  build.globals.push(
    `static const FileType ${id}_types[]={${rows.join(',')}};`,
    `static const FilePolicy ${id}={L"Select ${label}",L"${remote ? 'Use a URL ending in ' + path : 'Use an absolute ' + path + ' path'}",${id}_types,COUNT(${id}_types)};`
  )
  return '&' + id
}
