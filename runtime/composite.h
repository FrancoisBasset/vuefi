#pragma once
#if USE_COMPOSITE
// Isolate a subtree, then map its pixels back to the screen. A stack
// of compact rectangles handles nested transformations and group opacity.
// The firmware grows the retained storage only at a new high-water mark.
typedef struct {
    int node, x, y, w, h, offset;
} Layer;
static Layer layers[48];
static int layer_space, layer_used;
static u32 *layer_data;
static int grow_layers(int need);

typedef struct {
    double cx, cy, c, s, scale_x, scale_y, skew_x, skew_y;
} Mapping;
static int transformed(Style *s) {
    return s->rotation % 36000 || s->sx != 1000 || s->sy != 1000 || s->skew_x || s->skew_y;
}
static Mapping mapping(Node *n) {
    Style *s = &n->s;
    double angle = s->rotation * V_PI / 18000;
    return (Mapping){n->x + n->w * (s->origin_x / 1000.0),
                     n->y - scroll + n->h * (s->origin_y / 1000.0),
                     v_cos(angle),
                     v_sin(angle),
                     s->sx / 1000.0,
                     s->sy / 1000.0,
                     s->skew_x / 10000.0,
                     s->skew_y / 10000.0};
}
static int inverse(Mapping m, double *x, double *y) {
    if (!m.scale_x || !m.scale_y) return 0;
    double dx = *x - m.cx, dy = *y - m.cy;
    // Undo rotation, then the two shears in reverse order, then scale.
    double u = dx * m.c + dy * m.s, v = dy * m.c - dx * m.s;
    u -= m.skew_x * v;
    v -= m.skew_y * u;
    *x = m.cx + u / m.scale_x;
    *y = m.cy + v / m.scale_y;
    return *x >= 0 && *y >= 0 && *x < sys.width && *y < sys.height;
}
static int local_coordinates(Node *n, double *x, double *y) {
    if (n->parent >= 0 && !local_coordinates(nodes + n->parent, x, y)) return 0;
    return !transformed(&n->s) || inverse(mapping(n), x, y);
}
static int filtered(Style *s) {
    return s->brightness != 1000 || s->contrast != 1000 || s->gray || s->sepia || s->saturate != 1000 ||
           s->invert || s->hue || s->drop;
}
static int tone(Style *s, int v) {
    if (s->invert) v = v + (255 - 2 * v) * s->invert / 1000;
    v = clamp((v - 128) * s->contrast / 1000 + 128, 0, 255);
    return clamp(v * s->brightness / 1000, 0, 255);
}
static u32 filter_rgb(Style *s, u32 pix) {
    int r = pix >> 16 & 255, g = pix >> 8 & 255, b = pix & 255;
#if USE_HUE
    if (s->hue) {
        const int *m = s->hue->m;
        int original_r = r, original_g = g;
        r = clamp((r * m[0] + g * m[1] + b * m[2] + 5000) / 10000, 0, 255);
        g = clamp((original_r * m[3] + g * m[4] + b * m[5] + 5000) / 10000, 0, 255);
        b = clamp((original_r * m[6] + original_g * m[7] + b * m[8] + 5000) / 10000, 0, 255);
    }
#endif
    int light = (54 * r + 183 * g + 19 * b + 128) / 256;
    int mix = (1000 - s->gray) * s->saturate / 1000;
    r = clamp(light + (r - light) * mix / 1000, 0, 255);
    g = clamp(light + (g - light) * mix / 1000, 0, 255);
    b = clamp(light + (b - light) * mix / 1000, 0, 255);
    if (s->sepia) {
        int red = min_i(255, (393 * r + 769 * g + 189 * b) / 1000);
        int green = min_i(255, (349 * r + 686 * g + 168 * b) / 1000);
        int blue = min_i(255, (272 * r + 534 * g + 131 * b) / 1000);
        r += (red - r) * s->sepia / 1000;
        g += (green - g) * s->sepia / 1000;
        b += (blue - b) * s->sepia / 1000;
    }
    return (tone(s, r) << 16) | (tone(s, g) << 8) | tone(s, b);
}
// Sliding box filter, in premultiplied components to avoid dark fringes.
typedef struct {
    int a, r, g, b;
} Sum;
static void accumulate(Sum *sum, u32 pixel, int sign) {
    int alpha = (int)(pixel >> 24) * sign;
    sum->a += alpha;
    sum->r += alpha * ((pixel >> 16) & 255);
    sum->g += alpha * ((pixel >> 8) & 255);
    sum->b += alpha * (pixel & 255);
}
static void blur_line(u32 *data, int count, int stride, int radius) {
    u32 recent[65];
    Sum sum = {0};
    for (int j = 0; j < min_i(count, radius); j++)
        accumulate(&sum, data[j * stride], 1);
    for (int j = 0; j < count; j++) {
        if (j > radius) accumulate(&sum, recent[(j - radius - 1) % COUNT(recent)], -1);
        if (j + radius < count) accumulate(&sum, data[(j + radius) * stride], 1);
        recent[j % COUNT(recent)] = data[j * stride];
        data[j * stride] = !sum.a ? 0
                                  : ((u32)(sum.a / (radius * 2 + 1)) << 24) | ((sum.r / sum.a) << 16) |
                                        ((sum.g / sum.a) << 8) | (sum.b / sum.a);
    }
}
static void blur_surface(u32 *data, int w, int h, int radius) {
    if (!radius) return;
    for (int j = 0; j < h; j++)
        blur_line(data + j * w, w, 1, radius);
    for (int i = 0; i < w; i++)
        blur_line(data + i, h, w, radius);
}
#if USE_DROP_SHADOW
#include "drops.h"
#endif
static void limit_clip(void) {
    if (!layer_depth) return;
    Layer *l = layers + layer_depth - 1;
    clip.left = max_i(clip.left, l->x);
    clip.top = max_i(clip.top, l->y);
    clip.right = min_i(clip.right, l->x + l->w);
    clip.bottom = min_i(clip.bottom, l->y + l->h);
}
static void begin_layer(int index) {
    Node *n = nodes + index;
    Style *s = &n->s;
    if (!n->alpha || (s->opacity == 255 && !transformed(s) && !filtered(s) && !s->filter_blur)) return;
    int left = sys.width, right = 0, top = sys.height, bottom = 0;
    for (int j = index; j < n->end; j++) {
        Node *a = nodes + j;
        if (a->hidden) continue;
        int pad = 6 + a->s.outline_width + s->filter_blur;
#if USE_OUTLINES
        pad += max_i(0, a->s.outline_offset);
#endif
        if (s->drop) pad += s->drop->pad;
        if (a->s.shadow) pad += a->s.shadow->pad;
        if (a->s.text_shadow) pad += a->s.text_shadow->pad;
        if (a->role == ROLE_ITEM) pad += 128;
        if (j > index && transformed(&a->s)) pad += max_i(a->w, a->h);
        left = min_i(left, a->x - pad);
        top = min_i(top, a->y - scroll - pad);
        right = max_i(right, a->x + a->w + pad);
        bottom = max_i(bottom, a->y - scroll + a->h + pad);
    }
    left = max_i(0, left);
    top = max_i(0, top);
    right = min_i(sys.width, right);
    bottom = min_i(sys.height, bottom);
    int w = right - left, h = bottom - top;
    if (w <= 0 || h <= 0) return;
    // A drop shadow temporarily needs a second mask while this layer
    // closes. Nested children can reuse that area until then.
    int required = w * h * (s->drop ? 2 : 1);
    if (layer_depth >= COUNT(layers) ||
        (required > layer_space - layer_used && !grow_layers(layer_used + required))) {
        check(0, L"Reduce nested CSS surface sizes");
        return;
    }
    layers[layer_depth++] = (Layer){index, left, top, w, h, layer_used};
    for (int j = top; j < bottom; j++) {
        u32 *dst = pixels + j * sys.width + left;
        copy_pixels(layer_data + layer_used, dst, w);
        fill_pixels(dst, w, 0);
        layer_used += w;
    }
}
static void finish_layer(void) {
    Layer l = layers[--layer_depth];
    Node *n = nodes + l.node;
    Style *s = &n->s;
    layer_used = l.offset;
    u32 *src = layer_data + l.offset;
    // An opacity-only layer is already aligned with its destination.
    // Avoid swapping two images and performing an inverse transform at
    // every pixel. Outside the parent clip we must restore the backdrop.
    if (!layer_depth && !transformed(s) && !filtered(s) && !s->filter_blur) {
        int left = clamp(n->clip_left - l.x, 0, l.w);
        int right = clamp(n->clip_right - l.x, left, l.w);
        for (int j = 0; j < l.h; j++) {
            u32 *row = pixels + (l.y + j) * sys.width + l.x;
            const u32 *saved = src + j * l.w;
            if (l.y + j < n->clip_top || l.y + j >= n->clip_bottom) {
                copy_pixels(row, saved, l.w);
                continue;
            }
            if (left) copy_pixels(row, saved, left);
            fade_row(row + left, saved + left, right - left, s->opacity);
            if (right < l.w) copy_pixels(row + right, saved + right, l.w - right);
        }
        return;
    }
    for (int j = 0; j < l.h; j++) {
        u32 *row = pixels + (l.y + j) * sys.width + l.x;
        for (int i = 0; i < l.w; i++) {
            u32 saved = src[j * l.w + i];
            src[j * l.w + i] = row[i];
            row[i] = saved;
        }
    }
    if (!s->sx || !s->sy) return;
    blur_surface(src, l.w, l.h, s->filter_blur);
#if USE_DROP_SHADOW
    if (s->drop) filter_shadow(s, src, l.w, l.h);
#endif
    clip = (ClipRect){n->clip_left, n->clip_top, n->clip_right, n->clip_bottom, 255};
    limit_clip();
    Mapping m = mapping(n);
    int left = sys.width, top = sys.height, right = 0, bottom = 0;
    for (int j = 0; j < 4; j++) {
        double x = (l.x + ((j & 1) ? l.w : 0) - m.cx) * m.scale_x;
        double y = (l.y + ((j & 2) ? l.h : 0) - m.cy) * m.scale_y;
        y += m.skew_y * x;
        x += m.skew_x * y;
        int tx = (int)v_bound(m.cx + x * m.c - y * m.s, -1, sys.width);
        int ty = (int)v_bound(m.cy + x * m.s + y * m.c, -1, sys.height);
        left = min_i(left, tx);
        top = min_i(top, ty);
        right = max_i(right, tx + 1);
        bottom = max_i(bottom, ty + 1);
    }
    int apply = filtered(s);
    for (int j = max_i(clip.top, top); j < min_i(clip.bottom, bottom); j++) {
        for (int i = max_i(clip.left, left); i < min_i(clip.right, right); i++) {
            double x = i + 0.5, y = j + 0.5;
            if (!inverse(m, &x, &y)) continue;
            int u = (int)x - l.x, v = (int)y - l.y;
            if (u < 0 || v < 0 || u >= l.w || v >= l.h) continue;
            u32 p = src[v * l.w + u];
            if (p >> 24)
                paint_pixel(pixels + j * sys.width + i, apply ? filter_rgb(s, p) : p & 0xffffff,
                            ((p >> 24) * s->opacity + 127) / 255);
        }
    }
}
static void close_layers(int index) {
    while (layer_depth) {
        int root = layers[layer_depth - 1].node;
        if (index >= root && index < nodes[root].end) break;
        finish_layer();
    }
}
#endif
