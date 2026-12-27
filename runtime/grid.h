#pragma once
#include "grid_place.h"

// This scratch buffer is consumed completely before recursing. Rows with an
// intrinsic size are resolved after measuring wrapped and nested children.
typedef struct {
    int pos, size, limit, weight, intrinsic, stretch;
#if USE_TRACK_SIZING
    int preferred, floor, cap;
#endif
#if USE_GRID_BASELINE
    int rise, drop;
#endif
} TrackSize;
static TrackSize grid_sizes[GRID_ROWS];
static int grid_length(int encoded, int available, int em) {
    if (encoded >= 0) return encoded;
    if (encoded <= -1000000) return min_i(8192, (-encoded - 1000000) * em / 1000);
    if (encoded <= -40000) return sys.height * (-encoded - 40000) / 10000;
    if (encoded <= -20000) return sys.width * (-encoded - 20000) / 10000;
    if (encoded <= TRACK_AUTO || available < 0) return -1;
    return (int)((long long)available * (-encoded) / 10000);
}
static GridTrack grid_track(Style *s, int axis, int k, int count) {
    const Grid *g = axis ? s->grid_rows : s->grid;
    const Grid *implicit = axis ? s->auto_rows : s->auto_columns;
    int n = g ? g->n : 0;
    if (g && g->auto_fit) n = count;
    if (k < n) return g->tracks[k % g->n];
    if (implicit) return implicit->tracks[(k - n) % implicit->n];
    return axis ? (GridTrack){TRACK_AUTO, TRACK_AUTO, 0} : (GridTrack){0, TRACK_AUTO, 1000};
}
#if USE_GRID_BASELINE
#include "grid_baseline.h"
#endif
#include "grid_sizing.h"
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
        // A combined weight below 1fr only asks for part of the free space.
        if (total < 1000) total = 1000;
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
    int lines = 0;
#if USE_TRACK_SIZING
    int words = 0, preferred = 0;
#endif
    for (int k = 0; k < n; k++) {
        GridTrack track = grid_track(s, axis, k, n);
        TrackSize limit = grid_limits(track, available, s->size, align);
        lines |= limit.intrinsic == TRACK_LINE;
#if USE_TRACK_SIZING
        words |= limit.intrinsic == TRACK_WORD;
        preferred |= limit.preferred || limit.cap;
        if (preliminary && (words || preferred)) return -1;
#endif
        if (preliminary && lines) return -1;
        grid_sizes[k] = limit;
    }
    int gutters = gap * max_i(0, n - 1);
#if USE_GRID_BASELINE
    if (axis && !preliminary) grid_collect_baselines(p);
#endif
#if USE_TRACK_SIZING
    if (words) grid_intrinsic(p, axis, gap, TRACK_WORD);
#endif
    if (lines) grid_intrinsic(p, axis, gap, TRACK_LINE);
#if USE_TRACK_SIZING
    if (preferred) grid_preferred(p, axis, n, gap, available < 0 ? -1 : max_i(0, available - gutters));
#endif
    // A definite maximum in minmax() grows before fr tracks absorb the
    // remainder. Unbounded auto tracks stretch only after those shares.
    if (available > gutters) {
        int finite = 0;
        for (int k = 0; k < n; k++) {
            TrackSize *t = grid_sizes + k;
            t->intrinsic = t->stretch && t->limit < 16777216;
            finite |= t->intrinsic;
        }
        if (finite) grid_expand((GridRange){0, n}, available - gutters, TRACK_WORD);
    }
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
#if USE_GRID_BASELINE
            if (!preliminary) grid_place_baseline(p, a, first, last);
#endif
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
    int finish = height < 0;
    for (int j = 0; j < p->flow_count; j++) {
        Node *a = item(p, j);
        int align = align_of(p, a);
#if USE_GRID_BASELINE
        if (grid_baseline_kind(p, a)) finish = 1;
#endif
        size_children((int)(a - nodes), height >= 0 && (align == STRETCH || align == AUTO_ALIGN));
    }
    if (finish) height = grid_size_axis(p, 1, shape[1], explicit_count[1], available, 0);
    natural_height(index, height, fixed);
}
