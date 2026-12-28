// SPDX-License-Identifier: MIT
#pragma once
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
