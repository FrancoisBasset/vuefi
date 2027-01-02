#pragma once
// The current URL and the candidate have independent storage. Guard
// redirects never alter the page being displayed or the history cursor.
enum {
    ROUTE_INIT,
    ROUTE_PUSH,
    ROUTE_REPLACE,
    ROUTE_GO,
    ROUTE_RELOAD,
    ROUTE_BROWSER,
    ROUTE_CANCEL,
    ROUTE_PREPEND,
    ROUTE_REBASE
};
enum { ROUTE_STOP, ROUTE_ALLOW, ROUTE_REDIRECT };
static int app_route_guard(const Route *to, const Route *from, int reload);
static void app_route_depart(const Route *to, int reload);
static void app_route_after(const Route *to, const Route *from);
static Route route_slots[2];
static Route *route = route_slots, *route_next = route_slots + 1;
static Text route_error = L"";
static u32 route_revision, route_serial;
static u16 route_input[ROUTE_CAP], route_destination[ROUTE_CAP];
static int route_restore, route_changes;

typedef struct {
    u16 full[ROUTE_CAP];
    int scroll;
    u32 serial;
#if USE_SCROLLING
    struct {
        u64 key;
        int x, y;
    } ports[16];
    int count;
#endif
} RouteEntry;
typedef struct {
    u16 full[ROUTE_CAP];
    int mode, delta;
    u32 token;
} RouteRequest;
static RouteEntry route_history[64];
static int route_start, route_index, route_count;
static RouteRequest route_queue[16];
static int route_pending, route_head;

static RouteEntry *route_entry(int i) {
    return route_history + (route_start + i) % COUNT(route_history);
}
static void route_save_scroll(void) {
    RouteEntry *item = route_entry(route_index);
    item->scroll = scroll;
#if USE_SCROLLING
    item->count = 0;
    for (int i = 0; i < COUNT(ports) && item->count < COUNT(item->ports); i++) {
        ScrollPort *p = ports + i;
        if (p->seen != layout_number || !p->key || (!p->pos[0] && !p->pos[1])) continue;
        int n = item->count++;
        item->ports[n].key = p->key;
        item->ports[n].x = p->pos[0];
        item->ports[n].y = p->pos[1];
    }
#endif
}
static void route_restore_scroll(void) {
    if (!route_restore || !count) return;
    RouteEntry *item = route_entry(route_index);
    int history = route_restore == 2;
    route_restore = 0;
    scroll = history ? item->scroll : 0;
#if USE_SCROLLING
    for (int i = 0; i < count; i++) {
        Node *n = nodes + i;
        if (!n->s.overflow && !n->s.overflow_x) continue;
        int x = 0, y = 0;
        if (history)
            for (int j = 0; j < item->count; j++) {
                if (item->ports[j].key == n->key) {
                    x = item->ports[j].x;
                    y = item->ports[j].y;
                    break;
                }
            }
        scroll_axis(n, 0, x, 0, 0);
        if (!page_port(n)) scroll_axis(n, 1, y, 0, 0);
    }
#endif
    arrange();
    if (!history && *route->hash) {
        reveal(by_id(0, route->hash + 1));
        arrange();
    }
}

