#pragma once
// Each element occurs in at most one parent's flow. Index arrays avoid
// allocating per-line buffers or changing Vue's document and focus order.
static int flow[MAX_NODES], flow_end;
static void prepare_flow(void) {
#if USE_PARAGRAPHS
    reset_pieces();
#endif
    flow_end = 0;
    for (int i = 0; i < count; i++) {
        Node *n = nodes + i;
        n->flow_at = flow_end;
        CHILDREN(i, c) {
            int k = flow_end++;
            while (k > n->flow_at && nodes[flow[k - 1]].s.order > nodes[c].s.order) {
                flow[k] = flow[k - 1];
                k--;
            }
            flow[k] = c;
        }
        n->flow_count = flow_end - n->flow_at;
    }
}
static Node *item(Node *parent, int index) {
    return nodes + flow[parent->flow_at + index];
}
static void size_item(Node *n, int w, int h, int fill) {
    int outer = max_i(0, w - margin_x(&n->s));
    int preferred = preferred_width(n, h, fill ? outer : n->natural_width);
    n->w = width_of(n, w, min_i(outer, preferred));
    n->h = height_of(n, h, preferred_height(n, n->natural_height));
}
static int main_size(Node *n, int row) {
    return row ? n->w : n->h;
}
static int main_margin(Node *n, int row) {
    return row ? margin_x(&n->s) : margin_y(&n->s);
}
static int main_bound(Node *n, int row, int value, int available) {
    return bound_size(n, row, value, available, 0);
}
static void set_main(Node *n, int row, int size) {
    if (row)
        n->w = size;
    else
        n->h = size;
}
// Flex factors are stored in hundredths. A shrink factor is scaled by the
// unflexed size, not the clamped size. Cap pathological natural widths so
// the signed 64-bit products below stay representable at the node limit.
static int flex_factor(Node *n, Node *p, int shrinking) {
    if (!shrinking) return n->s.grow;
    if (n->s.shrink >= 0) return n->s.shrink;
    return p->s.layout == LAY_FLEX ? 100 : 0;
}
static int flex_weight(Node *n, Node *p, int shrinking) {
    int k = flex_factor(n, p, shrinking);
    int inner = max_i(0, n->basis - edge_space(n, p->s.row));
    return shrinking ? k * min_i(inner, 65536) : k;
}
// Freeze only the constraints which pushed the sum in the wrong direction.
// A minimum and a maximum on different siblings may cancel each other.
static void resize_line(Node *p, int first, int end, int available) {
    int row = p->s.row;
    long long space = available - max_i(0, end - first - 1) * p->s.gap, target = 0;
    for (int i = first; i < end; i++) {
        Node *n = item(p, i);
        space -= main_margin(n, row);
        target += main_size(n, row);
    }
    int shrinking = space < target;
    long long initial = space;
    for (int i = first; i < end; i++) {
        Node *n = item(p, i);
        int size = main_size(n, row);
        n->frozen = !flex_weight(n, p, shrinking) || (shrinking ? size > n->basis : size < n->basis);
        initial -= n->frozen ? size : n->basis;
    }
    for (;;) {
        long long weight = 0, free = space;
        int factors = 0;
        for (int i = first; i < end; i++) {
            Node *n = item(p, i);
            free -= n->frozen ? main_size(n, row) : n->basis;
            if (!n->frozen) {
                weight += flex_weight(n, p, shrinking);
                factors += flex_factor(n, p, shrinking);
            }
        }
        if (!weight) break;
        if (factors < 100) {
            long long part = initial * factors / 100;
            if ((free > 0 && part >= 0 && part < free) || (free < 0 && part <= 0 && part > free)) free = part;
        }
        long long violation = 0;
        for (int i = first; i < end; i++) {
            Node *n = item(p, i);
            if (n->frozen) continue;
            int k = flex_weight(n, p, shrinking);
            long long delta = free * k / weight;
            int raw = n->basis + (int)(delta < -16777216 ? -16777216 : delta);
            int used = main_bound(n, row, raw, available);
            n->line_size = used - raw;
            violation += n->line_size;
            set_main(n, row, used);
            free -= delta;
            weight -= k;
        }
        if (!violation) break;
        for (int i = first; i < end; i++) {
            Node *n = item(p, i);
            if (violation > 0 ? n->line_size > 0 : n->line_size < 0) n->frozen = 1;
        }
    }
}
static int first_baseline(Node *n) {
    if (n->font) {
        int line = line_height(n);
        int offset_y = n->field.type != FIELD_TEXTAREA &&
                               string_width(n, pool + n->start, COUNT(pool)) <= n->w - pad_x(&n->s)
                           ? offset(n->s.vertical, n->h - pad_y(&n->s) - line)
                           : 0;
        return n->s.py + offset_y + (line + n->s.size * 73 / 100) / 2;
    }
    if (n->flow_count) {
        Node *first = item(n, 0);
        return n->s.py + first->fy + first_baseline(first);
    }
    return n->h;
}
static int size_line(Node *p, int first, int end, int w, int h, int bounded_main) {
    Style *s = &p->s;
    int row = s->row, available = row ? w : h, cross = 0, ascent = 0, descent = 0;
    if (bounded_main) resize_line(p, first, end, available);
    for (int j = first; j < end; j++) {
        Node *n = item(p, j);
        if (ratio_box(n) && row) n->h = height_of(n, h, preferred_height(n, n->h));
        int fixed =
            !row && bounded_main && (n->s.grow || n->s.shrink > 0 || n->s.basis > 0 || n->h != n->basis);
        int align = align_of(p, n);
        if (row && !s->wrap && s->height && !ratio_box(n) && !n->s.height &&
            (align == STRETCH || align == AUTO_ALIGN) && n->s.mt != MARGIN_AUTO && n->s.mb != MARGIN_AUTO) {
            n->h = height_of(n, h, max_i(0, h - margin_y(&n->s)));
            fixed = 1;
        }
        size_children((int)(n - nodes), fixed);
        if (row && align == BASELINE) {
            int base = first_baseline(n);
            ascent = max_i(ascent, base + margin(n->s.mt));
            descent = max_i(descent, n->h - base + margin(n->s.mb));
        }
        cross = max_i(cross, main_size(n, !row) + main_margin(n, !row));
    }
    return max_i(cross, ascent + descent);
}
static void place_line(Node *p, int first, int end, int available, int cross_start, int cross) {
    Style *s = &p->s;
    int row = s->row;
    int rest = available - max_i(0, end - first - 1) * s->gap, auto_margins = 0, baseline = 0;
    for (int j = first; j < end; j++) {
        Node *a = item(p, j);
        if (row && align_of(p, a) == BASELINE)
            baseline = max_i(baseline, margin(a->s.mt) + first_baseline(a));
        rest -= main_size(a, row) + main_margin(a, row);
        auto_margins += row ? (a->s.ml == MARGIN_AUTO) + (a->s.mr == MARGIN_AUTO)
                            : (a->s.mt == MARGIN_AUTO) + (a->s.mb == MARGIN_AUTO);
    }
    int pos = 0, extra = max_i(0, rest) / max_i(1, auto_margins);
    for (int j = first; j < end; j++) {
        Node *a = item(p, j);
        Style *t = &a->s;
        int align = align_of(p, a);
        if (s->wrap == 2 && (align == START || align == END)) align = (align == END ? START : END);
        int start = row ? t->ml : t->mt, finish = row ? t->mr : t->mb;
        if (s->reverse) {
            int temp = start;
            start = finish;
            finish = temp;
        }
        pos += start == MARGIN_AUTO ? extra : start;
        int here = pos + (auto_margins ? 0 : distribute(s->justify, rest, j - first, end - first));
        if (s->reverse) here = available - here - main_size(a, row);
        if (row) {
            if (!t->height && !ratio_box(a) && t->mt != MARGIN_AUTO && t->mb != MARGIN_AUTO &&
                (align == STRETCH || align == AUTO_ALIGN))
                a->h = height_of(a, cross, max_i(0, cross - margin_y(t)));
            a->fx = here;
            a->fy = cross_start + (align == BASELINE ? baseline - first_baseline(a)
                                                     : aligned(align, cross - a->h, t->mt, t->mb));
        } else {
            if (s->wrap && !t->width && !ratio_box(a) &&
                (align == STRETCH || (align == AUTO_ALIGN && !a->interactive)))
                a->w = width_of(a, cross, max_i(0, cross - margin_x(t)));
            a->fx = cross_start + aligned(align, cross - a->w, t->ml, t->mr);
            a->fy = here;
        }
        pos += main_size(a, row) + (finish == MARGIN_AUTO ? extra : finish) + s->gap;
    }
}
#if USE_GRID
#include "grid.h"
#endif
#if USE_WRAPPING
// The first item records each line's extent, no stack or heap per child.
static void wrap_lines(int i, int w, int h, int fixed) {
    Node *p = nodes + i;
    Style *s = &p->s;
    int count = p->flow_count, row = s->row, available = row ? w : h,
        cross_gap = row ? s->row_gap : s->col_gap;
    int lines = 0, total = 0;
    for (int start = 0; start < count;) {
        int pos = 0, end = start;
        for (; end < count; end++) {
            Node *n = item(p, end);
            int next = pos + main_size(n, row) + main_margin(n, row) + (end == start ? 0 : s->gap);
            if (end > start && next > available) break;
            pos = next;
        }
        int cross = size_line(p, start, end, w, h, 1);
        item(p, start)->line_end = end;
        item(p, start)->line_size = cross;
        total += cross + (lines++ ? cross_gap : 0);
        start = end;
    }
    if (row) natural_height(i, total, fixed);
    int extent = max_i(0, row ? p->h - pad_y(s) : w);
    int rest = max_i(0, extent - total), pos = 0, line = 0;
    for (int start = 0; start < count;) {
        Node *n = item(p, start);
        int extra = s->content_align == STRETCH ? rest / (lines - line) : 0;
        rest -= extra;
        int cross = n->line_size + extra;
        int offset = distribute(s->content_align, rest, line++, lines);
        int at = s->wrap == 2 ? extent - pos - offset - cross : pos + offset;
        place_line(p, start, n->line_end, available, at, cross);
        pos += cross + cross_gap;
        start = n->line_end;
    }
}
#endif
static void size_flex(int i, int w, int h, int fixed) {
    Node *p = nodes + i;
    Style *s = &p->s;
    int count = p->flow_count, row = s->row, definite = row || !i || fixed || s->height;
    for (int j = 0; j < count; j++) {
        Node *n = item(p, j);
        int align = align_of(p, n);
        int stretch = align == STRETCH || (align == AUTO_ALIGN && (!n->interactive || n->s.grow));
        size_item(n, w, h,
                  !row && stretch && !n->image && !(s->wrap && definite) && n->s.ml != MARGIN_AUTO &&
                      n->s.mr != MARGIN_AUTO);
        int basis = n->s.basis;
        if (basis == BASIS_AUTO) basis = 0;
        int available = row ? w : h;
        n->basis = declared_size(n, row, basis, available, main_size(n, row));
        set_main(n, row, main_bound(n, row, n->basis, available));
    }
#if USE_WRAPPING
    if (s->wrap && count && definite) {
        wrap_lines(i, w, h, fixed);
        return;
    }
#endif
    int cross = size_line(p, 0, count, w, h, definite), total = 0;
    if (row)
        total = cross;
    else
        for (int j = 0; j < count; j++) {
            Node *n = item(p, j);
            total = min_i(16777216, total + n->h + margin_y(&n->s) + (j ? s->gap : 0));
        }
    natural_height(i, total, fixed);
    h = max_i(0, p->h - pad_y(s));
    place_line(p, 0, count, row ? w : h, 0, row ? h : w);
}
// Resolve widths before vertical placement so wrapping can change row height.
static void size_children(int i, int fixed) {
    Node *n = nodes + i;
    Style *s = &n->s;
    if (n->role == ROLE_LIST || n->role == ROLE_ORDERED) number_items(i);
    int w = max_i(0, n->w - pad_x(s)), h = max_i(0, n->h - pad_y(s));
    if (n->image) {
        if (n->end > i + 1) size_regions(i);
        return;
    }
    if (n->math) return;
    if (n->role == ROLE_TABLE) {
        size_table(i, w, fixed);
        return;
    }
    if (n->field.type == FIELD_RADIO || n->field.type == FIELD_CHECKBOX || n->field.type == FIELD_RANGE)
        return;
#if USE_LISTBOX
    if (n->field.rows > 1) {
        natural_height(i, min_i(n->field.rows, 64) * n->field.row_height, fixed);
        return;
    }
#endif
#if USE_RICH_CHOICES
    if (n->field.type == FIELD_SELECT) {
        natural_height(i, trigger_height(n), fixed);
        return;
    }
#endif
    if (n->font) {
        Text str = pool + n->start;
        int lines = 0;
        do {
            str += next_line(n, str, w);
            if (*str == '\n') ++str;
            while (!s->preserve && *str == ' ')
                ++str;
            ++lines;
        } while (*str);
        natural_height(i, lines * line_height(n), fixed);
        return;
    }
    if (n->kind != BOX) return;
    if (n->role == ROLE_RUBY || s->layout == LAY_INLINE || s->layout == LAY_INLINE_BLOCK) {
        size_inline(i, w, fixed);
        return;
    }
#if USE_GRID
    if (s->layout == LAY_GRID) {
        size_grid(i, w, h, fixed);
        return;
    }
#endif
    size_flex(i, w, h, fixed);
}
