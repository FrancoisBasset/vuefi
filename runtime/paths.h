#pragma once
// Transform points when they are appended, as in a Canvas 2D context.
// A move flag starts a new contour. Fill closes contours implicitly.
static void v_vertex(Path2D *p, Vertex v, int move) {
    if (p->count >= VERTICES) {
        check(0, L"Path exceeds 2048 points");
        return;
    }
    v.move = move || !p->count;
    v.closed = 0;
    if (v.move) p->first = p->count;
    p->points[p->count++] = v;
}
static void v_move(Surface *s, double x, double y) {
    v_vertex(&s->path, v_point(s->brush.matrix, x, y), 1);
}
static void v_line(Surface *s, double x, double y) {
    v_vertex(&s->path, v_point(s->brush.matrix, x, y), 0);
}
static void v_close(Surface *s) {
    Path2D *p = &s->path;
    if (p->count > p->first + 1) {
        v_vertex(p, p->points[p->first], 0);
        p->points[p->count - 1].closed = 1;
    }
}
static void v_curve(Surface *s, double x1, double y1, double x2, double y2, double x, double y) {
    Path2D *p = &s->path;
    if (!p->count) v_move(s, x1, y1);
    Vertex a = p->points[p->count - 1], b = v_point(s->brush.matrix, x1, y1);
    Vertex c = v_point(s->brush.matrix, x2, y2), d = v_point(s->brush.matrix, x, y);
    for (int j = 1; j <= 24; j++) {
        double t = j / 24.0, u = 1 - t, k = u * u * u, l = 3 * u * u * t, m = 3 * u * t * t, n = t * t * t;
        v_vertex(p, (Vertex){k * a.x + l * b.x + m * c.x + n * d.x, k * a.y + l * b.y + m * c.y + n * d.y},
                 0);
    }
}
static void v_quad(Surface *s, double x1, double y1, double x, double y) {
    Path2D *p = &s->path;
    if (!p->count) v_move(s, x1, y1);
    Vertex a = p->points[p->count - 1], b = v_point(s->brush.matrix, x1, y1),
           c = v_point(s->brush.matrix, x, y);
    for (int j = 1; j <= 16; j++) {
        double t = j / 16.0, u = 1 - t;
        v_vertex(p,
                 (Vertex){u * u * a.x + 2 * u * t * b.x + t * t * c.x,
                          u * u * a.y + 2 * u * t * b.y + t * t * c.y},
                 0);
    }
}
static void v_ellipse(Surface *s, double x, double y, double rx, double ry, double rotation, double a,
                      double b, int reverse) {
    if (rx < 0 || ry < 0) {
        check(0, L"Negative drawing radius");
        return;
    }
    double sweep = v_bound(b - a, -1e6, 1e6);
    if ((!reverse && sweep >= V_PI * 2) || (reverse && sweep <= -V_PI * 2))
        sweep = reverse ? -V_PI * 2 : V_PI * 2;
    else {
        sweep -= (int)(sweep / (2 * V_PI)) * (2 * V_PI);
        if (!reverse && sweep < 0) sweep += 2 * V_PI;
        if (reverse && sweep > 0) sweep -= 2 * V_PI;
    }
    int steps = clamp((int)(v_abs(sweep) * __builtin_sqrt(v_bound(rx + ry, 0, 65536)) + 2), 3, 256);
    double c = v_cos(rotation), sn = v_sin(rotation);
    for (int i = 0; i <= steps; i++) {
        double rad = a + sweep * i / steps, dx = rx * v_cos(rad), dy = ry * v_sin(rad);
        v_line(s, x + c * dx - sn * dy, y + sn * dx + c * dy);
    }
}
static void v_arc(Surface *s, double x, double y, double r, double a, double b, int reverse) {
    v_ellipse(s, x, y, r, r, 0, a, b, reverse);
}
static void v_rect(Surface *s, double x, double y, double w, double h) {
    v_move(s, x, y);
    v_line(s, x + w, y);
    v_line(s, x + w, y + h);
    v_line(s, x, y + h);
    v_close(s);
}
static void v_rounded(Surface *s, double x, double y, double w, double h, Vertex *r, int svg) {
    // SVG clamps each axis separately. Canvas scales all radii by the
    // same factor if any two neighboring corners would overlap.
    double scale = 1;
    for (int i = 0; i < 4; i++) {
        if (!(r[i].x >= 0 && r[i].y >= 0 && r[i].x <= 1e6 && r[i].y <= 1e6)) {
            check(0, L"Invalid corner radius");
            return;
        }
        if (svg) {
            r[i].x = v_bound(r[i].x, 0, v_abs(w) / 2);
            r[i].y = v_bound(r[i].y, 0, v_abs(h) / 2);
        } else {
            int j = (i + 1) & 3;
            double sum = (i & 1) ? r[i].y + r[j].y : r[i].x + r[j].x;
            double limit = v_abs((i & 1) ? h : w);
            if (sum * scale > limit) scale = limit / sum;
        }
    }
    Affine save = s->brush.matrix;
    v_translate(s, x, y);
    v_scale(s, w < 0 ? -1 : 1, h < 0 ? -1 : 1);
    w = v_abs(w);
    h = v_abs(h);
    v_move(s, r[0].x * scale, 0);
    for (int k = 0; k < 4; k++) {
        int i = (k + 1) & 3, right = i == 1 || i == 2, bottom = i >= 2;
        double rx = r[i].x * scale, ry = r[i].y * scale;
        if (!rx || !ry) {
            v_line(s, right ? w : 0, bottom ? h : 0);
            continue;
        }
        v_ellipse(s, right ? w - rx : rx, bottom ? h - ry : ry, rx, ry, 0, (k - 1) * (V_PI / 2),
                  k * (V_PI / 2), 0);
    }
    v_close(s);
    s->brush.matrix = save;
}
static void v_svg_rect(Surface *s, double x, double y, double w, double h, double rx, double ry) {
    if (w < 0 || h < 0) {
        check(0, L"Negative SVG rectangle size");
        return;
    }
    if (w == 0 || h == 0) return;
    if (rx == 0 && ry == 0) {
        v_rect(s, x, y, w, h);
        return;
    }
    Vertex r[4] = {{rx, ry}, {rx, ry}, {rx, ry}, {rx, ry}};
    v_rounded(s, x, y, w, h, r, 1);
}
#include "arcs.h"
