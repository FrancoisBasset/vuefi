#pragma once
// Reduce to |t| <= tan(pi/8) before the odd Taylor series. No libm is
// available to a freestanding EFI application or to the WASM preview.
static double v_angle(double y, double x) {
    double a = v_abs(x), b = v_abs(y);
    if (!a && !b) return 0;
    double t = b > a ? a / b : b / a, base = 0;
    if (t > 0.41421356237309505) {
        t = (t - 1) / (t + 1);
        base = V_PI / 4;
    }
    double series = 0;
    for (int k = 37; k >= 1; k -= 2)
        series = 1.0 / k - t * t * series;
    double angle = base + t * series;
    if (b > a) angle = V_PI / 2 - angle;
    if (x < 0) angle = V_PI - angle;
    return y < 0 ? -angle : angle;
}
// SVG 2 Appendix B.2.4. Map endpoints to a unit circle and expand
// undersized radii just enough to include both. Always land on X,Y
// exactly so a following relative segment starts at the right point.
static void v_endpoint_arc(Surface *s, double x, double y, double rx, double ry, double degrees, double large,
                           double sweep, double X, double Y, int budget) {
    if ((large != 0 && large != 1) || (sweep != 0 && sweep != 1)) {
        check(0, L"SVG arc flags must be 0 or 1");
        return;
    }
    if (x == X && y == Y) return;
    rx = v_abs(rx);
    ry = v_abs(ry);
    if (!(v_abs(x) <= 1e6 && v_abs(y) <= 1e6 && v_abs(X) <= 1e6 && v_abs(Y) <= 1e6 && rx <= 1e6 &&
          ry <= 1e6 && v_abs(degrees) <= 1e6)) {
        check(0, L"SVG arc exceeds drawing range");
        return;
    }
    if (rx < 1e-9 || ry < 1e-9) {
        v_line(s, X, Y);
        return;
    }
    double phi = degrees * (V_PI / 180), c = v_cos(phi), sn = v_sin(phi);
    double a = (c * (x - X) + sn * (y - Y)) / (2 * rx), b = (c * (y - Y) - sn * (x - X)) / (2 * ry);
    double length = a * a + b * b;
    if (length < 1e-30) {
        v_line(s, X, Y);
        return;
    }
    double k = 0;
    if (length > 1) {
        double scale = __builtin_sqrt(length);
        rx *= scale;
        ry *= scale;
        a /= scale;
        b /= scale;
    } else
        k = (large == sweep ? -1 : 1) * __builtin_sqrt(1 / length - 1);
    double cx = k * b, cy = -k * a;
    double ox = (x + X) / 2 + c * rx * cx - sn * ry * cy, oy = (y + Y) / 2 + sn * rx * cx + c * ry * cy;
    double start = v_angle(b - cy, a - cx), delta = v_angle(-b - cy, -a - cx) - start;
    if (!sweep && delta > 0) delta -= 2 * V_PI;
    if (sweep && delta < 0) delta += 2 * V_PI;
    double target = v_bound(v_abs(delta) * __builtin_sqrt(rx + ry), 2, budget);
    int count = (int)target;
    if (count < target) count++;
    for (int i = 1; i < count; i++) {
        double t = start + delta * i / count, dx = rx * v_cos(t), dy = ry * v_sin(t);
        v_line(s, ox + c * dx - sn * dy, oy + sn * dx + c * dy);
    }
    v_line(s, X, Y);
}
// Canvas arcTo joins the two tangents at a corner. The path stores
// transformed points, so first return the last vertex to user space.
static void v_arc_to(Surface *s, double x1, double y1, double x2, double y2, double r) {
    if (r < 0) {
        check(0, L"Negative drawing radius");
        return;
    }
    Path2D *p = &s->path;
    if (!p->count) {
        v_move(s, x1, y1);
        return;
    }
    Affine inv;
    if (!r || !v_invert(s->brush.matrix, &inv)) {
        v_line(s, x1, y1);
        return;
    }
    Vertex last = p->points[p->count - 1];
    double ax = inv.a * last.x + inv.c * last.y + inv.e - x1,
           ay = inv.b * last.x + inv.d * last.y + inv.f - y1;
    double bx = x2 - x1, by = y2 - y1;
    double na = __builtin_sqrt(ax * ax + ay * ay), nb = __builtin_sqrt(bx * bx + by * by);
    if (!(na > 1e-10 && nb > 1e-10)) {
        v_line(s, x1, y1);
        return;
    }
    ax /= na;
    ay /= na;
    bx /= nb;
    by /= nb;
    double cross = ax * by - ay * bx, dot = ax * bx + ay * by;
    if (v_abs(cross) < 1e-12) {
        v_line(s, x1, y1);
        return;
    }
    double d = dot > 0 ? r * (1 + dot) / v_abs(cross) : r * v_abs(cross) / (1 - dot);
    double x = x1 + d * ax, y = y1 + d * ay;
    v_line(s, x, y);
    v_endpoint_arc(s, x, y, r, r, 0, 0, cross < 0, x1 + d * bx, y1 + d * by, 256);
}
static double v_hypot(double x, double y) {
    return __builtin_sqrt(x * x + y * y);
}
static double v_sqrt(double n) {
    if (!(n >= 0)) {
        check(0, L"Negative drawing square root");
        return 0;
    }
    return __builtin_sqrt(n);
}
static double v_tan(double t) {
    return v_ratio(v_sin(t), v_cos(t));
}
