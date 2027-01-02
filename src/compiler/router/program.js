// IDs are one-based. Zero is reserved for an unmatched URL or rejected
// initial navigation. Only projects with an outlet emit these tables.
export function routeProgram(router) {
  const partTables = []
  const records = ['{L"",0,0,0}']
  for (const record of router.routes) {
    const literal = (s) => record.source.literal(s, record.source.template)
    const name = 'route_parts_' + record.id
    if (record.parts.length)
      partTables.push(
        'static const RoutePart ' +
          name +
          '[]={' +
          record.parts.map((p) => '{' + p.kind + ',' + literal(p.name) + '}').join(',') +
          '};'
      )
    records.push(
      '{' +
        [
          literal(record.name),
          record.meta.redirect ? literal(record.meta.redirect) : 0,
          record.parts.length ? name : 0,
          record.parts.length
        ].join(',') +
        '}'
    )
  }
  return [
    '#define ROUTE_TRANSITION ' + (router.transition?.duration ?? 0),
    '#include "routing/url.h"',
    ...partTables,
    'static const RouteRecord route_records[]={' + records.join(',') + '};',
    '#include "routing/match.h"'
  ]
}
export function publicRoutes(router) {
  return (
    router?.routes.map((r) => ({
      name: r.name,
      path: r.path,
      file: r.source.file,
      layout: r.layout,
      redirect: r.meta.redirect
    })) ?? []
  )
}
