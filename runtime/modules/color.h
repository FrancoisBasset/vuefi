#pragma once
static int mod_byte(double x) {
    return (int)v_bound(x + 0.5, 0, 255);
}
static int mod_rgb(double r, double g, double b) {
    return mod_byte(r) * 65536 + mod_byte(g) * 256 + mod_byte(b);
}
static int mod_parse_rgb(Text text) {
    if (*text == '#') text++;
    int n = length(text), rgb = 0;
    if (n == 3 || n == 6) {
        int i = 0;
        for (; i < n; i++) {
            int c = text[i];
            int digit = c >= '0' && c <= '9'   ? c - '0'
                        : c >= 'a' && c <= 'f' ? c - 'a' + 10
                        : c >= 'A' && c <= 'F' ? c - 'A' + 10
                                               : -1;
            if (digit < 0) break;
            rgb = n == 3 ? rgb * 256 + digit * 17 : rgb * 16 + digit;
        }
        if (i == n) return rgb;
    }
    check(0, L"Use a #rgb or #rrggbb color");
    return 0;
}
static int mod_hsl(double h, double s, double l) {
    h = mod_rem(h, 360);
    if (h < 0) h += 360;
    h /= 60;
    s = v_bound(s, 0, 1);
    l = v_bound(l, 0, 1);
    double c = (1 - v_abs(2 * l - 1)) * s, x = c * (1 - v_abs(mod_rem(h, 2) - 1)), m = l - c / 2;
    double r = h < 1 || h >= 5 ? c : h < 2 || h >= 4 ? x : 0;
    double g = h < 1 || (h >= 3 && h < 4) ? x : h < 3 ? c : 0;
    double b = h < 2 ? 0 : h < 3 || h >= 5 ? x : c;
    return mod_rgb(255 * (r + m), 255 * (g + m), 255 * (b + m));
}
static Text mod_hex(int rgb) {
    static const u16 digits[] = L"0123456789abcdef";
    u16 text[8] = L"#000000";
    for (int i = 6; i > 0; i--, rgb >>= 4)
        text[i] = digits[rgb & 15];
    return concat(L"", text);
}
static int mod_mix(int a, int b, double t, int linear) {
    int rgb = 0;
    t = v_bound(t, 0, 1);
    for (int i = 0; i < 24; i += 8) {
        double x = (a >> i) & 255, y = (b >> i) & 255;
        double v = linear ? v_sqrt(x * x * (1 - t) + y * y * t) : x * (1 - t) + y * t;
        rgb |= mod_byte(v) << i;
    }
    return rgb;
}
