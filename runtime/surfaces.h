#pragma once
static int corner(Style *s, int x, int y, int w, int h, int inset) {
    int r = s->radius;
#if USE_SURFACES
    int other =
        y < h / 2 ? (x < w / 2 ? s->radius_tl : s->radius_tr) : (x < w / 2 ? s->radius_bl : s->radius_br);
    if (other >= 0) r = other;
#endif
    return clamp(r - inset, 0, max_i(0, min_i(w, h) / 2));
}
static int rounded(Style *style, int w, int h, int inset) {
    return corner(style, 0, 0, w, h, inset) || corner(style, w - 1, 0, w, h, inset) ||
           corner(style, 0, h - 1, w, h, inset) || corner(style, w - 1, h - 1, w, h, inset);
}
static u32 image_pixel(const Image *im, Fit fit, int x, int y) {
    x -= fit.x;
    y -= fit.y;
    if (x < 0 || y < 0 || x >= fit.w || y >= fit.h) return 0;
    int u = (int)((long long)x * im->width / fit.w), v = (int)((long long)y * im->height / fit.h);
    const u8 *p = im->rgba + 4 * (v * im->width + u);
    return ((u32)p[3] << 24) | (p[0] << 16) | (p[1] << 8) | p[2];
}
#if USE_SURFACES
#if USE_BG_REPEAT
static int tile_at(int pixel, int start, int span) {
    if (span <= 0) return pixel;
    int offset = (pixel - start) % span;
    return start + (offset < 0 ? offset + span : offset);
}
#endif
static int surface_root(int n) {
    if (n <= 0) return 0;
    int x = 1;
    while (x < n / x)
        x *= 2;
    for (;;) {
        int next = (x + n / x) / 2;
        if (next >= x) return x;
        x = next;
    }
}
// Coordinates are measured across the projected rectangle, not per stop.
// Positions are in hundredths of a percent, including repeated hard stops.
static u32 gradient_at(const Gradient *g, int x, int y, int w, int h) {
    int pos;
#if USE_CONIC
    if (g->radial == 2) {
        // Clockwise from twelve o'clock. Approximate atan on a single
        // octant in integer turns, then reflect across the two axes.
        int u = 2 * x + 1 - w, v = h - 2 * y - 1;
        int a = u < 0 ? -u : u, b = v < 0 ? -v : v;
        int q = (min_i(a, b) * 1000) / max_i(1, max_i(a, b));
        pos = q * (1250 + 435 * (1000 - q) / 1000) / 1000;
        if (a > b) pos = 2500 - pos;
        if (v < 0) pos = 5000 - pos;
        if (u < 0) pos = 10000 - pos;
        pos = (pos - g->dx + 10000) % 10000;
    } else
#endif
        if (g->radial) {
        int dx = (int)((long long)x * 14142 / w) - 7071, dy = (int)((long long)y * 14142 / h) - 7071;
        pos = surface_root(dx * dx + dy * dy);
    } else {
        int dx = g->dx, dy = g->dy;
        if (dx < 0) {
            dx = -dx;
            x = w - x - 1;
        }
        if (dy < 0) {
            dy = -dy;
            y = h - y - 1;
        }
        long long full = (long long)dx * (w - 1) + (long long)dy * (h - 1);
        pos = full ? (int)((dx * (long long)x + dy * (long long)y) * 10000 / full) : 0;
    }
    if (pos < g->position[0]) return g->colors[0];
    int i = 1;
    while (i < g->n && pos >= g->position[i])
        i++;
    if (i == g->n) return g->colors[i - 1];
    u32 a = g->colors[i - 1], b = g->colors[i];
    int ratio = (pos - g->position[i - 1]) * 256 / (g->position[i] - g->position[i - 1]);
    int alpha = ((a >> 24) * (256 - ratio) + (b >> 24) * ratio) / 256;
    int weight = alpha ? min_i(255, (b >> 24) * ratio / alpha) : ratio;
    return ((u32)alpha << 24) | blend(a & 0xffffff, b & 0xffffff, weight);
}
// Analytic distance falloff keeps shadow memory independent of the window
// size and avoids allocating a second framebuffer for a blur.
static int shadow_coverage(Style *s, int i, int j, int w, int h, int spread, int blur) {
    if (w < 1 || h < 1) return 0;
    int r = corner(s, i, j, w, h, -spread);
    if (!blur) return i < 0 || j < 0 || i >= w || j >= h ? 0 : coverage(i, j, w, h, r);
    int dx = r - min_i(i, w - 1 - i), dy = r - min_i(j, h - 1 - j);
    int distance = (dx > 0 && dy > 0 ? surface_root(dx * dx + dy * dy) : max_i(dx, dy)) - r;
    return clamp(128 - distance * 128 / blur, 0, 255);
}
// Cut the original silhouette out of every outer layer. In particular a
// ring around a transparent button must never flood its interior.
static void draw_shadow(Node *n, int y, int inset) {
    Style *s = &n->s;
    const ShadowList *list = s->shadow;
    for (int k = 0; k < list->count; k++) {
        const Shadow *p = list->items + k;
        if (p->inset != inset) continue;
        u32 ink = shadow_ink(s, p);
        int spread = shadow_px(s, p->spread, 128) * (inset ? -1 : 1);
        int w = n->w + spread * 2, h = n->h + spread * 2;
        int dx = shadow_px(s, p->x, 512) - spread, dy = shadow_px(s, p->y, 512) - spread;
        int blur = shadow_px(s, p->blur, 128);
        int left = max_i(clip.left - n->x, inset ? 0 : dx - blur);
        int right = min_i(clip.right - n->x, inset ? n->w : dx + w + blur);
        int top = max_i(clip.top - y, inset ? 0 : dy - blur);
        int bottom = min_i(clip.bottom - y, inset ? n->h : dy + h + blur);
        for (int j = top; j < bottom; ++j) {
            for (int i = left; i < right; ++i) {
                int inside = shadow_coverage(s, i, j, n->w, n->h, 0, 0);
                if (inside == (inset ? 0 : 255)) continue;
                int a = shadow_coverage(s, i - dx, j - dy, w, h, spread, blur);
                a = inset ? min_i(inside, 255 - a) : min_i(255 - inside, a);
                if (a) dot(n->x + i, y + j, ink & 0xffffff, a * (ink >> 24) / 255);
            }
        }
    }
}
#endif
#if USE_EDGES
#include "edges.h"
#endif
static void draw_surface(Node *n, int y, u32 bg) {
    Style *s = &n->s;
    int x = n->x, w = n->w, h = n->h;
    if (w <= 0 || h <= 0) return;
#if USE_TABLES
    if (n->role == ROLE_CELL && s->empty_hide && !s->collapse && (!n->font || !pool[n->start]) &&
        !n->flow_count)
        return;
#endif
#if USE_COLLAPSE && USE_TABLES
    int joint = n->role == ROLE_CELL && s->collapse;
#else
    int joint = 0;
#endif
    int border = joint ? 0 : s->border;
#if USE_SURFACES
    if (s->shadow) draw_shadow(n, y, 0);
    int custom = s->gradient || s->wallpaper || s->radius_tl >= 0 || s->radius_br >= 0 || s->radius_bl >= 0 ||
                 s->radius_tr >= 0;
#else
    int custom = 0;
#endif
#if USE_EDGES
    Edges edges = {0};
    if (s->detailed && !joint) {
        edges = shape_edges(s, w, h);
        custom = 1;
    }
#endif
    if (!custom && s->bg_alpha == 255 && s->stroke_alpha == 255) {
        rect(x, y, w, h, s->radius, bg, border, s->stroke);
#if USE_SURFACES
        if (s->shadow && s->shadow->inset) draw_shadow(n, y, 1);
#endif
        return;
    }
    if (!custom && bg == TRANSPARENT && !border && !s->shadow) return;
#if USE_SURFACES
    Fit fit = {0};
    if (s->wallpaper) fit = fit_image(s, 1, w, h, s->wallpaper->width, s->wallpaper->height);
#endif
    for (int j = max_i(0, clip.top - y); j < min_i(h, clip.bottom - y); j++) {
        for (int i = max_i(0, clip.left - x); i < min_i(w, clip.right - x); i++) {
            int r = corner(s, i, j, w, h, 0);
            int a = coverage(i, j, w, h, r);
            if (!a) continue;
            if (bg != TRANSPARENT) dot(x + i, y + j, bg, a * s->bg_alpha / 255);
#if USE_SURFACES
            if (s->wallpaper || s->gradient) {
                int u = i, v = j;
#if USE_BG_REPEAT
                if (s->bg_repeat & 1) u = tile_at(i, fit.x, fit.w);
                if (s->bg_repeat & 2) v = tile_at(j, fit.y, fit.h);
#endif
                u32 ink = s->wallpaper ? image_pixel(s->wallpaper, fit, u, v)
                                       : gradient_at(s->gradient, i, j, w, h);
                dot(x + i, y + j, ink & 0xffffff, a * (ink >> 24) / 255);
            }
#endif
#if USE_EDGES
            if (s->detailed && !joint) {
                edge_pixel(s, &edges, x, y, i, j, w, h, r, a);
                continue;
            }
#endif
            if (border) {
                int dx = i - border, dy = j - border, iw = w - border * 2, ih = h - border * 2;
                int inner = dx >= 0 && dx < iw && dy >= 0 && dy < ih
                                ? coverage(dx, dy, iw, ih, max_i(0, r - border))
                                : 0;
                dot(x + i, y + j, s->stroke, min_i(a, 255 - inner) * s->stroke_alpha / 255);
            }
        }
    }
#if USE_SURFACES
    if (s->shadow && s->shadow->inset) draw_shadow(n, y, 1);
#endif
}
