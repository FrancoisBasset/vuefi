#pragma once
// Keep the gradient in its own coordinate system. One inverse per paint
// lets an affine transform (including nonuniform scale) move the circles
// and their radii together. Canvas uses the draw-time matrix. SVG freezes
// user space or the local object bounds when resolving a paint server.
static void v_linear(Ramp *g, double x, double y, double x2, double y2) {
    double dx = x2 - x, dy = y2 - y;
    *g = (Ramp){.x = x, .y = y, .dx = dx, .dy = dy, .quadratic = dx * dx + dy * dy};
}
static void v_radial(Ramp *g, double x, double y, double r, double x2, double y2, double r2) {
    if (!(r >= 0 && r2 >= 0)) {
        check(0, L"Negative gradient radius");
        return;
    }
    v_linear(g, x, y, x2, y2);
    g->radial = 1;
    g->radius = r;
    g->dr = r2 - r;
    g->quadratic -= g->dr * g->dr;
}
static void v_ramp_prepare(Ink ink, Affine matrix) {
    Ramp *g = ink.ramp;
    if (!g || g->fixed) return;
    g->singular = !v_invert(matrix, &g->pixels);
}
// Project a pixel onto a line, or find the last positive-radius circle
// passing through it. The two-circle model also covers cones that narrow
// towards the final stop and disjoint circles with uncovered pixels.
static int v_ramp_at(const Ramp *g, double x, double y, double *t) {
    const Affine m = g->pixels;
    double u = m.a * x + m.c * y + m.e - g->x, v = m.b * x + m.d * y + m.f - g->y;
    double a = g->quadratic;
    if (!g->radial) {
        if (!a) {
            *t = 1;
            return g->fixed;
        }
        *t = (u * g->dx + v * g->dy) / a;
        return 1;
    }
    if (!g->dx && !g->dy) {
        if (!g->dr) {
            *t = 1;
            return g->fixed;
        }
        *t = (__builtin_sqrt(u * u + v * v) - g->radius) / g->dr;
        return 1;
    }
    // a*t^2 - 2*b*t + c = 0. For the smaller root use the
    // product of roots to avoid subtracting nearly equal numbers.
    double b = u * g->dx + v * g->dy + g->radius * g->dr;
    double c = u * u + v * v - g->radius * g->radius;
    if (!a) {
        if (!b) return 0;
        *t = c / (2 * b);
        return g->radius + g->dr * (*t) > 0;
    }
    double disc = b * b - a * c;
    if (!(disc >= 0)) return 0;
    double q = b + (b < 0 ? -1 : 1) * __builtin_sqrt(disc);
    double p = q / a, r = q ? c / q : p;
    double hi = p > r ? p : r, lo = p > r ? r : p;
    *t = g->radius + g->dr * hi > 0 ? hi : lo;
    return g->radius + g->dr * (*t) > 0;
}
