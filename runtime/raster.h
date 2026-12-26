#pragma once
// Four vertical samples and exact horizontal coverage per scanline. A
// single scratch buffer is shared by all surfaces on the UEFI event thread.
typedef struct {
    double x;
    int direction;
} Crossing;
static Crossing crossings[VERTICES];
static u16 coverage_row[V_MAX_WIDTH];
static void v_span(Brush *b, double x0, double x1) {
    if (x1 <= b->left || x0 >= b->right || x0 >= x1) return;
    int start = max_i(b->left * 64, (int)(x0 * 64 + 0.5));
    int end = min_i(b->right * 64, (int)(x1 * 64 + 0.5));
    for (int x = start >> 6; x * 64 < end; x++)
        coverage_row[x] += (u16)(min_i(end, (x + 1) * 64) - max_i(start, x * 64));
}
static void v_fill(Surface *s, int odd, int clear) {
    Path2D *p = &s->path;
    Brush *b = &s->brush;
    if (p->count < 3 || fault) return;
    int top = b->bottom, bottom = b->top;
    for (int j = 0; j < p->count; j++) {
        top = min_i(top, (int)p->points[j].y);
        bottom = max_i(bottom, (int)p->points[j].y + 1);
    }
    top = max_i(b->top, top);
    bottom = min_i(b->bottom, bottom);
    int swaps = 0;
    for (int y = top; y < bottom; y++) {
        memset(coverage_row, 0, s->image.width * sizeof(u16));
        for (int sample = 0; sample < 4; sample++) {
            double line = y + 0.125 + sample * 0.25;
            int n = 0, first = 0;
            for (int j = 0; j < p->count; j++) {
                Vertex a = p->points[j];
                if (a.move) first = j;
                Vertex d = p->points[j + 1 == p->count || p->points[j + 1].move ? first : j + 1];
                if ((a.y > line) == (d.y > line)) continue;
                double hit = a.x + (line - a.y) * (d.x - a.x) / (d.y - a.y);
                int k = n++;
                while (k && crossings[k - 1].x > hit) {
                    if (++swaps > 8000000) {
                        check(0, L"Path too complex to fill");
                        return;
                    }
                    crossings[k] = crossings[k - 1];
                    --k;
                }
                crossings[k] = (Crossing){hit, a.y < d.y ? 1 : -1};
            }
            int winding = 0;
            double start = 0;
            for (int j = 0; j < n; j++) {
                int before = odd ? winding & 1 : winding;
                winding += crossings[j].direction;
                int after = odd ? winding & 1 : winding;
                if (!before && after) start = crossings[j].x;
                if (before && !after) v_span(b, start, crossings[j].x);
            }
        }
        for (int x = b->left; x < b->right; x++)
            if (coverage_row[x])
                v_pixel(s, x, y, v_sample(b->fill, x, y), min_i(255, coverage_row[x]), clear);
    }
}
static void v_stroke(Surface *s) {
    Path2D *p = &s->path;
    Brush *b = &s->brush;
    Affine m = b->matrix;
    double radius = v_bound(b->line * 0.5 * __builtin_sqrt(v_abs(m.a * m.d - m.b * m.c)), 0, 512);
    if (!radius || fault) return;
    int pad = (int)radius + 2;
    int work = 0;
    for (int j = 1; j < p->count; j++) {
        Vertex a = p->points[j - 1], z = p->points[j];
        if (z.move) continue;
        double dx = z.x - a.x, dy = z.y - a.y, len = dx * dx + dy * dy;
        if (!len) continue;
        int start = a.move, finish = j + 1 == p->count || p->points[j + 1].move;
        double extend = b->cap == 2 ? radius / __builtin_sqrt(len) : 0;
        int left = max_i(b->left, min_i((int)a.x, (int)z.x) - pad);
        int right = min_i(b->right, max_i((int)a.x, (int)z.x) + pad);
        int top = max_i(b->top, min_i((int)a.y, (int)z.y) - pad);
        int bottom = min_i(b->bottom, max_i((int)a.y, (int)z.y) + pad);
        for (int y = top; y < bottom; y++) {
            int l = left, r = right;
            if (v_abs(dy) > 0.1) {
                double x = a.x + (y + 0.5 - a.y) * dx / dy;
                double side = pad * (1 + v_abs(dx / dy));
                l = max_i(l, (int)v_bound(x - side, -65536, 65536));
                r = min_i(r, (int)v_bound(x + side + 1, -65536, 65536));
            }
            work += max_i(0, r - l);
            if (work > 16000000) {
                check(0, L"Path too complex to stroke");
                return;
            }
            for (int x = l; x < r; x++) {
                double u = x + 0.5 - a.x, v = y + 0.5 - a.y, t = (u * dx + v * dy) / len;
                if (b->cap != 1 && ((t < -extend && start) || (t > 1 + extend && finish))) continue;
                t = v_bound(t, start ? -extend : 0, finish ? 1 + extend : 1);
                u -= dx * t;
                v -= dy * t;
                double weight = radius + 0.5 - __builtin_sqrt(u * u + v * v);
                if (weight > 0)
                    v_pixel(s, x, y, v_sample(b->stroke, x, y), (int)(v_bound(weight, 0, 1) * 255 + 0.5), 0);
            }
        }
    }
}
static void v_box(Surface *s, double x, double y, double w, double h, int type) {
    if (!w || !h || fault) return;
    Affine m = s->brush.matrix;
    if (!m.b && !m.c && type != 1) {
        Vertex a = v_point(m, x, y), b = v_point(m, x + w, y + h);
        if ((int)a.x == a.x && (int)a.y == a.y && (int)b.x == b.x && (int)b.y == b.y) {
            int left = max_i(s->brush.left, min_i((int)a.x, (int)b.x));
            int right = min_i(s->brush.right, max_i((int)a.x, (int)b.x));
            int top = max_i(s->brush.top, min_i((int)a.y, (int)b.y));
            int bottom = min_i(s->brush.bottom, max_i((int)a.y, (int)b.y));
            if (left >= right) return;
            for (int j = top; j < bottom; j++) {
                if (type == 2 && !s->hits && !s->brush.coverage && !s->writing)
                    memset(s->data + 4 * (j * s->image.width + left), 0, 4 * (right - left));
                else
                    for (int i = left; i < right; i++)
                        v_pixel(s, i, j, v_sample(s->brush.fill, i, j), 255, type == 2);
            }
            return;
        }
    }
    // fillRect and strokeRect must leave the current path untouched.
    static Path2D previous;
    int count = s->path.count, first = s->path.first;
    memcpy(previous.points, s->path.points, sizeof(Vertex) * count);
    s->path.count = 0;
    v_rect(s, x, y, w, h, 0);
    if (type == 1)
        v_stroke(s);
    else
        v_fill(s, 0, type == 2);
    memcpy(s->path.points, previous.points, sizeof(Vertex) * count);
    s->path.count = count;
    s->path.first = first;
}
static void v_bitmap(Surface *s, const Image *im, const u8 *mask, double sx, double sy, double sw, double sh,
                     double x, double y, double w, double h, int outline) {
    if (!w || !h || !sw || !sh || fault) return;
    Affine m = s->brush.matrix;
    double det = m.a * m.d - m.b * m.c;
    if (v_abs(det) < 1e-8) return;
    int l = s->image.width, r = 0, t = s->image.height, b = 0;
    for (int k = 0; k < 4; k++) {
        Vertex v = v_point(m, x + (k & 1 ? w : 0), y + (k & 2 ? h : 0));
        l = min_i(l, (int)v.x);
        r = max_i(r, (int)v.x + 1);
        t = min_i(t, (int)v.y);
        b = max_i(b, (int)v.y + 1);
    }
    l = max_i(s->brush.left, l);
    r = min_i(s->brush.right, r);
    t = max_i(s->brush.top, t);
    b = min_i(s->brush.bottom, b);
    for (int j = t; j < b; j++)
        for (int i = l; i < r; i++) {
            double u = i + 0.5 - m.e, v = j + 0.5 - m.f;
            double a = ((m.d * u - m.c * v) / det - x) / w, d = ((m.a * v - m.b * u) / det - y) / h;
            if (a < 0 || a >= 1 || d < 0 || d >= 1) continue;
            double px = sx + a * sw, py = sy + d * sh;
            if (px < 0 || px >= im->width || py < 0 || py >= im->height) continue;
            int k = (int)py * im->width + (int)px;
            if (mask) {
                int alpha = mask[k];
                if (outline) {
                    int inside = 255;
                    for (int yy = -1; yy <= 1; yy++)
                        for (int xx = -1; xx <= 1; xx++) {
                            int q = (int)px + xx, z = (int)py + yy;
                            inside = min_i(inside, q < 0 || q >= im->width || z < 0 || z >= im->height
                                                       ? 0
                                                       : mask[z * im->width + q]);
                        }
                    alpha -= inside;
                }
                v_pixel(s, i, j, v_sample(outline ? s->brush.stroke : s->brush.fill, i, j), alpha, 0);
            } else {
                const u8 *color = im->rgba + 4 * k;
                v_pixel(s, i, j, ((u32)color[3] << 24) | (color[0] << 16) | (color[1] << 8) | color[2], 255,
                        0);
            }
        }
}
static int v_measure(Surface *s, Text str) {
    int width = 0;
    while (*str)
        width += glyph(s->brush.font, *str++)->advance;
    return width;
}
static void v_text(Surface *s, Text str, double x, double y, int outline) {
    const Font *font = s->brush.font;
    if (s->brush.align) x -= v_measure(s, str) * s->brush.align / 2.0;
    if (s->brush.baseline == 1) y += font->size * 0.78;
    if (s->brush.baseline == 2) y += font->size * 0.37;
    if (s->brush.baseline == 3) y -= font->size * 0.18;
    while (*str) {
        const Glyph *g = glyph(font, *str++);
        Image bitmap = {g->width, g->height, 0};
        v_bitmap(s, &bitmap, font->alpha + g->start, 0, 0, g->width, g->height, x + g->x, y + g->y, g->width,
                 g->height, outline);
        x += g->advance;
    }
}
