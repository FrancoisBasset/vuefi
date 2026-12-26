#pragma once
static u32 blend(u32 a, u32 b, int alpha) {
    if (alpha >= 255) return b;
    if (alpha <= 0) return a;
    u32 t = (u32)alpha, s = 256 - t;
    u32 rb = ((a & 0xff00ff) * s + (b & 0xff00ff) * t) >> 8;
    u32 g = ((a & 0xff00) * s + (b & 0xff00) * t) >> 8;
    return (rb & 0xff00ff) | (g & 0xff00);
}
static void dot(int x, int y, u32 color, int alpha) {
    if ((u32)x >= (u32)sys.width || (u32)y >= (u32)sys.height) return;
    u32 *pixel = pixels + y * sys.width + x;
    *pixel = blend(*pixel, color, alpha);
}
static int coverage(int x, int y, int w, int h, int r) {
    int dx = r - min_i(x, w - x - 1), dy = r - min_i(y, h - y - 1);
    if (dx <= 0 || dy <= 0) return 255;
    int d = r * r - dx * dx - dy * dy + dx + dy;
    return clamp(128 + d * 128 / r, 0, 255);
}
// Border and background are composited independently, including a transparent fill.
static void rect(int x, int y, int w, int h, int r, u32 bg, int border, u32 stroke) {
    if (w <= 0 || h <= 0 || (!border && bg == TRANSPARENT)) return;
    r = min_i(r, min_i(w, h) / 2);
    int left = max_i(x, 0), right = min_i(sys.width, x + w);
    int top = max_i(y, 0), bottom = min_i(sys.height, y + h);
    for (int j = top; j < bottom; ++j) {
        for (int i = left; i < right; ++i) {
            u32 *p = pixels + j * sys.width + i;
            int a = coverage(i - x, j - y, w, h, r);
            if (!a) continue;
            if (bg != TRANSPARENT) *p = blend(*p, bg, a);
            if (border) {
                int dx = i - x - border, dy = j - y - border, iw = w - 2 * border, ih = h - 2 * border;
                int inside = dx >= 0 && dx < iw && dy >= 0 && dy < ih;
                int b = inside ? coverage(dx, dy, iw, ih, max_i(0, r - border)) : 0;
                *p = blend(*p, stroke, min_i(a, 255 - b));
            }
        }
    }
}
static void draw_text(Node *n, int focused) {
    Style *s = &n->s;
    Text str = pool + n->start;
    int left = n->x + s->px, w = n->w - 2 * s->px;
    int line = line_height(n), y = n->y + s->py - scroll;
    if (n->model && w <= 0) return;
    u32 color = s->color;
    if (n->model && !*n->model) color = blend(color, s->bg == TRANSPARENT ? 0x808080 : s->bg, 92);
    if (n->h > line + 2 * s->py && string_width(n, str, COUNT(pool)) <= w) y += (n->h - line - 2 * s->py) / 2;
    do {
        int len = next_line(n, str, w);
        int width = string_width(n, str, len);
        int x = left + offset(s->text_align, w - width);
        int baseline = y + (line + (s->size * 73 / 100)) / 2;
        if (n->model) {
            if (!*n->model) {
                if (focused && x == left) x += 3;
            } else if (width + 2 > w)
                x = left + w - width - 2;
        }
        for (int k = 0; k < len; ++k) {
            const Glyph *g = glyph(n->font, str[k]);
            const u8 *mask = n->font->alpha + g->start;
            for (int row = 0; row < g->height; ++row) {
                int py = baseline + g->y + row;
                if (py < n->y - scroll || py >= n->y - scroll + n->h) continue;
                for (int col = 0; col < g->width; ++col) {
                    int px = x + g->x + col;
                    if (px < n->x || px >= n->x + n->w) continue;
                    if (n->model && (px < left || px >= left + w)) continue;
                    dot(px, py, color, mask[row * g->width + col]);
                }
            }
            x += g->advance + s->spacing;
        }
        if (focused && n->model && w >= 2) {
            int top = max_i(y, n->y - scroll + s->border);
            int bottom = min_i(y + line, n->y + n->h - scroll - s->border);
            rect(*n->model ? min_i(x, left + w - 2) : left, top, 2, bottom - top, 0, s->color, 0, 0);
        }
        str += len;
        while (*str == ' ')
            ++str;
        y += line;
    } while (*str && y < sys.height);
}
static void draw_picture(Node *n) {
    const Image *im = n->image;
    int px = n->s.px + n->s.border, py = n->s.py + n->s.border;
    int x = n->x + px, y = n->y - scroll + py;
    int w = n->w - 2 * px, h = n->h - 2 * py;
    int r = clamp(n->s.radius - min_i(px, py), 0, max_i(0, min_i(w, h) / 2));
    for (int j = max_i(0, -y); j < min_i(h, sys.height - y); ++j) {
        for (int i = max_i(0, -x); i < min_i(w, sys.width - x); ++i) {
            int u = i * im->width / w, v = j * im->height / h;
            const u8 *p = im->rgba + 4 * (v * im->width + u);
            dot(x + i, y + j, (u32)(p[0] << 16 | p[1] << 8 | p[2]), p[3] * coverage(i, j, w, h, r) / 255);
        }
    }
}
#include "player.h"
static void draw_focus(Node *n, int y) {
    Style *s = &n->s;
    int width = s->outline_width;
    if (!width) return;
    int pad = width + 2, radius = s->radius ? s->radius + pad : 0;
    // Two neutral strokes keep keyboard focus visible on light and dark surfaces.
    u32 ink = s->outline_color;
    if (ink == TRANSPARENT) {
        ink = 0x333333;
        if (width > 1) {
            rect(n->x - pad, y - pad, n->w + 2 * pad, n->h + 2 * pad, radius, TRANSPARENT, width, 0xffffff);
            --width;
        }
    }
    rect(n->x - pad, y - pad, n->w + 2 * pad, n->h + 2 * pad, radius, TRANSPARENT, width, ink);
}
static void paint(void) {
    for (int i = 0; i < sys.width * sys.height; ++i)
        pixels[i] = 0xffffff;
    if (fault) {
        Node message = {.font = fonts, .x = 24, .w = sys.width - 48, .y = 24, .h = 80};
        message.s.color = 0x991b1b;
        message.s.size = fonts->size;
        used = scroll = 0;
        append_str(L"VueFI  /  ");
        append_str(fault);
        draw_text(&message, 0);
        return;
    }
#if USE_MEDIA
    if (fullscreen) {
        Node full = media_full();
        draw_media(&full);
        return;
    }
#endif
    for (int i = 0; i < count; ++i) {
        Node *n = &nodes[i];
        Style *s = &n->s;
        int y = n->y - scroll;
        if (y + n->h <= 0 || y >= sys.height) continue;
        u32 bg = hover == i && s->hover_bg != TRANSPARENT ? s->hover_bg : s->bg;
        rect(n->x, y, n->w, n->h, s->radius, bg, s->border, s->stroke);
        if (n->font) draw_text(n, i == focus);
#if USE_MEDIA
        if (n->player)
            draw_media(n);
        else
#endif
            if (n->image)
            draw_picture(n);
        if (i == focus && n->interactive) draw_focus(n, y);
    }
    if (content_height > sys.height) {
        int bar = max_i(12, sys.height * sys.height / content_height);
        int top = (int)((long long)scroll * (sys.height - bar) / (content_height - sys.height));
        rect(sys.width - 5, top, 4, bar, 0, 0x808080, 0, 0);
    }
}
