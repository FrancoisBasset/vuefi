#pragma once
#include "spans.h"

// Scatter one independently seekable VFM1 frame into the shared
// RGB565 buffer. The caller validates dimensions and buffer capacity.
// Runs and literal blocks can start at any 16-bit pixel. The stream
// window may be byte-aligned, so use the unaligned vector type.
static void frame_run(u16 *to, u16 color, int words) {
#if USE_QUADS
    u32 pair = color | ((u32)color << 16);
    Quad v = {pair, pair, pair, pair};
    while (words >= 32) {
        Quad *d = (Quad *)to;
        d[0] = d[1] = d[2] = d[3] = v;
        to += 32;
        words -= 32;
    }
#endif
    for (int i = 0; i < words; i++)
        to[i] = color;
}
static void frame_copy(u16 *to, const u8 *from, int words) {
#if USE_QUADS
    while (words >= 32) {
        Quad *d = (Quad *)to;
        const Quad *s = (const Quad *)from;
        d[0] = s[0];
        d[1] = s[1];
        d[2] = s[2];
        d[3] = s[3];
        to += 32;
        from += 64;
        words -= 32;
    }
#endif
    memcpy(to, from, words * 2);
}

static int frame_decode(u16 *to, int total, const u8 *ptr, u32 length) {
    const u8 *end = ptr + length;
    int i = 0;
    while (i < total) {
        if (end - ptr < 4) return 0;
        u32 code = ptr[0] | (ptr[1] << 8);
        ptr += 2;
        int n = (int)(code & 32767);
        if (!n || n > total - i) return 0;
        if (code & 0x8000) {
            u16 color = (u16)(ptr[0] | (ptr[1] << 8));
            ptr += 2;
            frame_run(to + i, color, n);
        } else {
            if (end - ptr < 2 * n) return 0;
            frame_copy(to + i, ptr, n);
            ptr += 2 * n;
        }
        i += n;
    }
    return ptr == end;
}
