#pragma once
// Original outlines in half-pixel units. Each hotspot is part of the shape,
// so switching from the arrow to a hand never moves the actual click.
typedef struct {
    u8 x, y;
} Point;
static const Point arrow[] = {{6, 6}, {36, 30}, {22, 30}, {29, 44}, {22, 47}, {15, 33}, {6, 42}};
static const Point hand[] = {{16, 30}, {16, 10}, {17, 7},  {19, 6},  {21, 6},  {23, 7},  {24, 10},
                             {24, 24}, {26, 24}, {26, 18}, {28, 16}, {30, 16}, {32, 18}, {32, 25},
                             {34, 25}, {34, 20}, {36, 18}, {40, 18}, {42, 20}, {42, 27}, {44, 27},
                             {44, 24}, {46, 22}, {48, 22}, {50, 25}, {50, 34}, {49, 39}, {45, 48},
                             {20, 48}, {17, 43}, {6, 30},  {6, 27},  {8, 25},  {11, 25}};
static const Point beam[] = {{17, 8},  {39, 8},  {39, 11}, {30, 11}, {30, 45}, {39, 45},
                             {39, 48}, {17, 48}, {17, 45}, {26, 45}, {26, 11}, {17, 11}};
static const Point crosshair[] = {{27, 4},  {29, 4},  {29, 27}, {52, 27}, {52, 29}, {29, 29},
                                  {29, 52}, {27, 52}, {27, 29}, {4, 29},  {4, 27},  {27, 27}};
static const Point move[] = {{28, 4},  {37, 14}, {30, 14}, {30, 26}, {42, 26}, {42, 19}, {52, 28}, {42, 37},
                             {42, 30}, {30, 30}, {30, 42}, {37, 42}, {28, 52}, {19, 42}, {26, 42}, {26, 30},
                             {14, 30}, {14, 37}, {4, 28},  {14, 19}, {14, 26}, {26, 26}, {26, 14}, {19, 14}};
static const Point grab[] = {{14, 29}, {11, 12}, {15, 9},  {18, 11}, {21, 24}, {22, 7},  {26, 5},  {29, 7},
                             {29, 23}, {33, 10}, {38, 10}, {40, 13}, {36, 26}, {43, 17}, {47, 18}, {48, 21},
                             {41, 38}, {34, 49}, {19, 49}, {6, 28},  {8, 24},  {12, 26}};
static const Point fist[] = {{14, 30}, {14, 21}, {18, 18}, {21, 20}, {22, 16}, {26, 14},
                             {30, 16}, {31, 19}, {34, 17}, {38, 18}, {39, 22}, {42, 21},
                             {46, 24}, {44, 37}, {35, 46}, {20, 46}, {7, 34},  {8, 28}};
static const Point resize_h[] = {{5, 28},  {17, 16}, {17, 26}, {39, 26}, {39, 16},
                                 {51, 28}, {39, 40}, {39, 30}, {17, 30}, {17, 40}};
static const Point resize_v[] = {{28, 5},  {40, 17}, {30, 17}, {30, 39}, {40, 39},
                                 {28, 51}, {16, 39}, {26, 39}, {26, 17}, {16, 17}};
enum { CURSOR_SIZE = 30, MAX_SIDE = CURSOR_SIZE * 2 };
typedef struct {
    u8 fill, outline;
} Coverage;
typedef struct {
    const Point *path;
    int count, hot_x, hot_y, ready;
    Coverage *mask;
} Sprite;
static Coverage masks[NO_CURSOR + 1][MAX_SIDE * MAX_SIDE];
static Sprite sprites[] = {{arrow, COUNT(arrow), 3, 3, 0, masks[ARROW]},
                           {hand, COUNT(hand), 10, 3, 0, masks[HAND]},
                           {beam, COUNT(beam), 14, 14, 0, masks[I_BEAM]},
                           {crosshair, COUNT(crosshair), 14, 14, 0, masks[CROSSHAIR]},
                           {move, COUNT(move), 14, 14, 0, masks[MOVE]},
                           {grab, COUNT(grab), 14, 14, 0, masks[GRAB]},
                           {fist, COUNT(fist), 14, 14, 0, masks[GRABBING]},
                           {resize_h, COUNT(resize_h), 14, 14, 0, masks[RESIZE_H]},
                           {resize_v, COUNT(resize_v), 14, 14, 0, masks[RESIZE_V]},
                           {0},
                           {0, 0, 14, 14, 0, masks[NOT_ALLOWED - 1]}};

