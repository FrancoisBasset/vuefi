#pragma once
// One logical range in document order. Only keys and UTF-16 offsets may
// survive an event handler. Text fragments and tree indices are per frame.
enum { SELECT_AUTO, SELECT_NONE, SELECT_TEXT, SELECT_ALL, SELECT_CONTAIN };
typedef struct {
    u64 key;
    int offset;
} TextPoint;
static struct {
    TextPoint anchor, extent;
    u64 scope;
    int dragging;
} document_range;

static int selection_mode(int i) {
    for (; i >= 0; i = nodes[i].parent) {
        int mode = nodes[i].s.user_select;
        if (mode) return mode;
        if (nodes[i].role == ROLE_FRAME) break;
    }
    return SELECT_TEXT;
}
static int selection_scope(int i) {
    for (; i >= 0; i = nodes[i].parent)
        if (nodes[i].s.user_select == SELECT_CONTAIN || nodes[i].role == ROLE_FRAME || i == root_modal)
            return i;
    return 0;
}
static int selectable(int i) {
    if (i < 0 || i >= count || !in_dialog(i)) return 0;
    Node *n = nodes + i;
    if (!n->font || (n->kind != LABEL && n->kind != TITLE && n->kind != SUBTITLE) || n->hidden ||
        n->s.invisible || n->disabled || !pool[n->start])
        return 0;
#if USE_GENERATED
    if (n->generated) return 0;
#endif
    for (int k = i; k >= 0; k = nodes[k].parent) {
        Node *a = nodes + k;
        if (a->kind == INPUT || a->kind == BUTTON || a->kind == GAUGE || a->kind == MEDIA ||
            a->role == ROLE_SUMMARY || a->draggable)
            return 0;
        if (a->role == ROLE_FRAME) break;
    }
    return selection_mode(i) != SELECT_NONE;
}
static int in_scope(int i, int root) {
    return root >= 0 && root < count && i >= root && i < nodes[root].end && selectable(i) &&
           ancestor(i, ROLE_FRAME) == ancestor(root, ROLE_FRAME);
}
// Resolve an 'all' choice through auto descendants. Explicit 'text' on a
// descendant makes it independently selectable.
static int selection_group(int i) {
    if (selection_mode(i) != SELECT_ALL) return i;
    while (nodes[i].parent >= 0 && nodes[i].role != ROLE_FRAME &&
           selection_mode(nodes[i].parent) == SELECT_ALL)
        i = nodes[i].parent;
    return i;
}
static int select_edge(int root, int end) {
    int lo = root, hi = nodes[root].end - 1;
    while (lo <= hi) {
        int i = end ? hi-- : lo++;
        if (in_scope(i, root)) return i;
    }
    return -1;
}
static int clear_document_range(void) {
    int changed = document_range.anchor.key != 0;
    document_range.anchor = document_range.extent = (TextPoint){0};
    document_range.scope = 0;
    document_range.dragging = selection_truncated = selection_text[0] = 0;
    return changed;
}

