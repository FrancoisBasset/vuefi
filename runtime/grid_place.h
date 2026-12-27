#pragma once
// CSS line numbers are one-based. Negative lines count from the last
// explicit line. Values 65..96 encode "span 1" through "span 32".
enum { GRID_COLUMNS = 32, GRID_ROWS = 512 };
static int grid_line(int line) {
    check(line && line >= -33 && line <= 33, L"Grid line outside -33..-1 or 1..33");
    return clamp(line, -33, 33);
}
typedef struct {
    int pos, count;
} GridRange;
typedef struct {
    int start, end;
} GridLines;
// A box never occupies a track and supplies positioned edges at the same
// time. Reuse its slot so a grid needs no extra per-node arena.
typedef union {
    GridRange axis[2];
#if USE_SCROLLING
    GridLines edges[2];
#endif
} GridSlot;
static GridSlot grid_slots[MAX_NODES];
// The occupancy map is only live during placement, before descending into
// nested grids. Only the resulting slot is retained per node.
static u32 occupied[GRID_ROWS];
static GridSlot *grid_slot(Node *n) {
    return grid_slots + (n - nodes);
}
static GridRange grid_range(int first, int last, int explicit_count) {
    int span = max_i(1, max_i(first, last) - 64);
    check(first >= -explicit_count - 1 && last >= -explicit_count - 1,
          L"Negative grid line exceeds explicit tracks");
    check(first <= 64 || last <= 64, L"Specify a single span per grid axis");
    if (first < 0) first += explicit_count + 2;
    if (last < 0) last += explicit_count + 2;
    if (first > 64) first = 0;
    if (last > 64) last = 0;
    if (first && last && first > last) {
        int tmp = last;
        last = first;
        first = tmp;
    }
    if (!first && last) first = last - span;
    if (last && last > first) span = last - first;
    check(first >= 0 && last >= 0 && (!last || first), L"Grid line outside the explicit start");
    return (GridRange){first - 1, span};
}
static const GridArea *named_area(const GridMap *map, int name) {
    if (map)
        for (int k = 0; k < map->n; k++)
            if (map->areas[k].id == name) return map->areas + k;
    check(0, L"Unknown grid-area in parent grid-template-areas");
    return 0;
}
static int grid_try(int x, int y, int w, int h, int reserve) {
    if (x < 0 || y < 0 || x + w > GRID_COLUMNS || y + h > GRID_ROWS) return 0;
    u32 mask = (~(u32)0 >> (GRID_COLUMNS - w)) << x;
    if (!reserve)
        for (int j = y; j < y + h; j++)
            if (occupied[j] & mask) return 0;
    for (int j = y; j < y + h; j++)
        occupied[j] |= mask;
    return 1;
}
static int grid_place(Node *p, int width, int shape[2], int explicit_count[2]) {
    Style *s = &p->s;
    const Grid *g = s->grid;
    const GridMap *map = s->areas;
    int by_column = s->grid_flow & 1, dense = s->grid_flow & 2;
    const int limit[2] = {GRID_COLUMNS, GRID_ROWS};
    const int u = by_column, v = !u;
    int cols = g ? g->n : 0, rows = s->grid_rows ? s->grid_rows->n : 0;
    if (g && g->auto_fit) {
        cols = clamp((width + s->col_gap) / (g->tracks[0].from + s->col_gap), 1, GRID_COLUMNS);
        if (g->auto_fit == 1) {
            int used = 0;
            for (int j = 0; j < p->flow_count; j++) {
                Style *a = &item(p, j)->s;
                used += max_i(1, max_i(a->gc_start, a->gc_end) - 64);
            }
            cols = min_i(cols, max_i(1, used));
        }
    }
    if (map) {
        cols = max_i(cols, map->w);
        rows = max_i(rows, map->h);
    }
    shape[0] = explicit_count[0] = cols;
    shape[1] = explicit_count[1] = rows;
    shape[u] = max_i(1, shape[u]);
    for (int j = 0; j < GRID_ROWS; j++)
        occupied[j] = 0;
    // Fully positioned items can deliberately overlap. Reserve them first,
    // even if an automatic sibling appears earlier in template order.
    for (int j = 0; j < p->flow_count; j++) {
        Node *node = item(p, j);
        Style *a = &node->s;
        GridRange *slot = grid_slot(node)->axis;
        slot[0] = grid_range(a->gc_start, a->gc_end, cols);
        slot[1] = grid_range(a->gr_start, a->gr_end, rows);
        if (a->grid_name) {
            const GridArea *area = named_area(map, a->grid_name);
            if (!area) return 0;
            if (!a->gc_start && !a->gc_end) slot[0] = (GridRange){area->x, area->w};
            if (!a->gr_start && !a->gr_end) slot[1] = (GridRange){area->y, area->h};
        }
        if (fault) return 0;
        if (g && g->auto_fit && slot[0].pos < 0) slot[0].count = min_i(cols, slot[0].count);
        for (int k = 0; k < 2; k++) {
            if (slot[k].pos >= 0 || k == u) shape[k] = max_i(shape[k], max_i(0, slot[k].pos) + slot[k].count);
            if (shape[k] > limit[k]) goto full;
        }
        if (slot[0].pos >= 0 && slot[1].pos >= 0)
            if (!grid_try(slot[0].pos, slot[1].pos, slot[0].count, slot[1].count, 1)) goto full;
    }
    // Place items locked to a row (or column in column flow), then let the
    // main cursor advance across the remaining available cells.
    int cursor[2] = {0};
    for (int pass = 0; pass < 2; pass++) {
        for (int j = 0; j < p->flow_count; j++) {
            GridRange *slot = grid_slot(item(p, j))->axis;
            if ((slot[v].pos < 0) != pass || (slot[u].pos >= 0 && slot[v].pos >= 0)) continue;
            int pos[2] = {0};
            int pinned = slot[u].pos >= 0;
            if (!pass)
                pos[v] = slot[v].pos;
            else if (!dense) {
                pos[u] = cursor[u];
                pos[v] = cursor[v];
                if (pinned && slot[u].pos < pos[u]) pos[v]++;
            }
            if (pinned) pos[u] = slot[u].pos;
            for (;;) {
                if (pos[u] + slot[u].count > (pass ? shape[u] : limit[u])) {
                    if (!pass || pinned) goto full;
                    pos[u] = 0;
                    pos[v]++;
                }
                if (pos[v] + slot[v].count > limit[v]) goto full;
                if (grid_try(pos[0], pos[1], slot[0].count, slot[1].count, 0)) break;
                if (pinned)
                    pos[v]++;
                else
                    pos[u]++;
            }
            for (int k = 0; k < 2; k++) {
                slot[k].pos = pos[k];
                shape[k] = max_i(shape[k], pos[k] + slot[k].count);
            }
            if (pass) {
                cursor[u] = pos[u] + slot[u].count;
                cursor[v] = pos[v];
            }
        }
    }
    return 1;
full:
    check(0, L"Grid exceeds 32 columns or 512 rows");
    return 0;
}
