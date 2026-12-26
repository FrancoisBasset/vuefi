#pragma once
// The four widths are in CSS order (top, right, bottom, left). A normalized
// distance selects one side at a corner so alpha is never applied twice.
typedef struct {
    int width[4];
    int iw, ih;
} Edges;
static Edges shape_edges(Style *s, int w, int h) {
    Edges edges = {.iw = w - border_x(s), .ih = h - border_y(s)};
    for (int i = 0; i < 4; i++)
        edges.width[i] = border_at(s, i);
    return edges;
}
static int border_mark(int pattern, int width, int along, int depth) {
    if (pattern == 2) return along % (width * 5) < width * 3;
    if (pattern == 3) {
        int dx = 2 * (along % (width * 2)) + 1 - width, dy = 2 * min_i(depth, width - 1) + 1 - width;
        return dx * dx + dy * dy <= width * width;
    }
    if (pattern == 4 && width >= 3) {
        int band = (width + 1) / 3;
        return depth < band || depth >= width - band;
    }
    return 1;
}
static void edge_pixel(Style *s, Edges *e, int x, int y, int i, int j, int w, int h, int radius, int alpha) {
    int dx = i - e->width[3], dy = j - e->width[0];
    if (dx >= 0 && dy >= 0 && dx < e->iw && dy < e->ih) {
        if (!radius) return;
        int inset = max_i(e->width[i < w / 2 ? 3 : 1], e->width[j < h / 2 ? 0 : 2]);
        int inner = coverage(dx, dy, e->iw, e->ih, clamp(radius - inset, 0, min_i(e->iw, e->ih) / 2));
        alpha = min_i(alpha, 255 - inner);
        if (!alpha) return;
    }
    int depth[4] = {j, w - i - 1, h - j - 1, i};
    int side = -1;
    for (int k = 0; k < 4; k++) {
        if (!e->width[k]) continue;
        if (side < 0 || (depth[k] * 2 + 1) * e->width[side] < (depth[side] * 2 + 1) * e->width[k]) side = k;
    }
    if (side < 0 || !border_mark(border_pattern(s, side), e->width[side], (side & 1) ? j : i, depth[side]))
        return;
    Edge *paint = s->edge + side;
    int a = paint->stroke_alpha < 0 ? s->stroke_alpha : paint->stroke_alpha;
    dot(x + i, y + j, paint->stroke < 0 ? s->stroke : (u32)paint->stroke, alpha * a / 255);
}
