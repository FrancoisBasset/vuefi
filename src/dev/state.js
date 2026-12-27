// Only explicitly registered refs travel between Wasm instances. Neither
// pointers, focus indices nor other transient renderer data may be reused.
export function snapshot(app) {
  if (!app || app.exited() || app.error_text()) return []
  const saved = []
  for (let i = 0; app.binding_size(i); ++i) {
    saved.push(new Uint8Array(app.memory.buffer, app.binding(i), app.binding_size(i)).slice())
  }
  return saved
}

export function restore(app, saved) {
  if (!saved.length || app.error_text() || app.binding_size(saved.length)) return false
  if (!saved.every((value, i) => value.length === app.binding_size(i))) return false
  saved.forEach((value, i) => new Uint8Array(app.memory.buffer, app.binding(i), value.length).set(value))
  app.refresh()
  return true
}

// Only transfer the explicitly exported, fixed-size table of scalar CSS
// values. The client also checks the edition before fetching this revision.
export function applyStyles(app, table, redraw = true) {
  if (
    !app?.style_bytes ||
    !app.style_table ||
    !table?.byteLength ||
    app.error_text() ||
    app.exited() ||
    table.byteLength !== app.style_bytes()
  )
    return false
  const start = app.style_table()
  if (start <= 0 || start + table.byteLength > app.memory.buffer.byteLength) return false
  new Uint8Array(app.memory.buffer, start, table.byteLength).set(new Uint8Array(table))
  if (redraw) app.refresh()
  return true
}
