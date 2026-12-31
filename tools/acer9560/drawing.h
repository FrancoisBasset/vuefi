// SPDX-License-Identifier: MIT
#pragma once
#if !IWM_HEADLESS
typedef struct {
    int start;
    short x, y, width, height, advance;
} Glyph;
typedef struct {
    int size, bold, family;
    const Glyph *glyph;
    const u8 *alpha;
} Font;
#include "atlas.h"

enum { BG = 0x0d1b20, PANEL = 0x152b33, FG = 0xecf5f6, SUB = 0xb6ccd1, TEAL = 0x66e0c3, WARN = 0xffbc84 };
#endif
static struct {
    volatile u32 *base;
    int width, height, stride, swap;
#if !IWM_HEADLESS
    int x, top, step, size, width_px;
    const Font *body, *title;
#endif
} fb;

static int screen_init(void) {
    Graphics *g = st->output_handle ? protocol(st->output_handle, &graphics_id) : NULL;
    if (!g) g = protocol(NULL, &graphics_id);
    Mode *m = g ? g->mode : NULL;
    if (!m || !m->framebuffer || (m->framebuffer & 3) || !m->info || m->info_size < sizeof(Info)) return 0;
    Info i = *m->info;
    if (i.width < 640 || i.height < 480 || i.width > 8192 || i.height > 8192 || i.stride < i.width ||
        i.stride > 16384 || i.format > 1 || m->size < 4ULL * i.stride * i.height ||
        m->framebuffer < 0x100000 || m->framebuffer > (1ULL << 47) - 4ULL * i.stride * i.height)
        return 0;
    fb.base = (volatile u32 *)m->framebuffer;
    fb.width = i.width;
    fb.height = i.height;
    fb.stride = i.stride;
    fb.swap = i.format == 0;
#if !IWM_HEADLESS
    int index = 0;
    for (int j = 2; j < 10; j += 2)
        if (fonts[j].size * 46 <= fb.width && fonts[j].size * 33 <= fb.height) index = j;
    fb.body = &fonts[index];
    fb.title = &fonts[index + 1];
    fb.size = fb.body->size;
    fb.step = fb.size * 3 / 2;
    fb.width_px = fb.size * 42;
    fb.x = (fb.width - fb.width_px) / 2;
    fb.top = (fb.height - fb.step * 20) / 2;
#endif
    return 1;
}
#if !IWM_HEADLESS
static u32 native_color(u32 c) {
    return fb.swap ? ((c & 255) << 16) | (c & 0xff00) | (c >> 16) : c;
}
static void rect(int x, int y, int w, int h, u32 rgb) {
    if (x < 0 || y < 0 || x + w > fb.width || y + h > fb.height) return;
    u32 color = native_color(rgb);
    for (int row = y; row < y + h; row++) {
        volatile u32 *p = fb.base + row * fb.stride + x;
        for (int i = 0; i < w; i++)
            p[i] = color;
    }
}
static u32 mix(u32 a, u32 b, u32 alpha) {
    u32 color = 0;
    for (int k = 0; k < 24; k += 8) {
        u32 value = ((a >> k & 255) * (255 - alpha) + (b >> k & 255) * alpha + 127) / 255;
        color |= value << k;
    }
    return color;
}
static int ink(int x, int row, Text s, u32 color, u32 bg, const Font *face) {
    int y = fb.top + row * fb.step + fb.size;
    while (*s) {
        unsigned c = *s++;
        if (c < 32 || c > 255) c = '?';
        const Glyph *g = face->glyph + (c - 32);
        if (x + g->advance > fb.width) break;
        for (int iy = 0; iy < g->height; iy++) {
            int py = y + g->y + iy;
            if ((unsigned)py >= (unsigned)fb.height) continue;
            for (int ix = 0; ix < g->width; ix++) {
                int px = x + g->x + ix;
                if ((unsigned)px >= (unsigned)fb.width) continue;
                u8 a = face->alpha[g->start + iy * g->width + ix];
                if (a) fb.base[py * fb.stride + px] = native_color(mix(bg, color, a));
            }
        }
        x += g->advance;
    }
    return x;
}
static int line(int col, int row, Text s, u32 color) {
    return ink(fb.x + col * fb.size, row, s, color, BG, fb.body);
}
static Text number(u64 n) {
    static u16 buf[21];
    int i = 20;
    do {
        buf[--i] = '0' + n % 10;
        n /= 10;
    } while (n);
    return buf + i;
}
static Text hex8(u32 v) {
    static u16 buf[9];
    for (int i = 7; i >= 0; i--, v >>= 4)
        buf[i] = "0123456789ABCDEF"[v & 15];
    return buf;
}
static void heading(Text title) {
    rect(0, 0, fb.width, fb.height, BG);
    int end = line(0, 0, L"VueFI   /   ", TEAL);
    ink(end, 0, TARGET_TITLE, SUB, BG, fb.body);
    ink(fb.x, 2, title, FG, BG, fb.title);
}
static void option(int row, Text key, Text text) {
    rect(fb.x, fb.top + row * fb.step - fb.size / 3, fb.width_px, fb.step + fb.size / 2, PANEL);
    ink(fb.x + fb.size, row, key, TEAL, PANEL, fb.body);
    ink(fb.x + fb.size * 6, row, text, FG, PANEL, fb.body);
}
#endif
