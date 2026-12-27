#pragma once
// x64 always has SSE2. Pixel rows and clip boundaries need not be aligned.
// Keep WebAssembly scalar so the preview works without SIMD extensions.
#if defined(__x86_64__) && defined(__clang__)
typedef u32 Quad __attribute__((vector_size(16), aligned(1), may_alias));
#define USE_QUADS 1
#endif
static void clear_plane(u8 *out, usize bytes) {
#if USE_QUADS
    const Quad zero = {0};
    while (bytes >= 64) {
        Quad *d = (Quad *)out;
        d[0] = d[1] = d[2] = d[3] = zero;
        out += 64;
        bytes -= 64;
    }
#endif
    memset(out, 0, bytes);
}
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

static u32 blend(u32 a, u32 b, int alpha) {
    if (alpha >= 255) return b;
    if (alpha <= 0) return a;
    u32 t = (u32)alpha, s = 256 - t;
    u32 rb = ((a & 0xff00ff) * s + (b & 0xff00ff) * t) >> 8;
    u32 g = ((a & 0xff00) * s + (b & 0xff00) * t) >> 8;
    return (rb & 0xff00ff) | (g & 0xff00);
}
// Flatten the final straight-alpha group against the GOP background.
// Only mixed coverage needs a scalar divide. Opaque blocks combine four
// pixels at once with the same 8-bit weights as blend().
static void fade_row(u32 *out, const u32 *back, int count, int opacity) {
    int i = 0;
#if USE_QUADS
    typedef u16 Pairs __attribute__((vector_size(16)));
    const u16 t = opacity == 255 ? 256 : opacity, s = 256 - t;
    for (; i + 4 <= count; i += 4) {
        Quad pixels = *(const Quad *)(out + i), saved = *(const Quad *)(back + i);
        if (!(__builtin_reduce_or(pixels) >> 24)) {
            *(Quad *)(out + i) = saved;
            continue;
        }
        if ((__builtin_reduce_and(pixels) >> 24) == 255) {
            Pairs a = (Pairs)saved, b = (Pairs)pixels;
            Pairs rb = (((a & 255) * s + (b & 255) * t) >> 8);
            Pairs g = (((a >> 8) * s + (b >> 8) * t) & 0xff00);
            *(Quad *)(out + i) = (Quad)(rb | g) & 0xffffff;
            continue;
        }
        for (int j = i; j < i + 4; j++)
            out[j] = blend(back[j], out[j] & 0xffffff, ((out[j] >> 24) * opacity + 127) / 255);
    }
#endif
    for (; i < count; i++)
        out[i] = blend(back[i], out[i] & 0xffffff, ((out[i] >> 24) * opacity + 127) / 255);
}

// For unscaled bitmaps skip transparent groups, swizzle opaque groups
// together and use the exact scalar blend for antialiased edge pixels.
static void rgba_row(u32 *out, const u8 *src, int count) {
    int i = 0;
#if USE_QUADS
    for (; i + 4 <= count; i += 4) {
        Quad q = *(const Quad *)(src + 4 * i);
        if (!(__builtin_reduce_or(q) >> 24)) continue;
        if ((__builtin_reduce_and(q) >> 24) == 255) {
            *(Quad *)(out + i) = ((q & 255) << 16) | (q & 0xff00) | ((q >> 16) & 255);
            continue;
        }
        for (int j = 0; j < 4; j++) {
            const u8 *p = src + 4 * (i + j);
            out[i + j] = blend(out[i + j], (p[0] << 16) | (p[1] << 8) | p[2], p[3]);
        }
    }
#endif
    for (; i < count; i++) {
        const u8 *p = src + 4 * i;
        out[i] = blend(out[i], (p[0] << 16) | (p[1] << 8) | p[2], p[3]);
    }
}
