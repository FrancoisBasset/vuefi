#pragma once
// Each cell paints the pixels strictly inside its own box. Resolve both
// halves against the same candidate pair, even when a spanning cell has
// several neighbors. This also keeps sticky cells in their own paint layer.
enum { CELL_TOP, CELL_RIGHT, CELL_BOTTOM, CELL_LEFT, CELL_STROKE_LIMIT = 32 };
typedef struct {
    int width, pattern, alpha;
    u32 ink;
} CellStroke;
static CellStroke cell_stroke(Node *n, int side) {
    Style *s = &n->s;
    Edge *e = s->edge + side;
    return (CellStroke){clamp(border_at(s, side), 0, CELL_STROKE_LIMIT), border_pattern(s, side),
                        e->stroke_alpha < 0 ? s->stroke_alpha : e->stroke_alpha,
                        e->stroke < 0 ? s->stroke : (u32)e->stroke};
}
static int stroke_priority(CellStroke s) {
    // double, solid, dashed, dotted, none. Hidden vetoes the edge.
    static const int rank[] = {3, 0, 2, 1, 4, 0};
    return s.pattern == 5 ? 1024 : s.width * 5 + rank[s.pattern];
}

typedef struct {
    Node *node;
    int y;
    // Keep vertical segments out of the horizontal strips at a corner.
    // The compiler caps side widths at 32 px.
    u8 covered[2][2][CELL_STROKE_LIMIT];
} CellPaint;

static void cell_segment(CellPaint *paint, int side, int from, int to, int peer, int start) {
    Node *n = paint->node;
    int vertical = side & 1, near = side == CELL_TOP || side == CELL_LEFT;
    int length = vertical ? n->h : n->w, depth = vertical ? n->w : n->h;
    int base = vertical ? paint->y : n->x;
    from = max_i(from, (vertical ? clip.top : clip.left) - base);
    to = min_i(min_i(length, to), (vertical ? clip.bottom : clip.right) - base);
    if (from >= to) return;
    CellStroke s = cell_stroke(n, side);
    if (peer) {
        CellStroke other = cell_stroke(nodes + peer, side ^ 2);
        // Prefer the cell above or to the left on an exact tie.
        if (stroke_priority(other) + near > stroke_priority(s)) s = other;
    }
    if (!s.width || !s.alpha) return;
    int breadth = peer ? (s.width + near) / 2 : s.width;
    breadth = min_i(breadth, (depth + near) / 2);
    for (int k = 0; k < breadth; k++) {
        int cross = near ? k : depth - 1 - k;
        int offset = !peer ? k : near ? s.width / 2 + k : s.width / 2 - k - 1;
        int lo = from, hi = to;
        if (vertical) {
            lo = max_i(lo, paint->covered[0][!near][k]);
            hi = min_i(hi, length - paint->covered[1][!near][k]);
        }
        for (int p = lo; p < hi; p++) {
            if (!vertical) {
                if (p < CELL_STROKE_LIMIT) paint->covered[!near][0][p] = breadth;
                if (length - p <= CELL_STROKE_LIMIT) paint->covered[!near][1][length - 1 - p] = breadth;
            }
            if (border_mark(s.pattern, s.width, start + p, offset))
                dot(n->x + (vertical ? cross : p), paint->y + (vertical ? p : cross), s.ink, s.alpha);
        }
    }
}

static void horizontal_edge(CellPaint *paint, int side, int row) {
    Node *n = paint->node;
    int used = 0;
    if (row) {
        for (int j = n->cell.col; j < n->cell.col + n->cell.cols; j++) {
            int id = occupants[row][j];
            if (!id) continue;
            Node *other = nodes + id;
            int x = other->fx - n->fx, end = min_i(n->w, x + other->w);
            if (end <= used) continue;
            if (x > used) cell_segment(paint, side, used, x, 0, n->fx);
            cell_segment(paint, side, max_i(x, used), end, id, n->fx);
            used = end;
        }
    }
    if (used < n->w) cell_segment(paint, side, used, n->w, 0, n->fx);
}

static void draw_cell_edges(Node *cell, int y) {
    if (cell->parent < 0 || !cell->cell.row) return;
    CellPaint paint = {.node = cell, .y = y};
    horizontal_edge(&paint, CELL_TOP, nodes[cell->parent].cell.col);
    horizontal_edge(&paint, CELL_BOTTOM, nodes[cell->cell.row].cell.row);
    int left = cell->cell.col - 1, right = cell->cell.col + cell->cell.cols;
    int pos = 0, base = nodes[cell->parent].fy;
    for (int r = cell->parent; r; r = nodes[r].cell.row) {
        int next = pos + nodes[r].h;
        cell_segment(&paint, CELL_LEFT, pos, next, left < 0 ? 0 : occupants[r][left], base);
        cell_segment(&paint, CELL_RIGHT, pos, next, right >= TABLE_COLUMNS ? 0 : occupants[r][right], base);
        if (r == cell->cell.row) break;
        pos = next;
    }
}
