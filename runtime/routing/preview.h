#pragma once
EXPORT(route_buffer) u16 *route_buffer(void) {
    return route_input;
}
EXPORT(route_capacity) int route_capacity(void) {
    return ROUTE_CAP;
}
EXPORT(route_url) Text route_url(void) {
    return route->full;
}
EXPORT(route_pop) void route_pop(u32 token, int delta) {
    RouteRequest *request = route_enqueue(ROUTE_BROWSER, delta);
    if (!request) return;
    copy(request->full, route_input, ROUTE_CAP);
    request->token = token;
    redraw();
}
EXPORT(route_count_events) int route_count_events(void) {
    return route_event_count;
}
EXPORT(route_read_event) const RouteEvent *route_read_event(int i) {
    return (u32)i < (u32)route_event_count ? route_events + i : 0;
}
EXPORT(route_ack) void route_ack(void) {
    route_event_count = 0;
}
EXPORT(route_delta) void route_delta(int delta) {
    route_go(delta);
    redraw();
}
// Carry only public URL data, cursor and document scroll across a new
// WASM instance. No pointers or compiled route IDs survive a rebuild.
EXPORT(route_position) int route_position(void) {
    return route_index;
}
EXPORT(route_size) int route_size(void) {
    return route_count;
}
EXPORT(route_saved) Text route_saved(int i) {
    return (u32)i < (u32)route_count ? route_entry(i)->full : 0;
}
EXPORT(route_serial_at) u32 route_serial_at(int i) {
    return (u32)i < (u32)route_count ? route_entry(i)->serial : 0;
}
EXPORT(route_scroll_at) int route_scroll_at(int i) {
    return i == route_index ? scroll : (u32)i < (u32)route_count ? route_entry(i)->scroll : 0;
}
EXPORT(route_keep) void route_keep(int i, u32 token, int y, int current) {
    if ((u32)i >= COUNT(route_history) || !token) return;
    RouteEntry *entry = route_history + i;
    copy(entry->full, route_input, ROUTE_CAP);
    if (token > route_serial) route_serial = token;
    entry->serial = token;
    entry->scroll = y;
    if (current) route_index = i;
    route_count = i + 1;
}
EXPORT(route_kept) void route_kept(void) {
    route_event_count = 0;
    route_restore = 2;
    route_revision++;
    route_notify(ROUTE_INIT, 0);
    redraw();
}
