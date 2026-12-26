// data-* values are read-only strings. Names become compact numeric IDs,
// never identifiers or source fragments in the generated application.
export function dataId(ctx, at, name) {
  if (!/^[a-z][A-Za-z0-9]*$/.test(name))
    ctx.source.fail(at, 'Use a simple data key such as dataset.fileName.')
  const names = ctx.build.dataNames
  if (!names.has(name)) names.set(name, names.size + 1)
  ctx.build.features.add('DATASET')
  return names.get(name)
}
export function attributeId(ctx, at, attr) {
  if (!/^data-[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*$/.test(attr))
    ctx.source.fail(at, 'Use lower-case data names, for example data-file-name.')
  return dataId(
    ctx,
    at,
    attr.slice(5).replace(/-([a-z])/g, (_, s) => s.toUpperCase())
  )
}
