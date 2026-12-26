#pragma once
// x64 always has SSE2. Pixel rows and clip boundaries need not be aligned.
// Keep WebAssembly scalar so the preview works without SIMD extensions.
#if defined(__x86_64__) && defined(__clang__)
typedef u32 Quad __attribute__((vector_size(16), aligned(1), may_alias));
#define USE_QUADS 1
#endif
static void fill_pixels(u32 *out, int count, u32 color) {
#if USE_QUADS
    Quad value = {color, color, color, color};
    while (count >= 16) {
        Quad *p = (Quad *)out;
        p[0] = p[1] = p[2] = p[3] = value;
        out += 16;
        count -= 16;
    }
#endif
    for (int i = 0; i < count; i++)
        out[i] = color;
}

static void copy_pixels(u32 *out, const u32 *from, int count) {
#if USE_QUADS
    while (count >= 16) {
        Quad *p = (Quad *)out;
        const Quad *s = (const Quad *)from;
        p[0] = s[0];
        p[1] = s[1];
        p[2] = s[2];
        p[3] = s[3];
        out += 16;
        from += 16;
        count -= 16;
    }
#endif
    for (int i = 0; i < count; i++)
        out[i] = from[i];
}
