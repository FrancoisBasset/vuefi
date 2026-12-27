#pragma once
#if USE_VECTOR
#include "spans.h"
// Bounded 2D context shared by imperative Canvas and SVG lowering. An image
// is straight RGBA so ordinary image layout, clipping and scaling still apply.
#define VERTICES 2048
#define V_MAX_WIDTH 2048
typedef struct {
    Vertex points[VERTICES];
    int count, first;
} Path2D;
typedef struct {
    double a, b, c, d, e, f;
} Affine;
typedef struct {
    double x, y, dx, dy, radius, dr, quadratic;
    Affine pixels;
    int count, radial, fixed, singular, spread;
    double stops[16];
    u32 colors[16];
} Ramp;
typedef struct {
    u32 argb;
    Ramp *ramp;
} Ink;
typedef struct {
    Ink fill, stroke;
    Affine matrix;
    double line, alpha, miter, dash[16], period, offset;
    int join, dashes;
    int align, baseline, cap, composite;
    const Font *font;
    int left, top, right, bottom;
    const u8 *coverage;
    int clip_layer;
} Brush;
typedef struct {
    Image image;
    u8 *data;
    Brush brush, saved[16];
    int depth;
    Path2D path;
    u16 *hits;
    int target;
    u8 *writing;
    int mask_mode;
} Surface;

