#pragma once
// Transform points when they are appended, as in a Canvas 2D context.
// A move flag starts a new contour. Fill closes contours implicitly.
static void v_vertex(Path2D *p, Vertex v, int move) {
    if (p->count >= VERTICES) {
        check(0, L"Path exceeds 2048 points");
        return;
    }
    v.move = move || !p->count;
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
    if (p->count > p->first + 1) v_vertex(p, p->points[p->first], 0);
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
static void v_rect(Surface *s, double x, double y, double w, double h, double radius) {
    double r = v_bound(radius, 0, 0.5 * (v_abs(w) < v_abs(h) ? v_abs(w) : v_abs(h)));
    if (!r) {
        v_move(s, x, y);
        v_line(s, x + w, y);
        v_line(s, x + w, y + h);
        v_line(s, x, y + h);
        v_close(s);
        return;
    }
    if (w < 0) {
        x += w;
        w = -w;
    }
    if (h < 0) {
        y += h;
        h = -h;
    }
    v_move(s, x + r, y);
    v_arc(s, x + w - r, y + r, r, -V_PI / 2, 0, 0);
    v_arc(s, x + w - r, y + h - r, r, 0, V_PI / 2, 0);
    v_arc(s, x + r, y + h - r, r, V_PI / 2, V_PI, 0);
    v_arc(s, x + r, y + r, r, V_PI, V_PI * 1.5, 0);
    v_close(s);
}
static void v_clip(Surface *s) {
    const Vertex *v = s->path.points;
    if (s->path.count != 5 || v[0].y != v[1].y || v[1].x != v[2].x || v[2].y != v[3].y || v[3].x != v[0].x) {
        check(0, L"clip needs an axis-aligned rect");
        return;
    }
    Brush *b = &s->brush;
    b->left = max_i(b->left, min_i((int)v[0].x, (int)v[2].x));
    b->top = max_i(b->top, min_i((int)v[0].y, (int)v[2].y));
    b->right = min_i(b->right, max_i((int)v[0].x, (int)v[2].x));
    b->bottom = min_i(b->bottom, max_i((int)v[0].y, (int)v[2].y));
}