// Rasterize once at the display scale. A 4x4 sample grid covers the interior
// and a round join around each edge, without floating point or font assets.
static void rasterize(Sprite *s, int scale) {
    int side = CURSOR_SIZE * scale, radius = 11 * scale;
    for (int y = 0; y < side * 4; ++y)
        for (int x = 0; x < side * 4; ++x) {
            int inside = 0, edge = 0;
            Point a = {0};
            if (s->path)
                a = s->path[s->count - 1];
            else {
                int dx = x * 2 + 1 - 112 * scale, dy = y * 2 + 1 - 112 * scale, sq = scale * scale;
                int distance = dx * dx + dy * dy, line = (dx - dy) * (dx - dy);
                inside = distance <= 88 * 88 * sq && (distance >= 64 * 64 * sq || line <= 17 * 17 * sq);
                edge = distance <= 99 * 99 * sq && (distance >= 53 * 53 * sq || line <= 33 * 33 * sq);
            }
            for (int k = 0; k < s->count; ++k) {
                Point b = s->path[k];
                int dx = (b.x - a.x) * scale * 4, dy = (b.y - a.y) * scale * 4;
                int u = x * 2 + 1 - a.x * scale * 4, v = y * 2 + 1 - a.y * scale * 4;
                int cross = v * dx - u * dy, along = u * dx + v * dy, len = dx * dx + dy * dy;
                if ((v < 0) != (v < dy) && (dy > 0 ? cross > 0 : cross < 0)) inside ^= 1;
                if (u * u + v * v <= radius * radius ||
                    (along > 0 && along < len && (long long)cross * cross <= radius * radius * len))
                    edge = 1;
                a = b;
            }
            Coverage *p = &s->mask[(y / 4) * side + x / 4];
            p->fill += inside;
            p->outline += edge || inside;
        }
    s->ready = 1;
}
#include "scanout.h"
static Status present(const Cursor *c, int full) {
    static Region old;
    static u32 saved[MAX_SIDE * MAX_SIDE];
    Region previous = old;
#if WIFI_SPINNER
    if (spinner_damage.w) {
        Status status = blit_region(spinner_damage);
        spinner_damage = (Region){0};
        if (status || (!c->visible && !old.w)) return status;
        // Composite the pointer above the updated badge, even if it did not move.
        full = 0;
    }
#endif
    if (!c->visible) {
        old = (Region){0};
        return present_frame(previous);
    }

    int scale = sys.width >= 2560 || sys.height >= 1600 ? 2 : 1;
    int side = CURSOR_SIZE * scale;
    int kind = cursor_kind();
    Style *custom = 0;
#if USE_CURSOR_IMAGES
    custom = cursor_style();
#endif
    if (!custom && kind == NO_CURSOR) {
        old = (Region){0};
        return full ? present_frame(previous) : previous.w ? blit_region(previous) : 0;
    }
    Sprite *s = &sprites[custom ? ARROW : kind];
    if (!custom && !s->ready) rasterize(s, scale);
    if (custom) side = max_i(custom->cursor_image->width, custom->cursor_image->height);
    int left = c->x - (custom ? custom->hot_x : s->hot_x * scale),
        top = c->y - (custom ? custom->hot_y : s->hot_y * scale);
    int x0 = max_i(left, 0), y0 = max_i(top, 0);
    int x1 = min_i(left + side, sys.width), y1 = min_i(top + side, sys.height);
    Region box = {x0, y0, x1 - x0, y1 - y0};
    Region update = box;
    if (!full && old.w) {
        int x = min_i(old.x, x0), y = min_i(old.y, y0);
        int w = max_i(old.x + old.w, x1) - x, h = max_i(old.y + old.h, y1) - y;
        if (w * h <= 4 * side * side)
            update = (Region){x, y, w, h};
        else {
            Status result = blit_region(old);
            if (result) return result;
        }
    }
    old = box;

    // The backing buffer always holds clean application pixels between frames.
    // Composite the small overlay only while the firmware copies the pixels.
    // Always include the old hotspot because retained pixels have no cursor.
    u32 ink = c->down ? 0xc0c0c0 : 0xffffff;
    for (int y = y0; y < y1; ++y)
        for (int x = x0; x < x1; ++x) {
            int i = (y - top) * side + x - left;
            u32 *pixel = &pixels[y * sys.width + x];
            saved[i] = *pixel;
#if USE_CURSOR_IMAGES
            if (custom) {
                const Image *im = custom->cursor_image;
                int u = x - left, v = y - top;
                if (u < im->width && v < im->height) {
                    const u8 *rgba = im->rgba + 4 * (v * im->width + u);
                    *pixel =
                        blend(*pixel, (rgba[0] << 16) | (rgba[1] << 8) | rgba[2], rgba[3] + (rgba[3] == 255));
                }
                continue;
            }
#endif
            Coverage p = s->mask[i];
            if (p.outline) {
                u32 color = blend(0x111111, ink, 256 * p.fill / p.outline);
                *pixel = blend(*pixel, color, 16 * p.outline);
            }
        }
    Status result = full ? present_frame(previous) : blit_region(update);
    for (int y = y0; y < y1; ++y)
        memcpy(pixels + y * sys.width + x0, saved + (y - top) * side + x0 - left, box.w * sizeof(u32));
    return result;
}
