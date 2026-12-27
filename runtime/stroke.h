#pragma once
// Build a union of stroke bodies, caps and joins before compositing.
// Four by four coverage samples fit in one word. All surfaces share
// one 64 KiB strip instead of allocating a mask for the whole image.
#define STROKE_ROWS 128
static u16 stroke_bits[16 * V_MAX_WIDTH];
typedef struct {
    Brush *b;
    Affine inv;
    double radius, scale;
    int top, bottom, work, pieces, stride;
    int left[STROKE_ROWS], right[STROKE_ROWS];
} Stroke;
static void stroke_span(Stroke *p, int row, int sample, double left, double right) {
    if (left >= right || right <= p->b->left || left >= p->b->right) return;
    int lo = (int)(v_bound(left, p->b->left, p->b->right) * 4 + 0.5);
    int hi = (int)(v_bound(right, p->b->left, p->b->right) * 4 + 0.5);
    if (hi <= lo) return;
    int a = lo / 4, b = (hi + 3) / 4;
    p->left[row] = min_i(a, p->left[row]);
    p->right[row] = max_i(b, p->right[row]);
    if ((p->work += b - a) > 64000000) {
        check(0, L"Path too complex to stroke");
        return;
    }
    u16 *bits = stroke_bits + row * p->stride;
    int shift = 4 * sample;
    if (a + 1 == b) {
        bits[a] |= (u16)(((1u << (hi - 4 * a)) - (1u << (lo - 4 * a))) << shift);
        return;
    }
    bits[a] |= (u16)((16u - (1u << (lo & 3))) << shift);
    bits[b - 1] |= (u16)(((1u << (hi - 4 * (b - 1))) - 1u) << shift);
    u16 full = (u16)(15u << shift);
    for (int x = a + 1; x < b - 1; x++)
        bits[x] |= full;
}
// All primitives passed here are convex, so a scanline has one interval.
static void stroke_polygon(Stroke *p, const Vertex *v, int count) {
    int lo = p->bottom, hi = p->top;
    for (int i = 0; i < count; i++) {
        lo = min_i(lo, (int)v[i].y);
        hi = max_i(hi, (int)v[i].y + 1);
    }
    lo = max_i(p->top, lo);
    hi = min_i(p->bottom, hi);
    for (int y = lo; y < hi && !fault; y++)
        for (int k = 0; k < 4; k++) {
            double scan = y + (k + 0.5) * 0.25, left = 65536, right = -65536;
            for (int i = 0; i < count; i++) {
                const Vertex a = v[i], b = v[i + 1 == count ? 0 : i + 1];
                if ((scan < a.y) == (scan < b.y)) continue;
                double x = a.x + (scan - a.y) * (b.x - a.x) / (b.y - a.y);
                if (x < left) left = x;
                if (x > right) right = x;
            }
            stroke_span(p, y - p->top, k, left, right);
        }
}
// Project a circle into the current affine space. Its horizontal chords
// follow directly from the two rows of the transformation matrix.
static void stroke_disk(Stroke *p, Vertex center) {
    Affine m = p->b->matrix;
    Vertex q = v_point(m, center.x, center.y);
    double v = m.b * m.b + m.d * m.d;
    double extent = p->radius * __builtin_sqrt(v);
    if (!extent || q.y + extent <= p->top || q.y - extent >= p->bottom) return;
    double slope = (m.a * m.b + m.c * m.d) / v;
    double span = v_abs(m.a * m.d - m.b * m.c) / v;
    int lo = (int)v_bound(q.y - extent, p->top, p->bottom);
    int hi = (int)v_bound(q.y + extent + 1, p->top, p->bottom);
    for (int y = lo; y < hi && !fault; y++)
        for (int k = 0; k < 4; k++) {
            double dy = y + (k + 0.5) * 0.25 - q.y, disc = extent * extent - dy * dy;
            if (disc <= 0) continue;
            double x = q.x + slope * dy, r = span * __builtin_sqrt(disc);
            stroke_span(p, y - p->top, k, x - r, x + r);
        }
}
static void stroke_join(Stroke *p, Vertex at, Vertex before, Vertex after) {
    double dot = before.x * after.x + before.y * after.y;
    if (dot > 0.999999999) return;
    if (!p->b->join) {
        stroke_disk(p, at);
        return;
    }
    double cross = before.x * after.y - before.y * after.x;
    double r = cross < 0 ? p->radius : -p->radius;
    double ax = -before.y * r, ay = before.x * r, bx = -after.y * r, by = after.x * r;
    Affine m = p->b->matrix;
    Vertex v[4] = {v_point(m, at.x, at.y), v_point(m, at.x + ax, at.y + ay)};
    int n = 2;
    if (p->b->join == 2 && 1 + dot > 1e-12 && 2 <= (1 + dot) * p->b->miter * p->b->miter)
        v[n++] = v_point(m, at.x + (ax + bx) / (1 + dot), at.y + (ay + by) / (1 + dot));
    v[n++] = v_point(m, at.x + bx, at.y + by);
    stroke_polygon(p, v, n);
}
static Vertex stroke_advance(Vertex a, Vertex dir, double amount) {
    return (Vertex){a.x + dir.x * amount, a.y + dir.y * amount};
}
static void stroke_piece(Stroke *p, Vertex a, Vertex b, Vertex u, int start, int end) {
    double r = p->radius, dx = u.y * r, dy = -u.x * r;
    if (p->b->cap == 1) {
        if (start) stroke_disk(p, a);
        if (end) stroke_disk(p, b);
    } else if (p->b->cap == 2) {
        if (start) a = stroke_advance(a, u, -r);
        if (end) b = stroke_advance(b, u, r);
    }
    Affine m = p->b->matrix;
    Vertex v[] = {v_point(m, a.x + dx, a.y + dy), v_point(m, b.x + dx, b.y + dy),
                  v_point(m, b.x - dx, b.y - dy), v_point(m, a.x - dx, a.y - dy)};
    stroke_polygon(p, v, 4);
}
static double stroke_distance(Vertex a, Vertex b) {
    double x = a.x - b.x, y = a.y - b.y;
    return __builtin_sqrt(x * x + y * y);
}
static Vertex stroke_unit(Vertex a, Vertex b, double len) {
    return (Vertex){(b.x - a.x) / len, (b.y - a.y) / len};
}
static Vertex stroke_local(Stroke *p, Vertex a) {
    Affine m = p->inv;
    return (Vertex){m.a * a.x + m.c * a.y + m.e, m.b * a.x + m.d * a.y + m.f};
}
static void v_dashes(Surface *s, const double *values, int n) {
    Brush *b = &s->brush;
    b->period = 0;
    for (int i = 0; i < n; i++) {
        if (!(values[i] >= 0 && values[i] <= 1e6)) {
            check(0, L"Dash lengths must be between 0 and 1000000");
            return;
        }
        b->period += values[i];
        b->dash[i] = values[i];
    }
    b->dashes = n;
    if (n & 1) b->period *= 2;
}
static void v_miter(Surface *s, double limit) {
    if (!(limit >= 1 && limit <= 1e4)) {
        check(0, L"Miter limit must be between 1 and 10000");
        return;
    }
    s->brush.miter = limit;
}
static void stroke_contour(Stroke *p, Vertex *v, int n) {
    Brush *b = p->b;
    int dashed = b->period > 0, closed = !dashed && v[n - 1].closed;
    int dash = 0, connected = 0;
    double left = 0;
    if (dashed) {
        double at = b->offset / b->period;
        if (!(v_abs(at) < 1e9)) {
            check(0, L"Dash offset exceeds drawing range");
            return;
        }
        double offset = b->offset - (int)at * b->period;
        if (offset < 0) offset += b->period;
        while (offset > 0 && offset >= b->dash[dash % b->dashes] && dash < 2 * b->dashes) {
            offset -= b->dash[dash % b->dashes];
            dash++;
        }
        left = (b->dash[dash % b->dashes] - offset) * p->scale;
        if (left < 0) left = 0;
    }
    Vertex last = stroke_local(p, v[0]), prev = {0};
    int end = n - 1;
    while (end > 0 && stroke_distance(stroke_local(p, v[end]), stroke_local(p, v[end - 1])) < 1e-10)
        end--;
    if (!end) {
        if (b->cap && !(dash & 1)) stroke_piece(p, last, last, (Vertex){1, 0}, 1, 1);
        return;
    }
    if (closed) {
        Vertex q = stroke_local(p, v[end - 1]);
        prev = stroke_unit(q, last, stroke_distance(q, last));
        connected = 1;
    }
    for (int j = 1; j <= end && !fault; j++) {
        Vertex a = last, z = stroke_local(p, v[j]);
        double length = stroke_distance(a, z);
        if (length < 1e-10) continue;
        last = z;
        Vertex u = stroke_unit(a, z, length);
        double pos = 0;
        while (pos < length && !fault) {
            if (++p->pieces > 16384) {
                check(0, L"Path has too many dashes");
                return;
            }
            int rest = !dashed || left >= length - pos;
            int stop = dashed && left <= length - pos;
            double next = rest ? length : pos + left;
            if (!(dash & 1)) {
                if (connected) stroke_join(p, a, prev, u);
                int finish = stop || (!closed && j == end && rest);
                stroke_piece(p, stroke_advance(a, u, pos), stroke_advance(a, u, next), u, !connected, finish);
                connected = !finish;
                prev = u;
            } else
                connected = 0;
            if (stop)
                left = b->dash[(++dash) % b->dashes] * p->scale;
            else if (dashed)
                left -= next - pos;
            pos = next;
        }
    }
}
static void v_stroke_path(Surface *s, double nominal) {
    Path2D *path = &s->path;
    Brush *b = &s->brush;
    Stroke p = {.b = b, .radius = b->line / 2, .scale = 1};
    if (fault || path->count < 2 || !p.radius || !v_invert(b->matrix, &p.inv)) return;
    if (!(nominal >= 0 && nominal <= 1e6)) {
        check(0, L"Invalid SVG pathLength");
        return;
    }
    v_ramp_prepare(b->stroke, b->matrix);
    int direct = v_direct(s);
    int top = b->bottom, bottom = b->top;
    double length = 0;
    for (int i = 0; i < path->count; i++) {
        Vertex v = path->points[i];
        top = min_i(top, (int)v.y);
        bottom = max_i(bottom, (int)v.y);
        if (nominal && b->period && i && !v.move)
            length += stroke_distance(stroke_local(&p, path->points[i - 1]), stroke_local(&p, v));
    }
    if (nominal && length) p.scale = length / nominal;
    double extent = p.radius * __builtin_sqrt(b->matrix.b * b->matrix.b + b->matrix.d * b->matrix.d);
    int pad = (int)v_bound(extent * (b->join == 2 && b->miter > 1.5 ? b->miter : 1.5) + 2, 2, 131072);
    top = max_i(b->top, top - pad);
    bottom = min_i(b->bottom, bottom + pad);
    // Narrow canvases can process more scanlines in the same fixed strip.
    p.stride = s->image.width;
    int rows = min_i(STROKE_ROWS, COUNT(stroke_bits) / p.stride);
    for (p.top = top; p.top < bottom && !fault; p.top += rows) {
        p.bottom = min_i(bottom, p.top + rows);
        p.pieces = 0;
        for (int i = 0; i < p.bottom - p.top; i++) {
            p.left[i] = b->right;
            p.right[i] = b->left;
        }
        for (int first = 0; first < path->count && !fault;) {
            int end = first + 1;
            while (end < path->count && !path->points[end].move)
                end++;
            if (end - first > 1) stroke_contour(&p, path->points + first, end - first);
            first = end;
        }
        for (int y = p.top; y < p.bottom; y++) {
            int row = y - p.top;
            for (int x = p.left[row]; x < p.right[row]; x++) {
                int bits = stroke_bits[row * p.stride + x];
                if (!bits) continue;
                stroke_bits[row * p.stride + x] = 0;
                if (fault) continue;
                u32 color = v_sample(b->stroke, x, y);
                if (direct && bits == 65535 && (color >> 24) == 255)
                    v_opaque(s->data + 4 * (y * s->image.width + x), color);
                else {
                    int alpha = (__builtin_popcount((unsigned)bits) * 255 + 8) / 16;
                    v_pixel(s, x, y, color, alpha, 0);
                }
            }
        }
    }
}
static void v_stroke(Surface *s) {
    v_stroke_path(s, 0);
}
