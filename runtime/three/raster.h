#pragma once
// Clip in homogeneous camera space before the divide. Interpolate UVs
// and vertex lighting using 1/w. Subpixel edges use the top-left rule.
typedef struct {
    double x, y, z, w, u, v;
    T3Vector color;
    unsigned mask;
} T3Clip;
typedef struct {
    int x, y;
    double q, z;
} T3Screen;
static double t3_distance(const T3View *view, const T3Clip *p, int plane) {
    switch (plane) {
    case 0:
        return p->z - view->near;
    case 1:
        return view->far - p->z;
    case 2:
        return p->x + p->w;
    case 3:
        return p->w - p->x;
    case 4:
        return p->y + p->w;
    default:
        return p->w - p->y;
    }
}
static T3Clip t3_intersect(const T3Clip *a, const T3Clip *b, double t) {
    return (T3Clip){a->x + (b->x - a->x) * t,     a->y + (b->y - a->y) * t, a->z + (b->z - a->z) * t,
                    a->w + (b->w - a->w) * t,     a->u + (b->u - a->u) * t, a->v + (b->v - a->v) * t,
                    t3_mix(a->color, b->color, t)};
}
static T3Screen t3_screen(const T3View *view, const T3Clip *p) {
    T3Renderer *renderer = view->renderer;
    double q = 1 / p->w;
    int x = (int)((1 + v_bound(p->x * q, -1, 1)) * 8 * t3_width(renderer) + .5);
    int y = (int)((1 - v_bound(p->y * q, -1, 1)) * 8 * t3_height(renderer) + .5);
    return (T3Screen){x, y, q, view->perspective ? q : 1 - (p->z - view->near) / (view->far - view->near)};
}
static int t3_edge(T3Screen a, T3Screen b, int x, int y) {
    return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
}
static int t3_inclusive(T3Screen a, T3Screen b) {
    return b.y < a.y || (a.y == b.y && b.x > a.x);
}
static void t3_pixel(u8 *p, T3Vector c, int alpha) {
    int r = mod_byte(c.x * 255), g = mod_byte(c.y * 255), b = mod_byte(c.z * 255);
    if (alpha == 255) {
        p[0] = r;
        p[1] = g;
        p[2] = b;
        p[3] = 255;
        return;
    }
    if (!alpha) return;
    int left = (255 - alpha) * p[3], top = 255 * alpha, sum = top + left;
    p[0] = (u8)((r * top + p[0] * left + sum / 2) / sum);
    p[1] = (u8)((g * top + p[1] * left + sum / 2) / sum);
    p[2] = (u8)((b * top + p[2] * left + sum / 2) / sum);
    p[3] = (u8)((sum + 127) / 255);
}
static int t3_wire(T3Screen a, T3Screen b) {
    double dx = a.x - b.x, dy = a.y - b.y;
    return (int)(v_sqrt(dx * dx + dy * dy) * 15);
}
static void t3_triangle(T3View *view, const T3Material *material, double sign, const T3Clip *a,
                        const T3Clip *b, const T3Clip *c) {
    T3Screen p = t3_screen(view, a), q = t3_screen(view, b), r = t3_screen(view, c);
    int area = t3_edge(p, q, r.x, r.y);
    if (!area) return;
    int front = (area * sign < 0);
    if ((!front && material->side == 0) || (front && material->side == 1)) return;
    if (area < 0) {
        T3Screen swap = q;
        q = r;
        r = swap;
        const T3Clip *tmp = b;
        b = c;
        c = tmp;
        area = -area;
    }
    T3Renderer *renderer = view->renderer;
    renderer->triangles++;
    u8 *pixels = t3_target(renderer);
    int width = t3_width(renderer), height = t3_height(renderer);
    int x0 = min_i(p.x, min_i(q.x, r.x)) >> 4, x1 = min_i(width, (max_i(p.x, max_i(q.x, r.x)) + 15) >> 4);
    int y0 = min_i(p.y, min_i(q.y, r.y)) >> 4, y1 = min_i(height, (max_i(p.y, max_i(q.y, r.y)) + 15) >> 4);
    int ia = !t3_inclusive(q, r), ib = !t3_inclusive(r, p), ic = !t3_inclusive(p, q);
    int wa = 0, wb = 0, wc = 0;
    if (material->wireframe) {
        int scale = renderer->samples ? 2 : 1;
        wa = scale * t3_wire(q, r);
        wb = scale * t3_wire(r, p);
        wc = scale * t3_wire(p, q);
    }
    int opacity = material->transparent ? mod_byte(material->opacity * 255) : 255;
    const Image *tex = material->texture;
    double inv = 1.0 / area;
    int solid = !tex && material->shading == T3_BASIC;
    for (int y = y0; y < y1; y++) {
        int i = t3_edge(q, r, x0 * 16 + 8, y * 16 + 8), j = t3_edge(r, p, x0 * 16 + 8, y * 16 + 8);
        for (int x = x0; x < x1; x++, i += (q.y - r.y) * 16, j += (r.y - p.y) * 16) {
            if (i < ia || j < ib) continue;
            int k = area - i - j;
            if (k < ic || (material->wireframe && i > wa && j > wb && k > wc)) continue;
            int at = y * width + x;
            float depth = (float)((p.z * i + q.z * j + r.z * k) * inv);
            if (material->testDepth && depth < renderer->depth[at]) continue;
            T3Vector rgb = a->color;
            int alpha = opacity;
            if (!solid) {
                double l = p.q * i, m = q.q * j, n = r.q * k, w = 1 / (l + m + n);
                rgb = t3_scale(
                    t3_add(t3_scale(a->color, l), t3_add(t3_scale(b->color, m), t3_scale(c->color, n))), w);
                if (tex) {
                    int tx =
                        (int)v_bound((a->u * l + b->u * m + c->u * n) * w * tex->width, 0, tex->width - 1);
                    int ty = (int)v_bound((1 - (a->v * l + b->v * m + c->v * n) * w) * tex->height, 0,
                                          tex->height - 1);
                    const u8 *pixel = tex->rgba + 4 * (ty * tex->width + tx);
                    rgb = t3_product(rgb, t3_xyz(pixel[0] / 255., pixel[1] / 255., pixel[2] / 255.));
                    if (material->transparent) alpha = alpha * pixel[3] / 255;
                }
            }
            if (material->writeDepth) renderer->depth[at] = depth;
            t3_pixel(pixels + 4 * at, rgb, alpha);
        }
    }
}
static void t3_clip(T3View *v, T3Material *m, double sign, T3Clip *a, T3Clip *b, T3Clip *c) {
    if (a->mask & b->mask & c->mask) return;
    unsigned mask = a->mask | b->mask | c->mask;
    if (!mask) {
        t3_triangle(v, m, sign, a, b, c);
        return;
    }
    // One convex clipping plane adds at most one vertex. Keep scratch
    // storage off the firmware stack. Draw calls never nest.
    static T3Clip clip[2][12];
    T3Clip *src = clip[0], *dst = clip[1];
    src[0] = *a;
    src[1] = *b;
    src[2] = *c;
    int size = 3;
    for (int plane = 0; plane < 6; plane++) {
        if (!(mask & (1u << plane))) continue;
        int n = 0;
        const T3Clip *prev = src + size - 1;
        double d = t3_distance(v, prev, plane);
        for (int j = 0; j < size; j++) {
            const T3Clip *p = src + j;
            double e = t3_distance(v, p, plane);
            if (n > 9) {
                check(0, L"Three clipping overflow");
                return;
            }
            if ((d < 0) != (e < 0)) dst[n++] = t3_intersect(prev, p, d / (d - e));
            if (e >= 0) dst[n++] = *p;
            prev = p;
            d = e;
        }
        if (n < 3) return;
        size = n;
        T3Clip *tmp = src;
        src = dst;
        dst = tmp;
    }
    for (int i = 1; i + 1 < size; i++)
        t3_triangle(v, m, sign, src, src + i, src + i + 1);
}
