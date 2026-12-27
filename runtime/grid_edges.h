#pragma once
// Absolute boxes cannot reserve cells or grow the grid. Resolve their lines
// after track distribution, while the shared track buffer is still valid.
// "auto" edges are deferred until we know the final padding box dimensions.
static GridLines grid_line_edges(int start, int end, int n, int explicit_count) {
    if (start < 0) start = max_i(0, start + explicit_count + 2);
    if (end < 0) end = max_i(0, end + explicit_count + 2);
    if (start > 64) start = end && end <= 64 ? max_i(0, end - (start - 64)) : 0;
    if (end > 64) end = start ? start + end - 64 : 0;
    if (start > n + 1) start = 0;
    if (end > n + 1) end = 0;
    if (start && end && start > end) {
        int temp = start;
        start = end;
        end = temp;
    }
    if (start == end) end = 0;
    // A gutter is between lines. A start edge is after its gutter and
    // an end edge before it, including distributed alignment space.
    int first = INSET_AUTO, last = INSET_AUTO;
    if (n && start)
        first = start <= n ? grid_sizes[start - 1].pos : grid_sizes[n - 1].pos + grid_sizes[n - 1].size;
    if (n && end) last = end == 1 ? grid_sizes[0].pos : grid_sizes[end - 2].pos + grid_sizes[end - 2].size;
    return (GridLines){first, last};
}
static void grid_edges(Node *p, int axis, int n, int explicit_count) {
    int index = (int)(p - nodes);
    if (index && p->s.position == POS_STATIC && index != root_modal) return;
    // Walk through static wrappers, never through an intervening containing
    // block. This also keeps an inner static grid from overwriting the edges.
    for (int j = index + 1; j < p->end;) {
        Node *a = nodes + j;
        Style *s = &a->s;
        if (!a->hidden && j != root_modal && s->position == POS_STATIC) {
            j++;
            continue;
        }
        j = a->end;
        if (a->hidden || s->position != POS_ABSOLUTE) continue;
        int start = axis ? s->gr_start : s->gc_start, end = axis ? s->gr_end : s->gc_end;
        if (s->grid_name && !start && !end) {
            const GridArea *area = named_area(p->s.areas, s->grid_name);
            if (!area) return;
            start = 1 + (axis ? area->y : area->x);
            end = start + (axis ? area->h : area->w);
        }
        grid_slot(a)->edges[axis] = grid_line_edges(start, end, n, explicit_count);
    }
}