#ifdef PREVIEW
// The host drains this journal after a native event. It owns browser
// history, never route matching, guard execution or component state.
typedef struct {
    int mode, delta;
    u32 token;
    u16 url[ROUTE_CAP];
} RouteEvent;
static RouteEvent route_events[16];
static int route_event_count;
static void route_notify(int mode, int delta) {
    if (route_event_count == COUNT(route_events)) route_event_count--;
    RouteEvent *e = route_events + route_event_count++;
    e->mode = mode;
    e->delta = delta;
    e->token = route_entry(route_index)->serial;
    copy(e->url, route->full, ROUTE_CAP);
}
#else
#define route_notify(mode, delta) ((void)0)
#endif
static void route_fail(Text reason) {
    route_error = reason;
    route_revision++;
}
static RouteRequest *route_enqueue(int mode, int delta) {
    if (route_pending == COUNT(route_queue)) {
        route_fail(L"Too many pending navigations");
        return 0;
    }
    RouteRequest *req = route_queue + (route_head + route_pending++) % COUNT(route_queue);
    req->mode = mode;
    req->delta = delta;
    req->token = 0;
    req->full[0] = 0;
    return req;
}
static void route_navigate(RouteTarget target, int replace) {
    RouteRequest *r = route_enqueue(replace ? ROUTE_REPLACE : ROUTE_PUSH, 0);
    if (r && !route_location(r->full, target, route)) {
        route_pending--;
        route_fail(L"Invalid route target, missing parameter or URL too long");
    }
}
static void route_go(int delta) {
    route_enqueue(delta ? ROUTE_GO : ROUTE_RELOAD, delta);
}
static int route_guard_redirect(RouteTarget target, const Route *base) {
    if (route_location(route_destination, target, base)) return ROUTE_REDIRECT;
    route_fail(L"Invalid redirect target");
    return ROUTE_STOP;
}
static int route_link(RouteTarget target) {
    static u16 text[ROUTE_CAP];
    static Route link;
    if (!route_location(text, target, route) || !route_parse(&link, text)) return 0;
    if (equal(link.path, route->path)) return 3;
    int n = length(link.path);
    if (n <= 1 || n >= length(route->path) || route->path[n] != '/') return 0;
    for (int i = 0; i < n; i++)
        if (route->path[i] != link.path[i]) return 0;
    return 1;
}

