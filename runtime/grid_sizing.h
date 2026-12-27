#pragma once
enum { TRACK_FIXED, TRACK_WORD, TRACK_LINE };
static TrackSize grid_limits(GridTrack track, int available, int em, int align) {
    int a = grid_length(track.from, available, em), b = grid_length(track.to, available, em);
    int fr = available >= 0 ? track.weight : 0;
    int content = a < 0 || (b < 0 && !fr);
    TrackSize t = {.size = max_i(0, a),
                   .limit = b < 0 ? 16777216 : max_i(a, b),
                   .weight = fr,
                   .intrinsic = content ? TRACK_LINE : TRACK_FIXED,
                   .stretch = !fr && (b < 0 ? align == STRETCH : a < b)};
#if USE_TRACK_SIZING
    if (track.from == TRACK_MIN || track.from == TRACK_MAX || track.from == TRACK_FIT ||
        track.to == TRACK_MIN || track.to == TRACK_MAX) {
        t.intrinsic = track.from == TRACK_MAX ? TRACK_LINE : a < 0 ? TRACK_WORD : TRACK_FIXED;
        t.stretch = 0;
        if (b >= 0) {
            t.cap = b + 1;
            t.limit = 16777216;
        }
        if (track.from == TRACK_FIT)
            t.preferred = TRACK_LINE;
        else if (!fr && b < 0) {
            t.preferred = track.to == TRACK_MIN ? TRACK_WORD : TRACK_LINE;
            t.stretch = track.to == TRACK_AUTO && align == STRETCH;
        } else if (!fr)
            t.stretch = a < b;
    }
#endif
    return t;
}
// Distribute a spanning contribution over eligible tracks. Revisit the
// remaining tracks when a limited one cannot accept its full share.
static void grid_expand(GridRange r, long long extra, int demand) {
    TrackSize *begin = grid_sizes + r.pos, *end = begin + r.count;
    for (TrackSize *t = begin; t < end; t++)
        extra -= t->size;
    while (extra > 0) {
        int count = 0;
        for (TrackSize *t = begin; t < end; t++)
            count += t->intrinsic >= demand && t->size < t->limit;
        if (!count) return;
        for (TrackSize *t = begin; t < end; t++) {
            if (t->intrinsic < demand || t->size >= t->limit) continue;
            int add = min_i(t->limit - t->size, extra / count--);
            t->size += add;
            extra -= add;
        }
    }
}
// Single-track items contribute first. The minimum uses whole words.
// The preferred size uses the full line, bounded by the track limit.
static void grid_intrinsic(Node *p, int axis, int gap, int demand) {
    for (int pass = 0; pass < 2; pass++) {
        for (int j = 0; j < p->flow_count; j++) {
            Node *a = item(p, j);
            GridRange r = grid_slot(a)->axis[axis];
            if ((r.count > 1) != pass) continue;
            int extra;
            if (axis) {
                extra = a->h + margin_y(&a->s);
#if USE_GRID_BASELINE
                extra += grid_baseline_space(p, a, r);
#endif
            } else {
                extra = a->natural_width;
#if USE_TRACK_SIZING
                if (demand == TRACK_WORD) extra = measured_size(a, 1, a->min_content);
#endif
                extra += margin_x(&a->s);
            }
            grid_expand(r, extra - (r.count - 1) * gap, demand);
        }
    }
}
#if USE_TRACK_SIZING
// Preserve the minimum while measuring preferred widths. Only distribute
// available space up to those targets, before allocating flexible tracks.
static void grid_preferred(Node *p, int axis, int n, int gap, int available) {
    int words = 0, lines = 0;
    for (int k = 0; k < n; k++) {
        TrackSize *t = grid_sizes + k;
        t->floor = t->size;
        if (t->cap) t->limit = max_i(t->cap - 1, t->size);
        t->intrinsic = t->preferred;
        words |= t->intrinsic == TRACK_WORD;
        lines |= t->intrinsic == TRACK_LINE;
    }
    if (words) grid_intrinsic(p, axis, gap, TRACK_WORD);
    if (lines) grid_intrinsic(p, axis, gap, TRACK_LINE);
    if (available < 0) return;
    for (int k = 0; k < n; k++) {
        TrackSize *t = grid_sizes + k;
        if (!t->preferred) continue;
        t->limit = t->size;
        t->size = t->floor;
    }
    grid_expand((GridRange){0, n}, available, TRACK_WORD);
    for (int k = 0; k < n; k++) {
        TrackSize *t = grid_sizes + k;
        if (t->preferred && t->stretch) t->limit = 16777216;
    }
}
#endif
