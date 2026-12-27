#pragma once
#include "grid_place.h"

// This scratch buffer is consumed completely before recursing. Rows with an
// intrinsic size are resolved after measuring wrapped and nested children.
typedef struct {
    int pos, size, limit, weight, intrinsic, stretch;
} TrackSize;
static TrackSize grid_sizes[GRID_ROWS];
static int grid_length(int encoded, int available, int em) {
    if (encoded >= 0) return encoded;
    if (encoded <= -1000000) return min_i(8192, (-encoded - 1000000) * em / 1000);
    if (encoded <= -40000) return sys.height * (-encoded - 40000) / 10000;
    if (encoded <= -20000) return sys.width * (-encoded - 20000) / 10000;
    if (encoded == -10001 || available < 0) return -1;
    return (int)((long long)available * (-encoded) / 10000);
}
static GridTrack grid_track(Style *s, int axis, int k, int count) {
    const Grid *g = axis ? s->grid_rows : s->grid;
    const Grid *implicit = axis ? s->auto_rows : s->auto_columns;
    int n = g ? g->n : 0;
    if (g && g->auto_fit) n = count;
    if (k < n) return g->tracks[k % g->n];
    if (implicit) return implicit->tracks[(k - n) % implicit->n];
    return axis ? (GridTrack){-10001, -10001, 0} : (GridTrack){0, -10001, 1};
}
// Single-track items contribute first. A spanning item's remaining demand
// is then shared by its growable tracks, excluding the internal gaps.
static void grid_intrinsic(Node *p, int axis, int gap) {
    for (int pass = 0; pass < 2; pass++) {
        for (int j = 0; j < p->flow_count; j++) {
            Node *a = item(p, j);
            GridRange r = grid_slot(a)->axis[axis];
            if ((r.count > 1) != pass) continue;
            int extra =
                (axis ? a->h + margin_y(&a->s) : a->natural_width + margin_x(&a->s)) - (r.count - 1) * gap;
            int n = 0;
            for (int k = r.pos; k < r.pos + r.count; k++) {
                TrackSize *t = grid_sizes + k;
                extra -= t->size;
                n += t->intrinsic;
            }
            for (int k = r.pos; k < r.pos + r.count && n && extra > 0; k++) {
                TrackSize *t = grid_sizes + k;
                if (!t->intrinsic) continue;
                int add = min_i(t->limit - t->size, extra / n--);
                t->size += add;
                extra -= add;
            }
        }
    }
}
// Freeze fractional tracks whose minima exceed their computed shares.
// Recalculate with the remaining space and carry the rounding remainder.
static void grid_fractions(int n, int available) {
    for (;;) {
        long long total = 0, free = available;
        for (int k = 0; k < n; k++) {
            TrackSize *t = grid_sizes + k;
            if (t->weight)
                total += t->weight;
            else
                free -= t->size;
        }
        if (!total || free <= 0) return;
        int again = 0;
        for (int k = 0; k < n; k++) {
            TrackSize *t = grid_sizes + k;
            if (t->weight && free * t->weight < total * t->size) {
                t->weight = 0;
                again = 1;
            }
        }
        if (again) continue;
        for (int k = 0; k < n; k++) {
            TrackSize *t = grid_sizes + k;
            if (t->weight) {
                t->size = (int)(free * t->weight / total);
                free -= t->size;
                total -= t->weight;
            }
        }
        return;
    }
}
#if USE_SCROLLING
#include "grid_edges.h"
#endif
// Return -1 on the preliminary pass if a row depends on measured content.
static int grid_size_axis(Node *p, int axis, int n, int explicit_count, int available, int preliminary) {
    Style *s = &p->s;
    int gap = axis ? s->row_gap : s->col_gap, align = axis ? s->content_align : s->justify;
    int rtl = !axis && s->rtl;
    align = axis_alignment(align, 0, rtl, !axis);
    int intrinsic = 0;
    for (int k = 0; k < n; k++) {
        GridTrack track = grid_track(s, axis, k, n);
        int a = grid_length(track.from, available, s->size), b = grid_length(track.to, available, s->size);
        int fr = available >= 0 ? track.weight : 0;
        int content = a < 0 || (b < 0 && !fr);
        if (preliminary && content) return -1;
        intrinsic |= content;
        grid_sizes[k] = (TrackSize){0,  max_i(0, a), b < 0 ? 16777216 : max_i(a, b),
                                    fr, content,     !fr && (b < 0 ? align == STRETCH : a < b)};
    }
    if (intrinsic) grid_intrinsic(p, axis, gap);
    int gutters = gap * max_i(0, n - 1);
    grid_fractions(n, available - gutters);
    int total = gutters, stretch = 0;
    for (int k = 0; k < n; k++) {
        total = min_i(16777216, total + grid_sizes[k].size);
        stretch += grid_sizes[k].stretch;
    }
    int rest = available < 0 ? 0 : available - total;
    for (int k = 0; k < n && rest > 0 && stretch; k++) {
        TrackSize *t = grid_sizes + k;
        if (!t->stretch) continue;
        int add = min_i(rest / stretch--, t->limit - t->size);
        t->size += add;
        rest -= add;
        total += add;
    }
    int pos = 0;
    for (int k = 0; k < n; k++) {
        TrackSize *t = grid_sizes + k;
        t->pos = pos + distribute(align, rest, k, n);
        pos = min_i(16777216, pos + t->size + gap);
    }
#if USE_SCROLLING
    grid_edges(p, axis, n, explicit_count);
#endif
    for (int j = 0; j < p->flow_count; j++) {
        Node *a = item(p, j);
        GridRange r = grid_slot(a)->axis[axis];
        TrackSize *first = grid_sizes + r.pos, *last = first + r.count - 1;
        int size = last->pos + last->size - first->pos;
        if (axis) {
            Style *child = &a->s;
            int align = item_alignment(align_of(p, a), 0, 0, 0, 0);
            int stretch = !child->height && !ratio_box(a) && child->mt != MARGIN_AUTO &&
                          child->mb != MARGIN_AUTO && (align == STRETCH || align == AUTO_ALIGN);
            int before = a->h;
            if (stretch || child->height)
                a->h = height_of(a, size, stretch ? max_i(0, size - margin_y(child)) : a->h);
            // Auto tracks are resolved after measuring the descendants.
            // Their final height can make free space or percentages definite.
            if (!preliminary && a->flow_count && before != a->h) a->reflow = 1;
            a->fy = first->pos + aligned(align, size - a->h, child->mt, child->mb);
        } else {
            int justify = a->s.justify_self == AUTO_ALIGN ? s->justify_items : a->s.justify_self;
#if USE_SPACING
            resolve_edges(a, size);
#endif
            justify = item_alignment(justify, rtl, rtl, a->s.rtl, 0);
            size_item(a, size, max_i(0, p->h - pad_y(s)),
                      justify == STRETCH && a->s.ml != MARGIN_AUTO && a->s.mr != MARGIN_AUTO);
            int start = rtl ? available - last->pos - last->size : first->pos;
            a->fx = start + aligned(justify, size - a->w, a->s.ml, a->s.mr);
        }
    }
    return total;
}
static void size_grid(int index, int w, int h, int fixed) {
    Node *p = nodes + index;
    int shape[2], explicit_count[2];
    if (!grid_place(p, w, shape, explicit_count)) return;
    grid_size_axis(p, 0, shape[0], explicit_count[0], w, 0);
    int available = !index || p->s.height || fixed ? h : -1;
    int height = grid_size_axis(p, 1, shape[1], explicit_count[1], available, 1);
    for (int j = 0; j < p->flow_count; j++) {
        Node *a = item(p, j);
        int align = align_of(p, a);
        size_children((int)(a - nodes), height >= 0 && (align == STRETCH || align == AUTO_ALIGN));
    }
    if (height < 0) height = grid_size_axis(p, 1, shape[1], explicit_count[1], available, 0);
    natural_height(index, height, fixed);
}