static int route_mode, route_offset, route_browser;
static int route_prepare(const RouteRequest *req) {
    int mode = req->mode, delta = req->delta;
    route_browser = mode == ROUTE_BROWSER;
    route_error = L"";
#ifdef PREVIEW
    if (route_browser) {
        mode = ROUTE_PUSH;
        for (int i = 0; i < route_count; i++) {
            RouteEntry *item = route_entry(i);
            if (req->token && req->token == item->serial && equal(req->full, item->full)) {
                mode = ROUTE_GO;
                delta = i - route_index;
                break;
            }
        }
        // A browser can revisit entries from before a reload or outside
        // the ring. Extend the window for an adjacent earlier entry. A
        // jump across a gap has no recoverable intermediate addresses.
        if (mode == ROUTE_PUSH && delta) {
            if (delta == -route_index - 1)
                mode = ROUTE_PREPEND;
            else if (delta < -route_index || delta > route_count - route_index)
                mode = ROUTE_REBASE;
            else if (delta < 0)
                mode = equal(route_entry(route_index + delta)->full, req->full) ? ROUTE_GO : ROUTE_REBASE;
        }
    }
#endif
    Text text = req->full;
    if (mode == ROUTE_GO || mode == ROUTE_RELOAD) {
        // Test the delta before adding, including INT_MIN and INT_MAX.
        if (delta < -route_index || delta >= route_count - route_index) return 0;
        text = route_entry(route_index + delta)->full;
    }
    copy(route_destination, text, ROUTE_CAP);
    for (int attempt = 0; attempt < 16; attempt++) {
        if (!route_resolve(route_next, route_destination)) {
            route_fail(L"Invalid route URL, encoding or route limits exceeded");
            return 0;
        }
        if ((mode == ROUTE_PUSH || mode == ROUTE_REPLACE) && equal(route->full, route_next->full)) return 0;
        Text redirect = route_records[route_next->id].redirect;
        if (redirect) {
            if (!route_redirect(route_destination, route_next, redirect)) {
                route_fail(L"Invalid redirect parameters");
                return 0;
            }
            continue;
        }
        next_string = 0;
        int verdict = app_route_guard(route_next, route, mode == ROUTE_RELOAD);
        if (verdict == ROUTE_STOP || fault) return 0;
        if (verdict == ROUTE_REDIRECT) continue;
        route_mode = mode;
        route_offset = delta;
        return 1;
    }
    route_fail(L"Route redirect loop");
    return 0;
}
static void route_commit(void) {
    int mode = route_mode;
    if (mode != ROUTE_INIT) {
        route_save_scroll();
        next_string = 0;
        app_route_depart(route_next, mode == ROUTE_RELOAD);
    }
    if (mode == ROUTE_PUSH) {
        if (++route_index == COUNT(route_history)) {
            route_index--;
            route_start = (route_start + 1) % COUNT(route_history);
        }
        route_count = route_index + 1;
    } else if (mode == ROUTE_GO)
        route_index += route_offset;
#ifdef PREVIEW
    else if (mode == ROUTE_PREPEND) {
        route_start = (route_start + COUNT(route_history) - 1) % COUNT(route_history);
        route_index = 0;
        if (route_count < COUNT(route_history)) route_count++;
    } else if (mode == ROUTE_REBASE) {
        route_start = route_index = 0;
        route_count = 1;
    }
#endif
    RouteEntry *item = route_entry(route_index);
    int restore = (mode == ROUTE_GO || mode == ROUTE_RELOAD) && equal(item->full, route_next->full);
    if (!restore) {
        *item = (RouteEntry){0};
        item->serial = ++route_serial;
        copy(item->full, route_next->full, ROUTE_CAP);
    }
    Route *previous = route;
    route = route_next;
    route_next = previous;
    route_revision++;
    route_restore = 1 + restore;
    scroll = restore ? item->scroll : 0;
    route_notify(route_browser ? ROUTE_BROWSER : mode, route_offset);
    next_string = 0;
    app_route_after(route, previous);
}
#if ROUTE_TRANSITION
static int route_phase, route_first, route_remaining;
static void route_motion(Node *node, int effect) {
    if (!route_phase) return;
    node->s.inert = 1;
    if (!effect) return;
    int amount = clamp(route_remaining * 1000 / ROUTE_TRANSITION, 0, 1000);
    if (route_phase < 0) amount = 1000 - amount;
    node->s.opacity = node->s.opacity * (1000 - amount) / 1000;
    if (effect == 2) node->s.tx += route_phase * amount * 40 / 1000;
    if (effect == 3) node->s.sx = node->s.sy = 1000 - amount / 10;
}
static void route_phase_start(int phase) {
    route_phase = phase;
    route_first = 1;
    route_remaining = ROUTE_TRANSITION;
}
static int route_animate(int ms) {
    if (!route_phase) return 0;
    route_first = 0;
    if ((route_remaining -= ms) <= 0) {
        if (route_phase < 0) {
            route_commit();
            route_phase_start(1);
        } else
            route_phase = 0;
    }
    return 1;
}
#endif
static int route_ready(void) {
#if ROUTE_TRANSITION
    if (route_phase) return 0;
#endif
    return route_pending != 0;
}
// A mount hook can navigate again. With an out-in transition such a
// chain spans several frames. Reset only after the queue has settled.
static void route_idle(void) {
#if ROUTE_TRANSITION
    if (route_phase) return;
#endif
    if (!route_pending) route_changes = 0;
}
static void route_pump(void) {
    while (route_ready() && !fault) {
        if (++route_changes > 16) {
            route_fail(L"Navigation cycle");
            route_pending = 0;
            return;
        }
        const RouteRequest *r = route_queue + route_head;
        route_head = (route_head + 1) % COUNT(route_queue);
        route_pending--;
        if (!route_prepare(r)) {
            if (route_browser) route_notify(ROUTE_CANCEL, r->delta);
            continue;
        }
#if ROUTE_TRANSITION
        if (route_next->id != route->id) {
            route_phase_start(-1);
            return;
        }
#endif
        route_commit();
        return;
    }
}
static void route_reset(void) {
    route = route_slots;
    route_next = route_slots + 1;
    route_parse(route, L"/");
    route_index = route_start = route_pending = route_head = route_changes = 0;
    route_count = 1;
    route_error = L"";
    route_revision = 0;
#ifdef PREVIEW
    route_event_count = 0;
#endif
#if ROUTE_TRANSITION
    route_phase = 0;
#endif
}
static void route_boot(void) {
    static RouteRequest first;
    copy(first.full, *route_input ? route_input : L"/", ROUTE_CAP);
    if (!route_prepare(&first)) {
        // A cancelled or malformed initial route must not expose a guarded page.
        route_parse(route_next, L"/");
        route_mode = ROUTE_INIT;
        route_offset = 0;
    }
    route_commit();
}
