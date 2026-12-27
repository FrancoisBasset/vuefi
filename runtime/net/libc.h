#pragma once
// Minimal string operations referenced by the freestanding network modules.
usize strlen(const char *s) {
    const char *end = s;
    while (*end)
        end++;
    return end - s;
}
int strncmp(const char *x, const char *y, usize n) {
    for (usize i = 0; i < n; i++) {
        int d = (u8)x[i] - (u8)y[i];
        if (d || !x[i]) return d;
    }
    return 0;
}
int atoi(const char *s) {
    int n = 0;
    while (*s >= '0' && *s <= '9') {
        int d = *s++ - '0';
        if (n > (2147483647 - d) / 10) return 0;
        n = 10 * n + d;
    }
    return n;
}
