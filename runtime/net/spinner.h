#pragma once
// This overlay belongs to the initial Wi-Fi connection only. A request
// waiting on the lease, a retry or a slow server never owns the indicator.
static int spinner_phase = -1;
static Region spinner_damage;

static int spinner_frame(void) {
    if (fault || !wifi_starting() || net.elapsed < 250) return -1;
    return (net.elapsed - 250) / 75 % 12;
}

// Measure the built-in Latin glyphs independently of the application's
// styles, scroll position and text pool. Match the dots' display scale.
static void spinner_badge(int x, int y, int r, int scale, u32 base) {
    Text label = L"Connecting to Wi-Fi";
    int width = 0, top = 0, bottom = 0;
    for (Text p = label; *p; ++p) {
        const Glyph *g = glyph(fonts, *p);
        width += g->advance;
        top = min_i(top, g->y);
        bottom = max_i(bottom, g->y + g->height);
    }
    int left = x - (width + 26) * scale;
    int edge = left - 16 * scale;
    // On a very narrow display keep the original circular indicator.
    if (edge < 0) {
        rect(x - r, y - r, 2 * r, 2 * r, r, base, scale, 0x49616d);
        return;
    }
    rect(edge, y - r, x + r - edge, 2 * r, r, base, scale, 0x49616d);
    int baseline = y - (top + bottom) * scale / 2;
    for (Text p = label; *p; ++p) {
        const Glyph *g = glyph(fonts, *p);
        const u8 *mask = fonts->alpha + g->start;
        for (int j = 0; j < g->height * scale; ++j)
            for (int i = 0; i < g->width * scale; ++i)
                dot(left + g->x * scale + i, baseline + g->y * scale + j, 0xf4f8fc,
                    mask[(j / scale) * g->width + i / scale]);
        left += g->advance * scale;
    }
}

static void draw_spinner(int phase, int fresh) {
    static const int offsets[] = {0, 6, 10, 12, 10, 6, 0, -6, -10, -12, -10, -6};
    const u32 base = 0x172531;
    int scale = sys.width >= 2560 || sys.height >= 1600 ? 2 : 1;
    int x = sys.width - 36 * scale, y = sys.height - 36 * scale;
    int r = 20 * scale, d = 2 * scale;
    spinner_phase = phase;
    spinner_damage = (Region){0};
    if (phase < 0 || x < r || y < r) return;
    reset_clip();
    if (fresh)
        spinner_badge(x, y, r, scale, base);
    else
        spinner_damage = (Region){x - r, y - r, 2 * r, 2 * r};
    for (int i = 0; i < 12; ++i) {
        int left = x + offsets[i] * scale - d;
        int top = y - offsets[(i + 3) % 12] * scale - d;
        int trail = (phase + 12 - i) % 12;
        u32 ink = blend(base, 0x62ebae, 255 - trail * 20);
        // Clear only the dot's opaque backing so antialiased edges never accumulate.
        if (!fresh) rect(left, top, 2 * d, 2 * d, 0, base, 0, 0);
        rect(left, top, 2 * d, 2 * d, d, ink, 0, 0);
    }
}
