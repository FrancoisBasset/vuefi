#pragma once
// Module arithmetic stays in double precision until it crosses VueFI's
// signed scalar ABI. No host JS runtime or freestanding C library is required.
static int mod_int(double a) {
    if (a >= -2147483648.0 && a < 2147483648.0) return (int)a;
    check(0, L"Module result outside the integer range");
    return 0;
}
static double mod_div(double a, double b) {
    check(b != 0, L"Division by zero in a module");
    return b ? a / b : 0;
}
static double mod_rem(double a, double b) {
    double q = mod_div(a, b);
    if (q > -9.22e18 && q < 9.22e18) return a - (long long)q * b;
    check(0, L"Module remainder out of range");
    return 0;
}
static double mod_floor(double a) {
    if (!(a >= -4503599627370496.0 && a <= 4503599627370496.0)) return a;
    long long i = (long long)a;
    return (double)i - (i > a);
}
static double mod_pow(double a, double b) {
    if (!(b >= -1024 && b <= 1024 && b == (int)b)) {
        check(0, L"Use a small integer exponent");
        return 0;
    }
    int n = (int)(b < 0 ? -b : b);
    double p = 1;
    for (; n; n >>= 1, a *= a)
        if (n & 1) p *= a;
    return b < 0 ? mod_div(1, p) : p;
}
static double mod_min(double a, double b) {
    return a < b ? a : b;
}
static double mod_max(double a, double b) {
    return a > b ? a : b;
}
static Text mod_class(Text prefix, Text token) {
    if (!*token) return prefix;
    return *prefix ? concat(concat(prefix, L" "), token) : token;
}
static Text mod_char(Text s, int index) {
    if (index < 0 || index >= length(s)) return L"";
    u16 out[2] = {s[index], 0};
    return concat(L"", out);
}
static int mod_at(int idx, int n) {
    if (idx >= 0 && idx < n) return idx;
    check(0, L"Module array index out of bounds");
    return 0;
}
static double mod_tan(double x) {
    return mod_div(v_sin(x), v_cos(x));
}
static double mod_sign(double x) {
    return x > 0 ? 1 : x < 0 ? -1 : 0;
}
static double mod_ceil(double x) {
    return -mod_floor(-x);
}
static double mod_round(double x) {
    return mod_floor(x + 0.5);
}
static int mod_i32(double n) {
    if (n > -9.22e18 && n < 9.22e18) return (int)(u32)(long long)n;
    check(0, L"Module bitwise operand is too large");
    return 0;
}
static int mod_compare(Text a, Text b) {
    while (*a && *a == *b) {
        a++;
        b++;
    }
    return (int)*a - (int)*b;
}
#include "date.h"
#include "color.h"
