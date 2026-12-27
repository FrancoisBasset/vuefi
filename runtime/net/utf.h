#pragma once
// Network text is UTF-8. Reject broken sequences and truncation explicitly.
static int net_decode(u16 *dest, int room, const u8 *data, int size) {
    int pos = 0;
    for (int i = 0; i < size;) {
        u32 cp = data[i++];
        if (!cp) return 0;
        if (cp >= 0x80) {
            if (cp < 0xc2 || cp > 0xf4) return 0;
            int extra = cp < 0xe0 ? 1 : cp < 0xf0 ? 2 : 3;
            cp &= (1u << (6 - extra)) - 1;
            if (extra > size - i) return 0;
            for (int j = 0; j < extra; j++) {
                if ((data[i] & 0xc0) != 0x80) return 0;
                cp = (cp << 6) | (data[i++] & 63);
            }
            if ((extra == 2 && cp < 0x800) || (extra == 3 && cp < 0x10000) || cp > 0x10ffff ||
                (cp >= 0xd800 && cp <= 0xdfff))
                return 0;
        }
        if (cp > 0xffff) {
            cp -= 65536;
            if (pos + 2 >= room) return 0;
            dest[pos++] = 0xd800 + (cp >> 10);
            cp = 0xdc00 + (cp & 1023);
        } else if (pos + 1 >= room)
            return 0;
        dest[pos++] = cp;
    }
    dest[pos] = 0;
    return 1;
}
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