static Affine identity(void) {
    return (Affine){1, 0, 0, 1, 0, 0};
}
static Vertex v_point(Affine m, double x, double y) {
    return (Vertex){v_bound(m.a * x + m.c * y + m.e, -65536, 65536),
                    v_bound(m.b * x + m.d * y + m.f, -65536, 65536), 0};
}
static Affine v_mul(Affine m, Affine n) {
    Affine r = {m.a * n.a + m.c * n.b, m.b * n.a + m.d * n.b,       m.a * n.c + m.c * n.d,
                m.b * n.c + m.d * n.d, m.a * n.e + m.c * n.f + m.e, m.b * n.e + m.d * n.f + m.f};
    if (!(v_abs(r.a) <= 65536 && v_abs(r.b) <= 65536 && v_abs(r.c) <= 65536 && v_abs(r.d) <= 65536 &&
          v_abs(r.e) <= 1e9 && v_abs(r.f) <= 1e9)) {
        check(0, L"Transform exceeds drawing range");
        return identity();
    }
    return r;
}
static int v_invert(Affine m, Affine *out) {
    double det = m.a * m.d - m.b * m.c;
    if (!(v_abs(det) > 1e-18)) return 0;
    *out = (Affine){m.d / det,
                    -m.b / det,
                    -m.c / det,
                    m.a / det,
                    (m.c * m.f - m.d * m.e) / det,
                    (m.b * m.e - m.a * m.f) / det};
    return 1;
}
static void v_transform(Surface *s, Affine m) {
    s->brush.matrix = v_mul(s->brush.matrix, m);
}
static void v_translate(Surface *s, double x, double y) {
    v_transform(s, (Affine){1, 0, 0, 1, x, y});
}
static void v_scale(Surface *s, double x, double y) {
    v_transform(s, (Affine){x, 0, 0, y, 0, 0});
}
static void v_rotate(Surface *s, double rad) {
    double c = v_cos(rad), sn = v_sin(rad);
    v_transform(s, (Affine){c, sn, -sn, c, 0, 0});
}
static void v_skew(Surface *s, double degrees, int vertical) {
    double t = degrees * (V_PI / 180), c = v_cos(t);
    if (v_abs(c) < 1.0 / 65536) {
        check(0, L"SVG skew angle outside drawing range");
        return;
    }
    double k = v_sin(t) / c;
    v_transform(s, (Affine){1, vertical ? k : 0, vertical ? 0 : k, 1, 0, 0});
}
static void v_reset(Surface *s, int clear) {
    s->brush = (Brush){.matrix = identity(),
                       .fill = {0xff000000},
                       .stroke = {0xff000000},
                       .line = 1,
                       .miter = 10,
                       .alpha = 1,
                       .font = fonts,
                       .right = s->image.width,
                       .bottom = s->image.height};
    s->depth = 0;
    s->path.count = 0;
    s->target = 0;
    s->writing = 0;
    if (clear) {
        usize count = (usize)s->image.width * s->image.height;
        clear_plane(s->data, 4 * count);
        if (s->hits) clear_plane((u8 *)s->hits, 2 * count);
    }
}
static void v_init(Surface *s, u8 *data, int w, int h, u16 *hits) {
    s->data = data;
    s->image = (Image){w, h, data};
    s->hits = hits;
    v_reset(s, 0);
}
static void v_save(Surface *s) {
    if (s->depth == COUNT(s->saved)) {
        check(0, L"Canvas save stack full");
        return;
    }
    s->saved[s->depth++] = s->brush;
}
static void v_restore(Surface *s) {
    if (s->depth) s->brush = s->saved[--s->depth];
}
static void v_font(Surface *s, int size, int bold) {
    for (int i = 0; i < COUNT(fonts); i++)
        if (fonts[i].size == size && fonts[i].bold == bold && !fonts[i].family) {
            s->brush.font = fonts + i;
            return;
        }
    check(0, L"Missing drawing font");
}
static u32 v_alpha(u32 color, double opacity) {
    return (color & 0xffffffu) | ((u32)((color >> 24) * v_bound(opacity, 0, 1) + 0.5) << 24);
}
static u32 v_color(Text str) {
    int rgb = parse_color(str);
    check(rgb >= 0, L"Bound color must be #rrggbb");
    return 0xff000000u | (u32)rgb;
}
#include "gradients.h"
static void v_stop(Ramp *g, double position, u32 argb) {
    if (g->count >= COUNT(g->colors) || !(position >= 0 && position <= 1)) {
        check(0, L"Use up to 16 stops from 0 to 1");
        return;
    }
    int i = g->count++;
    for (; i > 0 && position < g->stops[i - 1]; --i) {
        g->colors[i] = g->colors[i - 1];
        g->stops[i] = g->stops[i - 1];
    }
    g->colors[i] = argb;
    g->stops[i] = position;
}
static u32 v_mix_stop(u32 a, u32 b, u32 weight) {
    u32 alpha = ((a >> 24) * (255 - weight) + (b >> 24) * weight + 127) / 255;
    return (alpha << 24) | (blend(a, b, weight) & 0xffffff);
}
static u32 v_sample(Ink ink, int x, int y) {
    const Ramp *g = ink.ramp;
    if (!g) return ink.argb;
    if (!g->count || g->singular) return 0;
    double t;
    if (!v_ramp_at(g, x + 0.5, y + 0.5, &t)) return 0;
    if (g->spread) {
        // Single period for repeat, alternate direction for reflect.
        double period = g->spread == 1 ? 1 : 2;
        t = v_bound(t, -1e9, 1e9);
        t -= (int)(t / period) * period;
        if (t < 0) t += period;
        if (t > 1) t = 2 - t;
    }
    if (t <= g->stops[0]) return g->colors[0];
    for (int i = 1; i < g->count; i++)
        if (t <= g->stops[i]) {
            double frac = (t - g->stops[i - 1]) / (g->stops[i] - g->stops[i - 1]);
            return v_mix_stop(g->colors[i - 1], g->colors[i], (u32)(frac * 255 + 0.5));
        }
    return g->colors[g->count - 1];
}
static int v_direct(Surface *s) {
    return !s->hits && !s->writing && !s->brush.coverage && !s->brush.composite && s->brush.alpha == 1;
}
static void v_opaque(u8 *p, u32 color) {
    p[0] = (u8)(color >> 16);
    p[1] = (u8)(color >> 8);
    p[2] = (u8)color;
    p[3] = 255;
}
static void v_pixel(Surface *s, int x, int y, u32 color, int coverage, int clear) {
    Brush *b = &s->brush;
    if (x < b->left || x >= b->right || y < b->top || y >= b->bottom) return;
    int k = y * s->image.width + x;
    if (s->writing) {
        // A mask needs only one byte per pixel. Accumulating premultiplied
        // luminance here also lets a black shape punch a hole in a white one.
        int alpha = s->mask_mode == 3 ? coverage : (int)((color >> 24) * b->alpha * coverage / 255 + 0.5);
        int value = 255;
        if (s->mask_mode == 2)
            value = (54 * ((color >> 16) & 255) + 183 * ((color >> 8) & 255) + 19 * (color & 255) + 128) >> 8;
        s->writing[k] = (u8)((alpha * value + (255 - alpha) * s->writing[k] + 127) / 255);
        return;
    }
    if (b->coverage) {
        coverage = (coverage * b->coverage[k] + 127) / 255;
        if (!coverage) return;
    }
    u8 *p = s->data + 4 * k;
    if (clear) {
        p[3] = (u8)(p[3] * (255 - coverage) / 255);
        if (!p[3]) p[0] = p[1] = p[2] = 0;
        if (s->hits) s->hits[k] = 0;
        return;
    }
    int a = b->alpha == 1 ? (int)(((color >> 24) * coverage + 127) / 255)
                          : (int)((color >> 24) * b->alpha * coverage / 255 + 0.5);
    if (a <= 0) return;
    if (b->composite == 1) {
        p[3] = (u8)((p[3] * (255 - a) + 127) / 255);
        if (!p[3]) p[0] = p[1] = p[2] = 0;
        return;
    }
    if (b->composite == 2 && p[3]) {
        if (p[3] == 255) return;
        int next = a * (255 - p[3]), total = p[3] * 255 + next;
        for (int j = 0; j < 3; j++) {
            int channel = (color >> (16 - 8 * j)) & 255;
            p[j] = (u8)((p[j] * p[3] * 255 + channel * next + total / 2) / total);
        }
        p[3] = (u8)((total + 127) / 255);
        return;
    }
    if (s->hits && a >= 8) {
        s->hits[k] = (u16)s->target;
        if (s->target) {
            int *r = nodes[s->target - 1].shape;
            r[1] = min_i(r[1], x);
            r[2] = min_i(r[2], y);
            r[3] = max_i(r[3], x + 1);
            r[4] = max_i(r[4], y + 1);
        }
    }
    if (a == 255 || !p[3]) {
        p[0] = (u8)(color >> 16);
        p[1] = (u8)(color >> 8);
        p[2] = (u8)color;
        p[3] = (u8)a;
        return;
    }
    int prev = p[3] * (255 - a), total = a * 255 + prev;
    for (int j = 0; j < 3; j++) {
        int channel = (color >> (16 - 8 * j)) & 255;
        p[j] = (u8)((channel * a * 255 + p[j] * prev + total / 2) / total);
    }
    p[3] = (u8)((total + 127) / 255);
}
#include "paths.h"
#include "ramp_rows.h"
#include "raster.h"
#include "masks.h"
#include "pixels.h"
#include "svg.h"
#endif
