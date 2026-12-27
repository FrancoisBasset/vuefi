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
#if USE_INTRINSIC
    if (n->parent >= 0 && flex_layout(nodes[n->parent].s.layout))
        value = max_i(value, flex_minimum(n, row, available));
#endif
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
    return flex_layout(p->s.layout) ? 100 : 0;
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
static int text_baseline(Node *n, int last) {
    if (n->font) {
        int line = line_height(n);
        int offset_y = n->field.type != FIELD_TEXTAREA &&
                               string_width(n, pool + n->start, COUNT(pool)) <= n->w - pad_x(&n->s)
                           ? offset(n->s.vertical, n->h - pad_y(&n->s) - line)
                           : 0;
        if (last && n->kind != INPUT)
            offset_y += max_i(0, text_height(n, max_i(0, n->w - pad_x(&n->s))) - line);
        return n->s.py + offset_y + (line + n->s.size * 73 / 100) / 2;
    }
    if (n->flow_count) {
        Node *child = item(n, last ? n->flow_count - 1 : 0);
        return n->s.py + child->fy + text_baseline(child, last);
    }
    return n->h;
}
// Distributed coordinates run along the chosen flow. Logical edges ignore
// flex reversal. Physical left and right also ignore the writing direction.
static int axis_alignment(int align, int reversed, int flip, int horizontal) {
    int flags = 0;
#if USE_ALIGNMENT
    flags = align & (ALIGN_SAFE | ALIGN_UNSAFE);
    align &= 15;
    if (align == PHYSICAL_LEFT || align == PHYSICAL_RIGHT) {
        if (horizontal) return flags | ((flip ^ (align == PHYSICAL_RIGHT)) ? END : START);
        align = LOGICAL_START;
    }
#endif
    if (align == LOGICAL_START) align = reversed ? END : START;
    if (align == LOGICAL_END) align = reversed ? START : END;
    return flags | align;
}
static int flip_cross(Style *s) {
    return (s->wrap == 2) ^ (!s->row && s->rtl);
}
// Individual boxes instead use physical offsets from the top or left.
// A vertical line has no shared text baseline on its horizontal axis.
static int item_alignment(int align, int flip, int rtl, int own_rtl, int baseline) {
    int flags = 0;
#if USE_ALIGNMENT
    flags = align & (ALIGN_SAFE | ALIGN_UNSAFE);
    if (flip && (flags & ALIGN_SAFE)) flags |= ALIGN_REVERSE_SAFE;
    align &= 15;
    if (align == PHYSICAL_LEFT || align == PHYSICAL_RIGHT)
        return flags | (align == PHYSICAL_LEFT ? START : END);
    if (align == SELF_START || align == SELF_END)
        return flags | ((own_rtl ^ (align == SELF_END)) ? END : START);
#endif
    if (!baseline && (align == BASELINE || align == LAST_BASELINE))
        return (own_rtl ^ (align == LAST_BASELINE)) ? END : START;
    if (align == LOGICAL_START || align == LOGICAL_END)
        return flags | ((rtl ^ (align == LOGICAL_END)) ? END : START);
    if (flip && (align == START || align == END)) align = align == START ? END : START;
    return flags | align;
}
static int line_alignment(Node *p, Node *n) {
    int row = p->s.row;
    if (row && (n->s.mt == MARGIN_AUTO || n->s.mb == MARGIN_AUTO)) return START;
    return item_alignment(align_of(p, n), flip_cross(&p->s), !row && p->s.rtl, !row && n->s.rtl, row);
}
static int size_line(Node *p, int first, int end, int w, int h, int bounded_main) {
    Style *s = &p->s;
    int row = s->row, available = row ? w : h, cross = 0;
    int ascent[2] = {0}, descent[2] = {0};
#if USE_INTRINSIC
    int recalculate = 0;
#endif
    if (bounded_main) resize_line(p, first, end, available);
    for (int j = first; j < end; j++) {
        Node *n = item(p, j);
        if (ratio_box(n) && row) n->h = height_of(n, h, preferred_height(n, n->h));
        int fixed =
            !row && bounded_main && (n->s.grow || n->s.shrink > 0 || n->s.basis > 0 || n->h != n->basis);
        int align = line_alignment(p, n);
        if (row && !s->wrap && s->height && !ratio_box(n) && !n->s.height &&
            (align == STRETCH || align == AUTO_ALIGN) && n->s.mt != MARGIN_AUTO && n->s.mb != MARGIN_AUTO) {
            n->h = height_of(n, h, max_i(0, h - margin_y(&n->s)));
            fixed = 1;
        }
        size_children((int)(n - nodes), fixed);
#if USE_INTRINSIC
        // The bottom-up height precedes line breaking. In a bounded
        // column the actual wrapped height changes its siblings' shares.
        if (!row && bounded_main && flex_layout(s->layout) && n->flow_count && !ratio_box(n)) {
            int basis = n->s.basis;
            if (!basis || basis == BASIS_AUTO) basis = n->s.height;
            if ((!basis || content_keyword(basis)) && n->basis != n->block_content) {
                n->basis = n->block_content;
                recalculate = 1;
            }
        }
#endif
        if (row && (align == BASELINE || align == LAST_BASELINE)) {
            int last = align == LAST_BASELINE;
            int base = text_baseline(n, last);
            ascent[last] = max_i(ascent[last], base + margin(n->s.mt));
            descent[last] = max_i(descent[last], n->h - base + margin(n->s.mb));
        }
        cross = max_i(cross, main_size(n, !row) + main_margin(n, !row));
    }
#if USE_INTRINSIC
    if (recalculate) {
        for (int j = first; j < end; j++) {
            Node *n = item(p, j);
            n->h = main_bound(n, 0, n->basis, available);
            n->reflow = !!n->flow_count;
        }
        resize_line(p, first, end, available);
    }
#endif
#if USE_STRUTS
    if (first == end) cross = max_i(cross, p->cross_floor);
    for (int j = first; j < end; j++)
        cross = max_i(cross, item(p, j)->line_floor);
#endif
    return max_i(cross, max_i(ascent[0] + descent[0], ascent[1] + descent[1]));
}
static int share_margin(int *remaining, int *count) {
    int part = *remaining / (*count)--;
    *remaining -= part;
    return part;
}
#if USE_STRUTS
static int has_struts;
#endif
static void place_line(Node *p, int first, int end, int available, int cross_start, int cross) {
    Style *s = &p->s;
    int row = s->row;
    int reverse = s->reverse ^ (row && s->rtl);
    int justify = axis_alignment(s->justify, s->reverse, reverse, row);
    int rest = available - max_i(0, end - first - 1) * s->gap, auto_margins = 0, baseline = 0, tail = 0;
    for (int j = first; j < end; j++) {
        Node *a = item(p, j);
        int align = line_alignment(p, a);
        if (row && align == BASELINE) baseline = max_i(baseline, margin(a->s.mt) + text_baseline(a, 0));
        if (row && align == LAST_BASELINE) tail = max_i(tail, margin(a->s.mb) + a->h - text_baseline(a, 1));
        rest -= main_size(a, row) + main_margin(a, row);
        auto_margins += row ? (a->s.ml == MARGIN_AUTO) + (a->s.mr == MARGIN_AUTO)
                            : (a->s.mt == MARGIN_AUTO) + (a->s.mb == MARGIN_AUTO);
    }
    int pos = 0, extra = max_i(0, rest), remaining = auto_margins;
    for (int j = first; j < end; j++) {
        Node *a = item(p, j);
        Style *t = &a->s;
#if USE_STRUTS
        if (t->invisible == 2 && flex_layout(s->layout)) {
            a->strut = cross + 1;
            has_struts = 1;
        }
#endif
        int align = line_alignment(p, a);
        int start = row ? t->ml : t->mt, finish = row ? t->mr : t->mb;
        if (reverse) {
            int temp = start;
            start = finish;
            finish = temp;
        }
        pos += start == MARGIN_AUTO ? share_margin(&extra, &remaining) : start;
        int here = pos + (auto_margins && rest > 0 ? 0 : distribute(justify, rest, j - first, end - first));
        if (reverse) here = available - here - main_size(a, row);
#if USE_INTRINSIC
        int before = main_size(a, !row);
#endif
        if (row) {
            if (!t->height && !ratio_box(a) && t->mt != MARGIN_AUTO && t->mb != MARGIN_AUTO &&
                (align == STRETCH || align == AUTO_ALIGN))
                a->h = height_of(a, cross, max_i(0, cross - margin_y(t)));
            a->fx = here;
            a->fy = cross_start + (align == BASELINE        ? baseline - text_baseline(a, 0)
                                   : align == LAST_BASELINE ? cross - tail - text_baseline(a, 1)
                                                            : aligned(align, cross - a->h, t->mt, t->mb));
        } else {
            if (s->wrap && !t->width && !ratio_box(a) && t->ml != MARGIN_AUTO && t->mr != MARGIN_AUTO &&
                (align == STRETCH || (align == AUTO_ALIGN && !a->interactive)))
                a->w = width_of(a, cross, max_i(0, cross - margin_x(t)));
            a->fx = cross_start + aligned(align, cross - a->w, t->ml, t->mr);
            a->fy = here;
        }
#if USE_INTRINSIC
        if (a->flow_count && main_size(a, !row) != before) a->reflow = 1;
#endif
        pos +=
            main_size(a, row) + (finish == MARGIN_AUTO ? share_margin(&extra, &remaining) : finish) + s->gap;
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
    int rest = extent - total, pos = 0, line = 0;
    for (int start = 0; start < count;) {
        Node *n = item(p, start);
        int extra = s->content_align == STRETCH && rest > 0 ? rest / (lines - line) : 0;
        rest -= extra;
        int cross = n->line_size + extra;
        int offset = distribute(axis_alignment(s->content_align, s->wrap == 2, flip_cross(s), !row), rest,
                                line++, lines);
        int at = flip_cross(s) ? extent - pos - offset - cross : pos + offset;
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
        int inline_box = n->s.layout == LAY_INLINE_FLEX || n->s.layout == LAY_INLINE_BLOCK;
        int stretch = align == STRETCH || (align == AUTO_ALIGN && (!n->interactive || n->s.grow) &&
                                           (!inline_box || flex_layout(s->layout)));
        size_item(n, w, h,
                  !row && stretch && !n->image && !(s->wrap && definite) && n->s.ml != MARGIN_AUTO &&
                      n->s.mr != MARGIN_AUTO);
        int basis = n->s.basis;
        if (basis == BASIS_AUTO) basis = 0;
        int available = row ? w : h;
        int content = main_size(n, row);
#if USE_INTRINSIC
        if (flex_layout(s->layout) || content_keyword(basis)) {
            // Resolve the base before applying any min/max constraints.
            if (!row && n->font && n->kind != INPUT)
                n->block_content = text_height(n, max_i(0, n->w - pad_x(&n->s))) + pad_y(&n->s);
            content = row ? preferred_width(n, h, n->max_content) : preferred_height(n, n->block_content);
            if (!basis) basis = row ? n->s.width : n->s.height;
            if (!definite && basis < 0 && basis != DIM_ZERO && !content_keyword(basis)) basis = 0;
        }
#endif
        n->basis = declared_size(n, row, basis, available, content);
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
#if USE_INTRINSIC || USE_GRID
    n->reflow = 0;
#endif
    Style *s = &n->s;
    if (n->role == ROLE_LIST || n->role == ROLE_ORDERED) number_items(i);
    int w = max_i(0, n->w - pad_x(s)), h = max_i(0, n->h - pad_y(s));
#if USE_SPACING
    apply_gaps(n, w, !i || fixed || s->height ? h : 0);
    if (n->kind == BOX && s->layout != LAY_GRID) {
        CHILDREN(i, c) resolve_edges(nodes + c, w);
    }
#endif
    if (n->image) {
        if (n->end > i + 1) size_regions(i);
        return;
    }
    if (n->math) return;
#if USE_TABLES
    if (n->role == ROLE_TABLE) {
        size_table(i, w, fixed);
        return;
    }
#endif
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
        natural_height(i, text_height(n, w), fixed);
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
// A stretched item can learn its final cross size only after the other
// items were measured. Visit pending parents before descendants to resolve
// percentage children and alignment, at most once per parent. A recursive
// second pass inside place_line would double the work at each level.
static void size_pass(int i, int fixed) {
    size_children(i, fixed);
#if USE_INTRINSIC || USE_GRID
    for (int child = i + 1; child < nodes[i].end; child++) {
        if (nodes[child].reflow) size_children(child, 1);
    }
#endif
}

#if USE_STRUTS
// A collapsed item contributes no main size, margin, gap or flex factor.
// Its line must retain at least the cross size from the uncollapsed layout.
// Attach that minimum to the preceding sibling in flex order, or to the
// next one for leading struts. If the entire line vanishes the parent keeps
// the minimum instead. Never move a node in the original event tree.
static void fold_struts(int root) {
    for (int i = root; i < nodes[root].end; i++) {
        Node *p = nodes + i;
        if (p->hidden || !flex_layout(p->s.layout)) continue;
        int kept = 0;
        Node *previous = 0;
        for (int j = 0; j < p->flow_count; j++) {
            Node *n = item(p, j);
            if (n->strut) {
                int cross = n->strut - 1;
                p->cross_floor = max_i(p->cross_floor, cross);
                if (previous) previous->line_floor = max_i(previous->line_floor, cross);
                for (int k = (int)(n - nodes); k < n->end; k++) {
                    nodes[k].hidden = 1;
                    nodes[k].interactive = 0;
#if USE_INTRINSIC || USE_GRID
                    nodes[k].reflow = 0;
#endif
                }
            } else {
                if (!previous) n->line_floor = p->cross_floor;
                flow[p->flow_at + kept++] = (int)(n - nodes);
                previous = n;
            }
        }
        p->flow_count = kept;
    }
}
#endif
// Remeasure the branch at most once when a collapsed item was encountered.
// Doing this inside size_flex would cause nested layouts to grow exponentially.
static void size_branch(int i, int fixed) {
#if USE_STRUTS
    int w = nodes[i].w, h = nodes[i].h;
    has_struts = 0;
#endif
    size_pass(i, fixed);
#if USE_STRUTS
    if (has_struts && !fault) {
        fold_struts(i);
        measure(i);
        nodes[i].w = w;
        nodes[i].h = h;
        size_pass(i, fixed);
    }
#endif
}
