#pragma once
// Dispatching a handler rebuilds the node array. The last completed layout
// remains readable by key until the next arrange(), including from $event.
typedef struct {
    u64 key;
    u32 seen;
    int pos[2], extent[2], size[2], changed;
} ScrollPort;
static ScrollPort ports[2 * MAX_NODES];
static u32 layout_number;
static int scroll_changes;
static void mark_scroll(ScrollPort *p) {
    p->changed = 1;
    scroll_changes = 1;
}
static u64 changed_port(void) {
    if (!scroll_changes) return 0;
    for (int i = 0; i < COUNT(ports); i++) {
        ScrollPort *p = ports + i;
        if (!p->changed) continue;
        p->changed = 0;
        if (p->seen == layout_number) return p->key;
    }
    scroll_changes = 0;
    return 0;
}
static ScrollPort *port_for(u64 key, int create) {
    if (!key) return 0;
    int at = (int)((key ^ (key >> 32)) % COUNT(ports)), slot = -1;
    for (int i = 0; i < COUNT(ports); i++) {
        ScrollPort *p = ports + at;
        if (p->key == key) {
            if (layout_number - p->seen > 1) {
                if (!create) return 0;
                *p = (ScrollPort){.key = key};
            }
            if (create) p->seen = layout_number;
            return p;
        }
        if (slot < 0 && (!p->key || layout_number - p->seen > 1)) slot = at;
        if (!p->key) break;
        if (++at == COUNT(ports)) at = 0;
    }
    if (!create || slot < 0) return 0;
    ports[slot] = (ScrollPort){.key = key, .seen = layout_number};
    return ports + slot;
}
static int element_metric(u64 key, int field) {
    ScrollPort *p = port_for(key, 0);
    if (!p) return 0;
    return field < 2 ? p->pos[field] : field < 4 ? p->extent[field - 2] : p->size[field - 4];
}
// Work backwards so visible overflow can extend the nearest scroll box
// through ordinary wrappers. A child viewport contains its own excess.
static void scroll_bounds(int first) {
    for (int i = nodes[first].end - 1; i >= first; i--) {
        Node *n = nodes + i;
        if (n->hidden || n->end <= i || n->end > count) continue;
        Style *s = &n->s;
        int w = n->w, h = max_i(n->h, n->extent);
        if (n->font && s->preserve >= 2 && !s->ellipsis && n->kind != INPUT) {
            int lines;
            w = max_i(w, natural_text_width(n, pool + n->start, &lines) + pad_x(s));
        }
        CHILDREN(i, c) {
#if USE_RICH_CHOICES
            if (n->field.type == FIELD_SELECT) break;
#endif
            Node *a = nodes + c;
            int cw = a->s.overflow_x ? a->w : a->extent_x;
            int ch = a->s.overflow ? a->h : a->extent;
            w = max_i(w, a->fx + cw + margin(a->s.mr) + pad_x(s));
            h = max_i(h, a->fy + ch + margin(a->s.mb) + pad_y(s));
        }
        n->extent_x = min_i(16777216, w);
        n->extent = min_i(16777216, h);
    }
}
static int page_port(Node *n) {
    return n == nodes && !n->s.overflow;
}
static void scroll_resolve(Node *n) {
    ScrollPort *p = port_for(n->key, 1);
    if (!p) return;
    int page = page_port(n);
    int old_x = p->pos[0], old_y = p->pos[1];
    p->size[0] = n->w;
    p->size[1] = page ? sys.height : n->h;
    p->extent[0] = max_i(n->w, n->extent_x);
    p->extent[1] = page ? max_i(p->size[1], content_height) : max_i(n->h, n->extent);
    int x = n->s.overflow_x, y = n->s.overflow;
    n->inner_x = p->pos[0] = x == 1 || x == 2 ? clamp(p->pos[0], 0, p->extent[0] - n->w) : 0;
    n->inner_scroll = y == 1 || y == 2 ? clamp(p->pos[1], 0, p->extent[1] - n->h) : 0;
    p->pos[1] = page ? scroll : n->inner_scroll;
    if (old_x != p->pos[0] || old_y != p->pos[1]) mark_scroll(p);
}
// Hidden boxes allow focus and explicit scrolling. Clip boxes never move.
static int scroll_axis(Node *n, int axis, int value, int by, int manual) {
    int mode = axis ? n->s.overflow : n->s.overflow_x;
    int page = axis && page_port(n);
    if (!page && mode != 2 && !(mode == 1 && !manual)) return 0;
    ScrollPort *p = port_for(n->key, 0);
    if (!p) return 0;
    int old = page ? scroll : p->pos[axis], max = p->extent[axis] - p->size[axis];
    int to = clamp((by ? old : 0) + clamp(value, -16777216, 16777216), 0, max);
    if (page) scroll = to;
    p->pos[axis] = to;
    if (old != to) mark_scroll(p);
    return to - old;
}
typedef struct {
    int start, length, travel, max;
} ScrollBar;
static ScrollBar scroll_bar(Node *n, int axis) {
    int mode = axis ? n->s.overflow : n->s.overflow_x;
    int size = axis ? n->h : n->w;
    int extent = axis ? n->extent : n->extent_x;
    int other = axis ? n->w : n->h;
    if (mode != 2 || n->s.invisible || size < 16 || other < 7 || extent <= size) return (ScrollBar){0};
    int overlap = axis ? n->s.overflow_x == 2 && n->extent_x > n->w : n->s.overflow == 2 && n->extent > n->h;
    int track = size - (overlap ? 6 : 0);
    int length = clamp((int)((long long)track * size / extent), 8, track - 1);
    int travel = track - length;
    int position = axis ? n->inner_scroll : n->inner_x;
    int start = (int)((long long)position * travel / (extent - size));
    return (ScrollBar){start, length, travel, extent - size};
}
