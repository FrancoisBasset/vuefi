#pragma once
// Unlike a box shadow the mask is the composited alpha of the subtree,
// including holes in PNGs and the transparent space between glyphs.
static void filter_shadow(Style *s, u32 *src, int w, int h) {
    const ShadowList *effects = s->drop;
    u32 *mask = src + w * h;
    for (int k = effects->count - 1; k >= 0; k--) {
        const Shadow *p = effects->items + k;
        int dx = shadow_px(s, p->x, 512), dy = shadow_px(s, p->y, 512);
        int radius = shadow_px(s, p->blur, 128);
        u32 ink = shadow_ink(s, p);
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++) {
                int u = x - dx, v = y - dy;
                mask[y * w + x] = u >= 0 && u < w && v >= 0 && v < h ? src[v * w + u] & 0xff000000u : 0;
            }
        // Keep the rolling blur buffer bounded even for arbitrary values.
        blur_surface(mask, w, h, min_i(radius, 64));
        if (radius > 64) blur_surface(mask, w, h, radius - 64);
        for (int i = 0; i < w * h; i++) {
            int a = src[i] >> 24;
            int extra = (mask[i] >> 24) * (ink >> 24) * (255 - a) / 65025;
            if (extra)
                src[i] = ((u32)(a + extra) << 24) |
                         blend(ink & 0xffffff, src[i] & 0xffffff, 255 * a / (a + extra));
        }
    }
}
