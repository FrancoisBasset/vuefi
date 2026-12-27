#pragma once
// Four vertical samples and exact horizontal coverage per scanline. A
// single scratch buffer is shared by all surfaces on the UEFI event thread.
typedef struct {
    double x;
    int direction;
} Crossing;
static Crossing crossings[VERTICES];
static u16 coverage_row[V_MAX_WIDTH + 2];
// Bucket edges once by their first covered scanline. A typical circle
// then visits two live edges per subsample instead of the full polygon.
// Index zero terminates a list. Indices in the lists are one based.
typedef struct {
    u16 end, last, next;
} ScanEdge;
static u16 buckets[V_MAX_WIDTH];
static ScanEdge edges[VERTICES + 1];
static void v_span(Brush *b, double x0, double x1) {
    if (x1 <= b->left || x0 >= b->right || x0 >= x1) return;
    int start = max_i(b->left * 64, (int)(x0 * 64 + 0.5));
    int end = min_i(b->right * 64, (int)(x1 * 64 + 0.5));
    // Signed differences modulo 65536. A prefix sum of the four
    // subscans below reconstructs the same 0..256 coverage per pixel.
    int a = start >> 6, z = end >> 6;
    coverage_row[a] += (u16)(64 - (start & 63));
    coverage_row[a + 1] += (u16)(start & 63);
    coverage_row[z] -= (u16)(64 - (end & 63));
    coverage_row[z + 1] -= (u16)(end & 63);
}
static void v_fill(Surface *s, int odd, int clear) {
    Path2D *p = &s->path;
    Brush *b = &s->brush;
    if (p->count < 3 || fault) return;
    v_ramp_prepare(b->fill, b->matrix);
    int top = b->bottom, bottom = b->top, first = 0;
    int left = b->right, right = b->left;
    memset(buckets, 0, s->image.height * sizeof(*buckets));
    for (int j = 0; j < p->count; j++) {
        Vertex a = p->points[j];
        if (a.move) first = j;
        int end = j + 1 == p->count || p->points[j + 1].move ? first : j + 1;
        Vertex d = p->points[end];
        if (a.y == d.y) continue;
        int from = max_i(b->top, min_i((int)a.y, (int)d.y));
        int to = min_i(b->bottom, max_i((int)a.y, (int)d.y) + 1);
        if (to <= from) continue;
        edges[j + 1] = (ScanEdge){end, to, buckets[from]};
        buckets[from] = j + 1;
        top = min_i(top, from);
        bottom = max_i(bottom, to);
        left = min_i(left, min_i((int)a.x, (int)d.x));
        right = max_i(right, max_i((int)a.x, (int)d.x) + 1);
    }
    left = max_i(left, b->left);
    right = min_i(right, b->right);
    if (right <= left) return;
    FastRamp ramp;
    int fast = v_ramp_table(&ramp, b->fill, right - left, bottom - top);
    int direct = !clear && v_direct(s);
    int swaps = 0;
    u16 head = 0;
    for (int y = top; y < bottom; y++) {
        memset(coverage_row + left, 0, (right - left + 2) * sizeof(u16));
        for (u16 k = buckets[y]; k;) {
            u16 next = edges[k].next;
            edges[k].next = head;
            head = k;
            k = next;
        }
        for (u16 *at = &head; *at;) {
            ScanEdge *edge = edges + *at;
            if (y >= edge->last)
                *at = edge->next;
            else
                at = &edge->next;
        }
        for (int sample = 0; sample < 4; sample++) {
            double line = y + 0.125 + sample * 0.25;
            int n = 0;
            for (u16 j = head; j; j = edges[j].next) {
                Vertex a = p->points[j - 1], d = p->points[edges[j].end];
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
        if (fast) v_ramp_row(&ramp, y);
        u16 level = 0;
        for (int x = left; x < right; x++) {
            level += coverage_row[x];
            if (!level) continue;
            u32 color = fast ? v_ramp_pixel(&ramp, x, y) : v_sample(b->fill, x, y);
            if (direct && level >= 255 && (color >> 24) == 255)
                v_opaque(s->data + 4 * (y * s->image.width + x), color);
            else
                v_pixel(s, x, y, color, min_i(255, level), clear);
        }
    }
}
#include "stroke.h"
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
            v_ramp_prepare(s->brush.fill, m);
            FastRamp ramp;
            int fast = type != 2 && v_ramp_table(&ramp, s->brush.fill, right - left, bottom - top);
            int direct = type != 2 && v_direct(s);
            for (int j = top; j < bottom; j++) {
                if (fast) v_ramp_row(&ramp, j);
                if (type == 2 && !s->hits && !s->brush.coverage && !s->writing)
                    memset(s->data + 4 * (j * s->image.width + left), 0, 4 * (right - left));
                else
                    for (int i = left; i < right; i++) {
                        u32 color = fast ? v_ramp_pixel(&ramp, i, j) : v_sample(s->brush.fill, i, j);
                        if (direct && (color >> 24) == 255)
                            v_opaque(s->data + 4 * (j * s->image.width + i), color);
                        else
                            v_pixel(s, i, j, color, 255, type == 2);
                    }
            }
            return;
        }
    }
    // fillRect and strokeRect must leave the current path untouched.
    static Path2D previous;
    int count = s->path.count, first = s->path.first;
    memcpy(previous.points, s->path.points, sizeof(Vertex) * count);
    s->path.count = 0;
    v_rect(s, x, y, w, h);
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
    if (mask) v_ramp_prepare(outline ? s->brush.stroke : s->brush.fill, m);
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
    for (; *str; str += glyph_units(str))
        width += glyph(s->brush.font, code_point(str))->advance;
    return width;
}
static void v_text(Surface *s, Text str, double x, double y, int outline) {
    const Font *font = s->brush.font;
    if (s->brush.align) x -= v_measure(s, str) * s->brush.align / 2.0;
    if (s->brush.baseline == 1) y += font->size * 0.78;
    if (s->brush.baseline == 2) y += font->size * 0.37;
    if (s->brush.baseline == 3) y -= font->size * 0.18;
    while (*str) {
        const Glyph *g = glyph(font, code_point(str));
        str += glyph_units(str);
        Image bitmap = {g->width, g->height, 0};
        v_bitmap(s, &bitmap, font->alpha + g->start, 0, 0, g->width, g->height, x + g->x, y + g->y, g->width,
                 g->height, outline);
        x += g->advance;
    }
}
