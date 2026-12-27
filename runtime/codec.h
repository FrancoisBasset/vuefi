#pragma once
// The native media decoders use the ordinary C byte operations. They
// receive caller-owned storage and never open devices or files themselves.
void *memmove(void *dst, const void *src, usize length) {
    u8 *d = dst;
    const u8 *s = src;
    if ((usize)d < (usize)s) {
        for (usize i = 0; i < length; i++)
            d[i] = s[i];
    } else if (d != s) {
        while (length) {
            --length;
            d[length] = s[length];
        }
    }
    return dst;
}
int memcmp(const void *left, const void *right, usize n) {
    const u8 *a = left, *b = right;
    for (usize i = 0; i < n; i++)
        if (a[i] != b[i]) return (int)a[i] - b[i];
    return 0;
}
