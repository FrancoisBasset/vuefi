#pragma once
// Negative percentages are resolved only when the parent has a size.
// Keep a generous bound on intermediate layout to contain pathological CSS.
static int bounded(int d, int low, int high, int available) {
    return clamp(d, dimension(low, available, 0), dimension(high, available, 16777216));
}
static int width_of(Node *n, int available, int natural) {
    Style *s = &n->s;
    return bounded(dimension(s->width, available, natural), s->min_width, s->max_width, available);
}
static int height_of(Node *n, int available, int natural) {
    n->limit_h = available;
    Style *s = &n->s;
    return bounded(dimension(s->height, available, natural), s->min_height, s->max_height, available);
}
static int image_height(Node *n) {
    int w = max_i(0, n->w - pad_x(&n->s) - border_x(&n->s));
    return min_i(16777216, (int)((long long)min_i(w, 65536) * n->image->height / max_i(1, n->image->width))) +
           pad_y(&n->s) + border_y(&n->s);
}
static void natural_height(int i, int h, int fixed) {
    Node *n = nodes + i;
    h = clamp(h + pad_y(&n->s), 0, 16777216);
    n->extent = h;
    if (!fixed && !n->s.height) {
        int natural = i || n->kind != BOX ? h : max_i(n->h, h);
        n->h = bounded(natural, n->s.min_height, n->s.max_height, n->limit_h);
    }
}
static int align_of(Node *p, Node *n) {
    return n->s.self != AUTO_ALIGN ? n->s.self : p->s.align;
}
static int aligned(int align, int space, int left, int right) {
    space = max_i(0, space - margin(left) - margin(right));
    if (left == MARGIN_AUTO) return right == MARGIN_AUTO ? space / 2 : space;
    return left + (right == MARGIN_AUTO ? 0 : offset(align, space));
}
static int distribute(int align, int free, int i, int count) {
    if (free <= 0 || count <= 0) return 0;
    long long amount = free;
    if (align == BETWEEN && count > 1) return (int)(amount * i / (count - 1));
    if (align == AROUND) return (int)(amount * (i * 2 + 1) / (count * 2));
    if (align == EVENLY) return (int)(amount * (i + 1) / (count + 1));
    return offset(align, free);
}
typedef struct {
    int x, y, w, h;
} Fit;
// Shared by bitmaps, video, SVG hit regions and background images.
static Fit fit_image(int fit, int w, int h, int iw, int ih) {
    int dw = w, dh = h;
    if (iw <= 0 || ih <= 0 || w <= 0 || h <= 0) return (Fit){0};
    if (fit == 3 || (fit == 4 && iw <= w && ih <= h)) {
        dw = iw;
        dh = ih;
    } else if (fit) {
        if (((long long)w * ih <= (long long)h * iw) != (fit == 2))
            dh = max_i(1, (int)((long long)min_i(65536, w) * ih / iw));
        else
            dw = max_i(1, (int)((long long)min_i(65536, h) * iw / ih));
    }
    return (Fit){(w - dw) / 2, (h - dh) / 2, dw, dh};
}
