#pragma once
// Models, file paths and public string offsets use UTF-16. Keep surrogate
// pairs and an optional presentation selector together during layout, hit
// testing and edits. ZWJ sequences and shaping are outside this renderer.
static int high_surrogate(u16 c) {
    return c >= 0xd800 && c <= 0xdbff;
}
static int low_surrogate(u16 c) {
    return c >= 0xdc00 && c <= 0xdfff;
}
static int presentation_mark(u16 c) {
    return c == 0xfe0e || c == 0xfe0f;
}
static u32 code_point(Text p) {
    if (high_surrogate(*p) && low_surrogate(p[1]))
        return 0x10000u + ((*p - 0xd800u) << 10) + (p[1] - 0xdc00u);
    return *p;
}
static int glyph_units(Text p) {
    int n = 1 + (high_surrogate(*p) && low_surrogate(p[1]));
    return n + (*p > 32 && presentation_mark(p[n]));
}
static int glyph_start(Text text, int at) {
    if (at && presentation_mark(text[at]) && text[at - 1] > 32) at--;
    if (at && low_surrogate(text[at]) && high_surrogate(text[at - 1])) at--;
    return at;
}
static int previous_glyph(Text text, int at) {
    return at ? glyph_start(text, at - 1) : 0;
}
static int following_glyph(Text text, int at) {
    return text[at] ? at + glyph_units(text + at) : at;
}
