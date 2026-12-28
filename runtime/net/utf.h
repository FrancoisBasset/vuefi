#pragma once
// Network text is UTF-8. Reject broken sequences and truncation explicitly.
#include "decode.h"
static int net_encode(u8 *out, int room, Text text) {
    int n = 0;
    while (*text) {
        u32 cp = code_point(text);
        if (cp >= 0xd800 && cp <= 0xdfff) return -1;
        text += cp > 65535 ? 2 : 1;
        int k = cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
        if (k >= room - n) return -1;
        if (k == 1)
            out[n++] = cp;
        else {
            out[n++] = (k == 2 ? 192 : k == 3 ? 224 : 240) | (cp >> (6 * (k - 1)));
            for (int i = k - 2; i >= 0; i--)
                out[n++] = 128 | ((cp >> (6 * i)) & 63);
        }
    }
    out[n] = 0;
    return n;
}
static void net_clear(void *bytes, usize size) {
    volatile u8 *p = bytes;
    while (size--)
        *p++ = 0;
}
