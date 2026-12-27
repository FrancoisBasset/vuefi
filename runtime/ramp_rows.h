#pragma once
// With two stops, pad spread and nested circles, the color index on
// one row is a linear function plus or minus the square root of a
// quadratic in x. Set up those coefficients once per row. Keep the
// general solver for singularities and ambiguous rounding boundaries.
typedef struct {
    Ramp *g;
    double factor, offset, b0, b1, q0, q1, q2;
    u32 colors[256];
} FastRamp;
static int v_ramp_table(FastRamp *p, Ink ink, int w, int h) {
    Ramp *g = ink.ramp;
    if (w < 16 || w * h < 1024 || !g || g->singular || g->spread || g->count != 2) return 0;
    double a = g->quadratic, d = g->stops[1] - g->stops[0];
    if (d < 1e-4 || !(g->radial ? a < -1e-12 : a > 1e-12)) return 0;
    p->g = g;
    p->factor = 255 / (d * a);
    p->offset = 0.5 - 255 * g->stops[0] / d;
    for (int i = 0; i < 256; i++)
        p->colors[i] = v_mix_stop(g->colors[0], g->colors[1], i);
    return 1;
}
static void v_ramp_row(FastRamp *p, int y) {
    const Ramp *g = p->g;
    Affine m = g->pixels;
    double u = m.a * 0.5 + m.c * (y + 0.5) + m.e - g->x;
    double v = m.b * 0.5 + m.d * (y + 0.5) + m.f - g->y;
    double b = u * g->dx + v * g->dy + g->radius * g->dr;
    double slope = m.a * g->dx + m.b * g->dy;
    p->b0 = b * p->factor + p->offset;
    p->b1 = slope * p->factor;
    if (g->radial) {
        double k = p->factor * p->factor, a = g->quadratic;
        p->q0 = k * (b * b - a * (u * u + v * v - g->radius * g->radius));
        p->q1 = 2 * k * (b * slope - a * (u * m.a + v * m.b));
        p->q2 = k * (slope * slope - a * (m.a * m.a + m.b * m.b));
    }
}
static u32 v_ramp_pixel(const FastRamp *p, int x, int y) {
    const Ramp *g = p->g;
    double index = p->b0 + p->b1 * x;
    if (g->radial) {
        double discriminant = p->q0 + x * (p->q1 + x * p->q2);
        if (!(discriminant > 1e-8)) return v_sample((Ink){.ramp = p->g}, x, y);
        double distance = __builtin_sqrt(discriminant);
        index += g->dr > 0 ? distance : -distance;
    }
    if (index >= 255.000001) return p->colors[255];
    if (index < 0.999999) return p->colors[0];
    if (!(index >= 0)) return v_sample((Ink){.ramp = p->g}, x, y);
    int i = (int)index;
    if (index - i < 1e-6 || i + 1 - index < 1e-6) return v_sample((Ink){.ramp = p->g}, x, y);
    return p->colors[i];
}
