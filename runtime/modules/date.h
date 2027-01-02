#pragma once
// Firmware civil time. The compiler maps the two libraries' format tokens
// to Y M D h m s, preserving literal separators.
typedef struct {
    int y, m, d, h, min, s;
} ModDate;
static int mod_digits(Text t, int n) {
    int value = 0;
    for (int i = 0; i < n; i++) {
        if (t[i] < '0' || t[i] > '9') return -1;
        value = value * 10 + t[i] - '0';
    }
    return value;
}
static int mod_days(int y, int m) {
    static const int days[] = {0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
    return m < 1 || m > 12 ? 0 : days[m] + (m == 2 && y % 4 == 0 && (y % 100 != 0 || y % 400 == 0));
}
static int mod_valid_date(ModDate d) {
    return d.y >= 1 && d.y <= 9999 && d.d >= 1 && d.d <= mod_days(d.y, d.m) && d.h >= 0 && d.h < 24 &&
           d.min >= 0 && d.min < 60 && d.s >= 0 && d.s < 60;
}
static ModDate mod_date(Text date, Text clock) {
    ModDate invalid = {0};
    int len = length(date);
    if (!clock && len == 19 && (date[10] == 'T' || date[10] == ' '))
        clock = date + 11;
    else if (len != 10)
        return invalid;
    if (date[4] != '-' || date[7] != '-') return invalid;
    if (!clock) clock = L"00:00:00";
    if (length(clock) != 8 || clock[2] != ':' || clock[5] != ':') return invalid;
    ModDate result = {mod_digits(date, 4),  mod_digits(date + 5, 2),  mod_digits(date + 8, 2),
                      mod_digits(clock, 2), mod_digits(clock + 3, 2), mod_digits(clock + 6, 2)};
    return mod_valid_date(result) ? result : invalid;
}
static ModDate mod_shift(ModDate d, double change) {
    if (!mod_valid_date(d) || !(change >= -36600 && change <= 36600)) return (ModDate){0};
    int day = d.d + (int)change;
    while (day > mod_days(d.y, d.m)) {
        day -= mod_days(d.y, d.m);
        if (++d.m > 12) {
            d.m = 1;
            d.y++;
        }
    }
    while (day < 1) {
        if (--d.m == 0) {
            d.m = 12;
            d.y--;
        }
        day += mod_days(d.y, d.m);
    }
    d.d = day;
    return mod_valid_date(d) ? d : (ModDate){0};
}
static Text mod_format(ModDate d, Text format) {
    if (!mod_valid_date(d)) return L"Invalid Date";
    u16 buf[128];
    int i = 0;
    for (; *format && i < 122; format++) {
        int n = *format == 'Y'   ? d.y
                : *format == 'M' ? d.m
                : *format == 'D' ? d.d
                : *format == 'h' ? d.h
                : *format == 'm' ? d.min
                : *format == 's' ? d.s
                                 : -1;
        if (n < 0) {
            buf[i++] = *format;
            continue;
        }
        if (*format == 'Y') {
            two(buf + i, n / 100);
            i += 2;
        }
        two(buf + i, n);
        i += 2;
    }
    buf[i] = 0;
    return concat(L"", buf);
}
