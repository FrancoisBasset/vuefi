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
enum { CURSOR_SIZE = 30, MAX_SIDE = CURSOR_SIZE * 2 };
typedef struct {
    u8 fill, outline;
} Coverage;
typedef struct {
    const Point *path;
    int count, hot_x, hot_y, ready;
    Coverage *mask;
} Sprite;
static Coverage masks[3][MAX_SIDE * MAX_SIDE];
static Sprite sprites[] = {{arrow, COUNT(arrow), 3, 3, 0, masks[ARROW]},
                           {hand, COUNT(hand), 10, 3, 0, masks[HAND]},
                           {beam, COUNT(beam), 14, 14, 0, masks[I_BEAM]}};

// Rasterize once at the display scale. A 4x4 sample grid covers the interior
// and a round join around each edge, without floating point or font assets.
static void rasterize(Sprite *s, int scale) {
    int side = CURSOR_SIZE * scale, radius = 11 * scale;
    for (int y = 0; y < side * 4; ++y)
        for (int x = 0; x < side * 4; ++x) {
            int inside = 0, edge = 0;
            Point a = s->path[s->count - 1];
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
typedef struct {
    int x, y, w, h;
} Region;
static Status blit_region(Region r) {
    return display->blit(display, pixels + r.y * sys.width + r.x, 2, 0, 0, r.x, r.y, r.w, r.h, sys.width * 4);
}
static Status present(const Cursor *c, int full) {
    static Region old;
    static u32 saved[MAX_SIDE * MAX_SIDE];
    Region screen = {0, 0, sys.width, sys.height};
    if (!c->visible) return blit_region(screen);

    int scale = sys.width >= 2560 || sys.height >= 1600 ? 2 : 1;
    int side = CURSOR_SIZE * scale;
    Sprite *s = &sprites[cursor_kind()];
    if (!s->ready) rasterize(s, scale);
    int left = c->x - s->hot_x * scale, top = c->y - s->hot_y * scale;
    int x0 = max_i(left, 0), y0 = max_i(top, 0);
    int x1 = min_i(left + side, sys.width), y1 = min_i(top + side, sys.height);
    Region box = {x0, y0, x1 - x0, y1 - y0};
    Region update = full ? screen : box;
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
    // Composite the small overlay for the duration of a single firmware Blt.
    u32 ink = c->down ? 0x7ef1c7 : 0xffffff;
    for (int y = y0; y < y1; ++y)
        for (int x = x0; x < x1; ++x) {
            int i = (y - top) * side + x - left;
            Coverage p = s->mask[i];
            u32 *pixel = &pixels[y * sys.width + x];
            saved[i] = *pixel;
            if (y - top >= 2 * scale) {
                int j = i - 2 * scale * side;
                int shadow = 2 * s->mask[j].outline;
                if (x - left >= scale) shadow += s->mask[j - scale].outline;
                if (x - left + scale < side) shadow += s->mask[j + scale].outline;
                *pixel = blend(*pixel, 0x030615, shadow);
            }
            if (p.outline) {
                u32 color = blend(0x101524, ink, 256 * p.fill / p.outline);
                *pixel = blend(*pixel, color, 16 * p.outline);
            }
        }
    Status result = blit_region(update);
    for (int y = y0; y < y1; ++y)
        memcpy(pixels + y * sys.width + x0, saved + (y - top) * side + x0 - left, box.w * sizeof(u32));
    return result;
}