static int selection_separator(int prev, int next) {
    int breaks = 0;
    for (int i = prev + 1; i < next; i++)
        if (nodes[i].role == ROLE_BREAK && !nodes[i].hidden && selection_mode(i) != SELECT_NONE) breaks++;
    if (breaks) return breaks;
#if USE_PARAGRAPHS
    if (context_ids[prev] && context_ids[prev] == context_ids[next]) return 0;
#endif
    int row = ancestor(prev, ROLE_ROW);
    if (row >= 0 && ancestor(next, ROLE_ROW) == row && ancestor(prev, ROLE_CELL) != ancestor(next, ROLE_CELL))
        return -1;
    if (nodes[prev].phrasing && nodes[next].phrasing && nodes[prev].parent == nodes[next].parent) return 0;
    return 1;
}
static void selection_append(int *used, Text value, int len) {
    if (selection_truncated) return;
    for (int i = 0; i < len;) {
        int units = glyph_units(value + i);
        if (*used + units >= TEXT_CAP) {
            selection_truncated = 1;
            return;
        }
        for (int j = 0; j < units; j++)
            selection_text[(*used)++] = value[i++];
    }
}
static void sync_selection(void) {
    if (!document_range.anchor.key || fault) return;
    TextPoint a = document_range.anchor, b = document_range.extent;
    int from = lookup(a.key), to = lookup(b.key);
    int scope = lookup(document_range.scope);
    if (!in_scope(from, scope) || !in_scope(to, scope)) {
        clear_document_range();
        return;
    }
    for (int i = 0; i < count; i++)
        nodes[i].selected_from = nodes[i].selected_to = 0;
    int lo = a.offset, hi = b.offset;
    if (from > to || (from == to && lo > hi)) {
        int tmp = from;
        from = to;
        to = tmp;
        tmp = lo;
        lo = hi;
        hi = tmp;
    }
    if (selection_mode(from) == SELECT_ALL) {
        from = select_edge(selection_group(from), 0);
        lo = 0;
    }
    if (selection_mode(to) == SELECT_ALL) {
        to = select_edge(selection_group(to), 1);
        hi = COUNT(pool);
    }
    int used = 0, previous = -1;
    int frame_id = ancestor(from, ROLE_FRAME);
    selection_truncated = 0;
    for (int i = from; i <= to; i++) {
        if (!selectable(i) || ancestor(i, ROLE_FRAME) != frame_id) continue;
        Node *n = nodes + i;
        Text str = pool + n->start;
        int len = length(str);
        int start = i == from ? glyph_start(str, clamp(lo, 0, len)) : 0;
        int end = i == to ? glyph_start(str, clamp(hi, 0, len)) : len;
        if (start >= end) continue;
        n->selected_from = start;
        n->selected_to = end;
        int sep = previous < 0 ? 0 : selection_separator(previous, i);
        if (sep < 0) selection_append(&used, L"\t", 1);
        for (int j = 0; j < sep; j++)
            selection_append(&used, L"\n", 1);
        selection_append(&used, str + start, end - start);
        previous = i;
    }
    selection_text[used] = 0;
}

static int document_select_all(int id) {
    int from = select_edge(id, 0), to = select_edge(id, 1);
    if (from < 0 || to < 0) return 0;
    document_range.scope = nodes[id].key;
    document_range.anchor = (TextPoint){nodes[from].key, 0};
    document_range.extent = (TextPoint){nodes[to].key, length(pool + nodes[to].start)};
    sync_selection();
    return 1;
}

// Resolve a pointer against the same visual glyph advances used to paint
// the line. This also covers runs whose screen order is reversed.
typedef struct {
    int x, y, glyph;
    u64 distance;
    TextPoint point;
} TextHit;
static void hit_run(TextHit *hit, Node *n, Text source, int len, int x, int y, int width, int h) {
    if (!len || y + h <= n->clip_top || y >= n->clip_bottom || x + width <= n->clip_left ||
        x >= n->clip_right)
        return;
    int dx = hit->x - clamp(hit->x, x, x + width - 1);
    int dy = hit->y - clamp(hit->y, y, y + h - 1);
    u64 d = (u64)((long long)dx * dx) + 4 * (u64)((long long)dy * dy);
    if (d >= hit->distance) return;
    hit->distance = d;
    Text shown = source;
#if USE_DIRECTION
    if (n->resolved && len > 1) shown = visual_text(n->resolved, source, len);
#endif
    int start = (int)(source - (pool + n->start));
    for (int k = 0; k < len;) {
        int units = glyph_units(shown + k);
        int w = advance_width(n, code_point(shown + k)) + n->s.spacing;
        int index = logical_index(shown, k);
        if (hit->x < x + w || k + units >= len) {
            int after = (hit->x - x) * 2 >= w;
            hit->glyph = start + (index & 32767);
            hit->point = (TextPoint){n->key, hit->glyph + (after != (index >> 15) ? units : 0)};
            return;
        }
        x += w;
        k += units;
    }
}
static void hit_label(TextHit *hit, Node *n) {
    if (!relative_pointer(n, &hit->x, &hit->y)) return;
#if USE_PARAGRAPHS
    if (n->first_piece) {
        for (int k = n->first_piece; k; k = pieces[k].next) {
            TextPiece *p = pieces + k;
            hit_run(hit, n, pool + p->start, p->length, n->x + p->x, n->y - scroll + p->y, p->w, p->h);
        }
        return;
    }
#endif
    Text str = pool + n->start;
    Style *s = &n->s;
    int left = n->x + s->px, top = n->y - scroll + s->py, w = n->w - pad_x(s), line = line_height(n);
#if USE_SCROLLING
    left -= n->inner_x;
    top -= n->inner_scroll;
#endif
    top += text_vertical_offset(n, str, w, line);
    do {
        int width, ellipsis;
        int len = visible_line(n, str, w, &width, &ellipsis);
        hit_run(hit, n, str, len, left + offset(s->text_align, w - width), top, width, line);
        if (ellipsis) break;
        str += len;
        if (*str == '\n') str++;
        while (!s->preserve && *str == ' ')
            str++;
        top += line;
    } while (*str && top < sys.height && top < n->y - scroll + n->h);
}
static TextHit document_hit(int dragging) {
    TextHit hit = {.distance = ~0ULL};
    int owner = pointed();
    int scope = dragging ? lookup(document_range.scope) : selection_scope(owner);
    for (int k = paint_count - 1; k >= 0; k--) {
        int i = paint_order[k];
        if (!dragging && (owner < 0 || i < owner || i >= nodes[owner].end)) continue;
        if (!in_scope(i, scope)) continue;
        hit_label(&hit, nodes + i);
        if (!hit.distance) break;
    }
    // A drag may start after the last glyph on a line. Clamp it to the
    // boundary of that label. Whitespace between unrelated boxes is not a hit.
    if (!dragging && hit.distance > 1 && owner >= 0 && hit.point.key != nodes[owner].key &&
        selection_mode(owner) != SELECT_ALL)
        hit.point.key = 0;
    return hit;
}

