#pragma once
// A deferred length contains the generated function index and final em in
// pixels. This range is disjoint from all affine lengths and CSS keywords.
#define CSS_FORMULA (-1700000000)
#if USE_FIT_LENGTH
// Preserve the distinction between an absolute fit limit, which is
// available even during measurement, and one that needs its parent.
#define CSS_FIT (-1750000000)
#define CSS_FIT_RELATIVE (-1751000000)
static int fit_length(int code) {
    return code <= CSS_FIT && code >= CSS_FIT_RELATIVE - 2048 * 128;
}
#endif
#define CSS_PERCENT (-1800000000)
static long long css_formula(int id, int em, int parent);
static long long css_min(long long x, long long y) {
    return x < y ? x : y;
}
static long long css_max(long long x, long long y) {
    return x > y ? x : y;
}
static int css_pixels(int code, int available) {
    int packed = CSS_FORMULA - code;
    int parent = clamp(available, 0, 16777216);
    long long value = code <= CSS_PERCENT + 500 ? (long long)(code - CSS_PERCENT) * 1000 * parent
                                                : css_formula(packed / 128, packed % 128, parent);
    value = (value + (value < 0 ? -50000 : 50000)) / 100000;
    return (int)css_max(-131072, css_min(131072, value));
}
