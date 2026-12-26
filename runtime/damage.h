#pragma once
#include "spans.h"

// The retained frame is a clean copy of the last submitted application
// pixels. Start a fresh back buffer on the first paint after submission.
// Several events may draw before the firmware has seen even one update.
static u32 *retained, *spare;
static void begin_paint(void) {
    if (spare && retained == pixels) {
        pixels = spare;
        spare = retained;
    }
}
typedef struct {
    int x, y, w, h;
} Region;
static int same_block(const u32 *p, const u32 *q) {
#if USE_QUADS
    const Quad *a = (const Quad *)p, *b = (const Quad *)q;
    Quad diff = (a[0] ^ b[0]) | (a[1] ^ b[1]) | (a[2] ^ b[2]) | (a[3] ^ b[3]);
    return !__builtin_reduce_or(diff);
#else
    for (int i = 0; i < 16; i++)
        if (p[i] != q[i]) return 0;
    return 1;
#endif
}
// Compare exact pixels, never a hash. Once an interval has changed in
// this band we only need to examine the parts to its left and right.
// Bound the number of short firmware calls by merging adjacent bands.
enum { BAND_HEIGHT = 16 };
static Region dirty_band(int y, Region old_cursor) {
    int bottom = min_i(sys.height, y + BAND_HEIGHT);
    int left = sys.width, right = 0;
    if (old_cursor.w && y < old_cursor.y + old_cursor.h && bottom > old_cursor.y) {
        left = old_cursor.x;
        right = left + old_cursor.w;
    }
    for (int j = y; j < bottom && (left || right < sys.width); j++) {
        const u32 *a = pixels + j * sys.width, *b = retained + j * sys.width;
        int x = 0;
        while (x + 16 <= left && same_block(a + x, b + x))
            x += 16;
        while (x < left && a[x] == b[x])
            x++;
        if (x == sys.width) continue;
        left = x;
        x = sys.width;
        while (x - 16 >= right && same_block(a + x - 16, b + x - 16))
            x -= 16;
        while (x > right && a[x - 1] == b[x - 1])
            x--;
        right = x;
    }
    return (Region){left, y, max_i(right - left, 0), bottom - y};
}
static int join_bands(Region *acc, Region next) {
    int x = min_i(acc->x, next.x), right = max_i(acc->x + acc->w, next.x + next.w);
    int h = next.y + next.h - acc->y;
    if ((right - x) * h > acc->w * acc->h + next.w * next.h + 2048) return 0;
    acc->x = x;
    acc->w = right - x;
    acc->h = h;
    return 1;
}