static int over_selectable_text(void) {
    if (document_range.dragging) return 1;
    // A block label can cover an entire row. Keep the arrow in its empty
    // space but still allow a drag to start after the last visible glyph.
    TextHit hit = document_hit(0);
    return hit.point.key && hit.distance == 0;
}
static int start_selection(int twice) {
    TextHit hit = document_hit(0);
    int id = lookup(hit.point.key);
    if (id < 0) return 0;
    for (int k = id; k >= 0; k = nodes[k].parent) {
        if (can_focus(k) || nodes[k].draggable) return 0;
        if (nodes[k].role == ROLE_FRAME) break;
    }
    int previous = lookup(document_range.scope);
    if (twice || !(ev.modifiers & MOD_SHIFT) || !in_scope(id, previous)) {
        document_range.anchor = hit.point;
        document_range.scope = nodes[selection_scope(id)].key;
    }
    document_range.extent = hit.point;
    document_range.dragging = 1;
    if (twice) {
        Text text = pool + nodes[id].start;
        int left = hit.glyph, right = left, kind = word_class(text[left]);
        while (left && word_class(text[left - 1]) == kind)
            left--;
        while (text[right] && word_class(text[right]) == kind)
            right++;
        document_range.anchor = (TextPoint){hit.point.key, left};
        document_range.extent = (TextPoint){hit.point.key, right};
    }
    sync_selection();
    change_focus(-1);
    fire(lookup(hit.point.key), EV_SELECT);
    return 1;
}
static int extend_selection(void) {
    if (!document_range.dragging) return 0;
    TextHit hit = document_hit(1);
    TextPoint prev = document_range.extent;
    if (!hit.point.key || (prev.key == hit.point.key && prev.offset == hit.point.offset)) return 0;
    document_range.extent = hit.point;
    sync_selection();
    fire(lookup(document_range.anchor.key), EV_SELECT);
    return 1;
}
static int copy_document(void) {
    if (!selection_text[0]) return 0;
    static u16 saved[TEXT_CAP];
    copy(saved, selection_text, TEXT_CAP);
    fire(lookup(document_range.anchor.key), EV_COPY);
    if (!ev.prevent) copy(clipboard, saved, TEXT_CAP);
    return 1;
}
static int document_key(int key, int modifiers) {
    if (key == KEY_ESCAPE && selection_text[0]) return clear_document_range();
    if (can_focus(focus) && nodes[focus].model) return 0;
    if (!(modifiers & (MOD_CTRL | MOD_META))) return 0;
    if ((key | 32) == 'c' || key == KEY_INSERT) return copy_document();
    if ((key | 32) != 'a' || !count) return 0;
    int root = lookup(document_range.scope);
    if (root < 0) root = selection_scope(root_modal >= 0 ? root_modal : focus);
    if (!document_select_all(root)) return 0;
    fire(lookup(document_range.anchor.key), EV_SELECT);
    return 1;
}
