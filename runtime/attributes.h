#pragma once
static int css_letter(int c, int fold) {
    return fold && c >= 'A' && c <= 'Z' ? c + 32 : c;
}
// Match a bound attribute without allocating temporary substrings. The
// order of operators is shared with attributeMatch in selectors.js.
static int css_attribute(Text value, Text expected, int op, int fold) {
    if (!value) return 0;
    int n = length(value), m = length(expected);
    if (m > n || (!m && op > 0) || (!op && m != n)) return 0;
    int first = op == 4 ? n - m : 0;
    int last = op == 1 || op == 5 ? n - m : first;
    for (int i = first; i <= last; i++) {
        if (op == 1 && ((i && value[i - 1] > 32) || value[i + m] > 32)) continue;
        if (op == 2 && value[m] && value[m] != '-') continue;
        int j = 0;
        while (j < m && css_letter(value[i + j], fold) == css_letter(expected[j], fold))
            j++;
        if (j == m) return 1;
    }
    return 0;
}
