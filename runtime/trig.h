#pragma once
#if (USE_VECTOR || USE_COMPOSITE || USE_VORBIS || USE_MP3 || USE_AAC) && !defined(PREVIEW)
int _fltused = 0;
#endif
#if USE_VECTOR || USE_COMPOSITE || USE_VORBIS
#define V_PI 3.14159265358979323846
static double v_bound(double v, double low, double high) {
    return v >= low ? (v <= high ? v : high) : low;
}
static double v_ratio(double a, double b) {
    check(b != 0, L"Division by zero");
    return b ? v_bound(a / b, -1e9, 1e9) : 0;
}
static double v_abs(double v) {
    return v < 0 ? -v : v;
}
static double v_sin(double t) {
    // Range reduction first keeps the polynomial inside [-pi/2,pi/2].
    t = v_bound(t, -1000000, 1000000);
    t -= (int)(t / (2 * V_PI)) * (2 * V_PI);
    if (t > V_PI) t -= 2 * V_PI;
    if (t < -V_PI) t += 2 * V_PI;
    if (t > V_PI / 2) t = V_PI - t;
    if (t < -V_PI / 2) t = -V_PI - t;
    double q = t * t;
    // Resolve the ends of the interval too. In particular a slightly
    // short diameter on an SVG arc would move the computed center.
    if (v_abs(t) == V_PI / 2) return t < 0 ? -1 : 1;
    double tail = 1.0 / 1307674368000.0 - q * (1.0 / 355687428096000.0 - q / 121645100408832000.0);
    double body = 1.0 / 362880 - q * (1.0 / 39916800 - q * (1.0 / 6227020800.0 - q * tail));
    return t * (1 - q * (1.0 / 6 - q * (1.0 / 120 - q * (1.0 / 5040 - q * body))));
}
static double v_cos(double t) {
    return v_sin(t + V_PI / 2);
}
#endif
