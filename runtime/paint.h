#pragma once
#include "trig.h"
#include "spans.h"
#ifndef PREVIEW
#include "damage.h"
#endif
typedef struct {
    int left, top, right, bottom, alpha;
} ClipRect;
static ClipRect clip;
static void reset_clip(void) {
    clip = (ClipRect){0, 0, sys.width, sys.height, 255};
}
#if USE_COMPOSITE
static int layer_depth;
#endif
// Layer pixels store straight alpha. The ordinary GOP path keeps the
// reserved byte at zero and takes the fast opaque blend.
static void paint_pixel(u32 *pixel, u32 color, int alpha) {
#if USE_COMPOSITE
    if (layer_depth) {
        if (alpha >= 255) {
            *pixel = color | 0xff000000u;
            return;
        }
        int total = alpha + ((int)(*pixel >> 24) * (255 - alpha) + 127) / 255;
        if (total)
            *pixel = blend(*pixel & 0xffffff, color & 0xffffff, alpha * 255 / total) | ((u32)total << 24);
        return;
    }
#endif
    *pixel = blend(*pixel, color, alpha);
}
static void dot(int x, int y, u32 color, int alpha) {
    if (x < clip.left || y < clip.top || x >= clip.right || y >= clip.bottom) return;
    if (clip.alpha < 255) alpha = alpha * clip.alpha / 255;
    u32 *pixel = pixels + y * sys.width + x;
    paint_pixel(pixel, color, alpha);
}
static int coverage(int x, int y, int w, int h, int r) {
    int dx = r - min_i(x, w - x - 1), dy = r - min_i(y, h - y - 1);
    if (dx <= 0 || dy <= 0) return 255;
    int d = r * r - dx * dx - dy * dy + dx + dy;
    return clamp(128 + (int)((long long)d * 128 / r), 0, 255);
}
// Border and background are composited independently, including a transparent fill.
static void rect(int x, int y, int w, int h, int r, u32 bg, int border, u32 stroke) {
    if (w <= 0 || h <= 0 || (!border && bg == TRANSPARENT)) return;
    r = min_i(r, min_i(w, h) / 2);
    int left = max_i(x, clip.left), right = min_i(clip.right, x + w);
    int top = max_i(y, clip.top), bottom = min_i(clip.bottom, y + h);
    if (left >= right || top >= bottom) return;
    u32 ink = bg;
#if USE_COMPOSITE
    if (layer_depth) ink |= 0xff000000u;
#endif
    // Opaque flat areas stay on a row-copy path. Only the curved corners
    // and the border need coverage calculations. A transparent outline
    // needs no work at all between the two strokes.
    int flat = bg == TRANSPARENT || clip.alpha == 255;
    for (int j = top; j < bottom; ++j) {
        int dy = min_i(j - y, y + h - 1 - j);
        int inset = max_i(border, dy < r ? r : 0);
        int from = max_i(left, x + inset), to = min_i(right, x + w - inset);
        if (flat && dy >= border && from < to && from == left && to == right) {
            if (bg != TRANSPARENT) fill_pixels(pixels + j * sys.width + left, right - left, ink);
            continue;
        }
        for (int i = left; i < right; ++i) {
            if (flat && dy >= border && i == from && from < to) {
                if (bg != TRANSPARENT) fill_pixels(pixels + j * sys.width + from, to - from, ink);
                i = to - 1;
                continue;
            }
            u32 *p = pixels + j * sys.width + i;
            int a = coverage(i - x, j - y, w, h, r);
            if (!a) continue;
            if (bg != TRANSPARENT) paint_pixel(p, bg, a * clip.alpha / 255);
            if (border) {
                int dx = i - x - border, dy = j - y - border, iw = w - 2 * border, ih = h - 2 * border;
                int inside = dx >= 0 && dx < iw && dy >= 0 && dy < ih;
                int b = inside ? coverage(dx, dy, iw, ih, max_i(0, r - border)) : 0;
                paint_pixel(p, stroke, min_i(a, 255 - b) * clip.alpha / 255);
            }
        }
    }
}
#if USE_SURFACES
static int shadow_px(Style *s, ShadowLength v, int bound) {
    if (!v.unit) return v.amount;
    int basis = v.unit == 1 ? s->size : v.unit == 2 ? sys.width : sys.height;
    int scale = v.unit == 1 ? 1000 : 10000;
    return clamp((v.amount * basis + (v.amount < 0 ? -scale : scale) / 2) / scale, -bound, bound);
}
static u32 shadow_ink(Style *s, const Shadow *layer) {
    return layer->current ? ((u32)s->color_alpha << 24) | s->color : layer->ink;
}
#endif
#include "composite.h"
#include "surfaces.h"
#if USE_BACKDROP
#include "backdrop.h"
#endif
#include "edit.h"
static u32 style_rgb(Text s) {
    int rgb = parse_color(s);
    check(rgb >= 0, L"Bound color must use #rrggbb");
    return (u32)max_i(0, rgb);
}
// An outline from a fallback face can be wider than a monospace cell.
// Fit the mask into a single cell, keeping the aspect ratio and ink center.
static int mono_sample(const Glyph *g, const u8 *mask, int x, int y, int w, int h) {
    int x0 = (4 * x + 1) * g->width / (4 * w), x1 = (4 * x + 3) * g->width / (4 * w);
    int y0 = (4 * y + 1) * g->height / (4 * h), y1 = (4 * y + 3) * g->height / (4 * h);
    const u8 *a = mask + y0 * g->width, *b = mask + y1 * g->width;
    return (a[x0] + a[x1] + b[x0] + b[x1] + 2) / 4;
}
#if USE_SURFACES
// Sample a bounded kernel in the existing glyph atlas. This costs no
// scratch allocation even when the text spans the full framebuffer.
static void glyph_shadow(Style *s, const Glyph *g, const u8 *mask, int x, int y, int w, int h, int fit,
                         int baseline) {
    if (!w || !h) return;
    for (int k = 0; k < s->text_shadow->count; k++) {
        const Shadow *p = s->text_shadow->items + k;
        int dx = shadow_px(s, p->x, 512), dy = shadow_px(s, p->y, 512), r = shadow_px(s, p->blur, 16);
        int step = max_i(1, (r + 1) / 2), taps = 1 + 2 * r / step;
        u32 ink = shadow_ink(s, p);
        for (int j = -r; j < h + r; ++j) {
            int py = y + dy + j;
            if (py < clip.top || py >= clip.bottom) continue;
            for (int i = -r; i < w + r; ++i) {
                int alpha = 0;
                for (int v = j - r; v <= j + r; v += step) {
                    if (v < 0 || v >= h) continue;
                    for (int u = i - r; u <= i + r; u += step)
                        if (u >= 0 && u < w)
                            alpha += fit ? mono_sample(g, mask, u, v, w, h) : mask[v * w + u];
                }
                if (alpha)
                    dot(x + dx + i + (s->italic ? (baseline - y - j) / 5 : 0), py, ink & 0xffffff,
                        alpha * (ink >> 24) / (255 * taps * taps));
            }
        }
    }
}
#endif
// Selection and paint share the visible run, including truncation.
static int visible_line(Node *n, Text str, int w, int *size, int *dots) {
    Style *s = &n->s;
    int len = next_line(n, str, w);
    int width = string_width(n, str, len);
    int ellipsis = 0;
    if (s->ellipsis && !n->model && width > w) {
        int remaining = w - advance_width(n, 0x2026);
        width = 0;
        for (int j = 0; j < len; j += glyph_units(str + j)) {
            int adv = advance_width(n, code_point(str + j)) + s->spacing;
            if (width + adv > remaining) {
                len = j;
                break;
            }
            width += adv;
        }
        width += advance_width(n, 0x2026);
        ellipsis = 1;
    }

    *size = width;
    *dots = ellipsis;
    return len;
}
#if USE_SELECTION
static int logical_index(Text shown, int at) {
#if USE_DIRECTION
    if (shown == direction_text) return direction_index[at];
#endif
    return at;
}
static int in_selection(Node *n, int first, Text shown, int at) {
    int i = first + (logical_index(shown, at) & 32767);
    return i >= n->selected_from && i < n->selected_to;
}
static void highlight_run(Node *n, Text shown, int first, int len, int x, int y) {
    int begin = x, active = 0;
    for (int k = 0; k < len; k += glyph_units(shown + k)) {
        int selected = in_selection(n, first, shown, k);
        if (active != selected) {
            if (active) rect(begin, y, x - begin, line_height(n), 0, 0xa7c8f8, 0, 0);
            begin = x;
            active = selected;
        }
        x += advance_width(n, code_point(shown + k)) + n->s.spacing;
    }
    if (active) rect(begin, y, x - begin - n->s.spacing, line_height(n), 0, 0xa7c8f8, 0, 0);
}
#endif
#if USE_DECORATIONS
static void decorate_run(const Style *s, int x, int y, int width, int thickness, u32 color) {
    if (s->line_thickness) thickness = s->line_thickness;
    if (s->line_colored) color = s->line_ink;
    int alpha = s->line_colored ? s->line_ink_alpha : 255;
    if (s->decoration == 1 && s->line_offset_set) y += s->line_offset - 2;
    int pattern = s->line_pattern, period = 4 * thickness;
    for (int i = max_i(0, clip.left - x); i < min_i(width, clip.right - x); i++) {
        int dy = 0;
        if (pattern == 1 && i % period >= 3 * thickness) continue;
        if (pattern == 2 && i % (2 * thickness) >= thickness) continue;
        if (pattern == 4) {
            int phase = i % period;
            dy = min_i(phase, period - phase) - thickness;
        }
        for (int j = 0; j < thickness; ++j) {
            dot(x + i, y + j + dy, color, alpha);
            if (pattern == 3) dot(x + i, y + j + 2 * thickness, color, alpha);
        }
    }
}
#endif
static void paint_run(Node *n, Text str, int len, int width, int ellipsis, int x, int y, int baseline,
                      int left, int w, u32 color) {
    Style *s = &n->s;
#if USE_SELECTION
    int selected = n->selected_to > n->selected_from;
    int first = selected ? (int)(str - (pool + n->start)) : 0;
#endif
#if USE_DIRECTION
    if (n->resolved && len > 1) str = visual_text(n->resolved, str, len);
#endif
#if USE_SELECTION
    if (selected) {
        ClipRect outer = clip;
        clip.top = max_i(clip.top, n->y - scroll);
        clip.bottom = min_i(clip.bottom, n->y - scroll + n->h);
        if (s->preserve < 2 || s->overflow_x || s->ellipsis) {
            clip.left = max_i(clip.left, n->x);
            clip.right = min_i(clip.right, n->x + n->w);
        }
        highlight_run(n, str, first, len, x, y);
        clip = outer;
    }
#endif
    if (s->decoration) {
        int pos = s->decoration == 1 ? baseline + 2 : s->decoration == 2 ? baseline - s->size / 3 : y + 1;
#if USE_DECORATIONS
        decorate_run(s, x, pos, min_i(w, width), max_i(1, s->size / 16), color);
#else
        rect(x, pos, min_i(w, width), max_i(1, s->size / 16), 0, color, 0, 0);
#endif
    }
    for (int k = 0; k < len + ellipsis;) {
        u32 ink = color;
#if USE_SELECTION
        if (selected && k < len && in_selection(n, first, str, k)) ink = 0x10243d;
#endif
        u32 ch = k == len ? 0x2026 : code_point(str + k);
        k += k == len ? 1 : glyph_units(str + k);
        const Glyph *g = glyph(n->font, ch);
        int adv = advance_width(n, ch);
        const u8 *mask = n->font->alpha + g->start;
        int fit = s->mono && g->height > 0 && g->width > adv && adv > 0;
        int gw = fit ? adv : g->width,
            gh = fit ? max_i(1, (g->height * gw + g->width / 2) / g->width) : g->height;
        int ink_x = fit ? x : x + g->x + (adv - g->advance) / 2;
        int ink_y = baseline + g->y + (g->height - gh) / 2;
#if USE_SURFACES
        if (s->text_shadow) glyph_shadow(s, g, mask, ink_x, ink_y, gw, gh, fit, baseline);
#endif
        for (int row = 0; row < gh; ++row) {
            int py = ink_y + row;
            if (py < n->y - scroll || py >= n->y - scroll + n->h) continue;
            for (int col = 0; col < gw; ++col) {
                int px = ink_x + col + (s->italic ? (baseline - py) / 5 : 0);
                if ((px < n->x || px >= n->x + n->w) && (s->preserve < 2 || s->overflow_x || s->ellipsis ||
                                                         n->kind == INPUT || n->kind == BUTTON))
                    continue;
                if (n->model && (px < left || px >= left + w)) continue;
                int a = fit ? mono_sample(g, mask, col, row, gw, gh) : mask[row * g->width + col];
                dot(px, py, ink, n->key ? a * s->color_alpha / 255 : a);
            }
        }
        x += adv + s->spacing;
    }
}
#if USE_PARAGRAPHS
static void draw_focus(Node *n, int y);
static void paint_pieces(Node *n, u32 bg, int focused, u32 color) {
    Node piece = *n;
    for (int id = n->first_piece; id; id = pieces[id].next) {
        TextPiece *r = pieces + id;
        piece.x = n->x + r->x;
        piece.y = n->y + r->y;
        piece.w = r->w;
        piece.h = r->h;
        int y = piece.y - scroll;
        draw_surface(&piece, y, bg);
        if (n->font) {
            int baseline = y + (piece.h + piece.s.size * 73 / 100) / 2;
            paint_run(&piece, pool + r->start, r->length, piece.w, 0, piece.x, y, baseline, piece.x, piece.w,
                      color);
        }
        if (focused) draw_focus(&piece, y);
    }
}
#endif
// Center only after accounting for every hard line break. For wrapped
// text the first line remains at the top of the content box.
static int text_vertical_offset(Node *n, Text str, int w, int line) {
    int lines, inner = n->h - pad_y(&n->s);
    if (inner <= line || natural_text_width(n, str, &lines) > w) return 0;
    return offset(n->key ? n->s.vertical : CENTER, max_i(0, inner - lines * line));
}
static void draw_text(Node *n, int focused) {
    Style *s = &n->s;
    Text str = pool + n->start;
    int left = n->x + s->px, w = n->w - pad_x(s);
    int line = line_height(n), y = n->y + s->py - scroll;
#if USE_SCROLLING
    if (n->kind != INPUT) {
        left -= n->inner_x;
        y -= n->inner_scroll;
    }
#endif
    if (n->model && w <= 0) return;
    u32 color = s->color;
    if (n->model && !*n->model) color = blend(color, s->bg == TRANSPARENT ? 0x808080 : s->bg, 92);
    int multiline = n->field.type == FIELD_TEXTAREA;
    int caret = n->model && n->state ? display_index(n, n->state->caret) : 0;
    int trailing = 0;
    if (n->model && n->state) {
        edit_visible(n, w);
        if (multiline && *n->model) str += edit_line(n, n->state->first_line, -1).first;
    }
    if (!multiline) y += text_vertical_offset(n, str, w, line);
    do {
        int width, ellipsis;
        int len = visible_line(n, str, w, &width, &ellipsis);
        int x = left + offset(s->text_align, w - width);
        int baseline = y + (line + (s->size * 73 / 100)) / 2;
        int position = caret - (int)(str - (pool + n->start));
        int advance = position > 0 ? string_width(n, str, min_i(len, position)) : 0;
        if (n->model && n->state && !multiline && *n->model) x -= n->state->pan_x;
        int caret_x = x + advance;
        if (n->model && !*n->model && focused && x == left) x += 3;
        if (focused && n->state && n->model && *n->model && n->state->anchor != n->state->caret) {
            int first = (int)(str - (pool + n->start));
            int a = clamp(display_index(n, selection_start(n->state)) - first, 0, len),
                b = clamp(display_index(n, selection_end(n->state)) - first, 0, len);
            int begin = max_i(left, x + string_width(n, str, a));
            int end =
                min_i(left + w, x + string_width(n, str, b) +
                                    (str[len] == '\n' && selection_end(n->state) > first + len ? 4 : 0));
            int top = max_i(y, n->y - scroll + border_at(s, 0)),
                bottom = min_i(y + line, n->y + n->h - scroll - border_at(s, 2));
            if (end > begin && bottom > top) rect(begin, top, end - begin, bottom - top, 0, 0xa7c8f8, 0, 0);
        }
        paint_run(n, str, len, width, ellipsis, x, y, baseline, left, w, color);
        if (focused && n->model && w >= 2 && position >= 0 && position <= len && !n->field.readonly &&
            (position < len || !str[len] || str[len] == '\n' || !*n->model)) {
            int top = max_i(y, n->y - scroll + border_at(s, 0));
            int bottom = min_i(y + line, n->y + n->h - scroll - border_at(s, 2));
            rect(*n->model ? clamp(caret_x, left, left + w - 2) : left, top, 2, bottom - top, 0, s->color, 0,
                 0);
        }
        if (ellipsis) break;
        str += len;
        trailing = multiline && *str == '\n' && !str[1];
        if (*str == '\n') ++str;
        while (!multiline && !s->preserve && *str == ' ')
            ++str;
        y += line;
    } while ((*str || trailing) && y < sys.height && y < n->y - scroll + n->h);
}
static void draw_picture(Node *n) {
    const Image *im = n->image;
#if REMOTE_PICTURES
    if (!im->rgba) return; // Parked off-screen. Keep its intrinsic size for layout.
#endif
    int px = n->s.px + border_at(&n->s, 3), py = n->s.py + border_at(&n->s, 0);
    int x = n->x + px, y = n->y - scroll + py;
    int w = n->w - pad_x(&n->s) - border_x(&n->s), h = n->h - pad_y(&n->s) - border_y(&n->s);
    Fit fit = fit_image(&n->s, 0, w, h, im->width, im->height);
    int left = max_i(max_i(0, fit.x), clip.left - x), right = min_i(min_i(w, fit.x + fit.w), clip.right - x);
    int top = max_i(max_i(0, fit.y), clip.top - y), bottom = min_i(min_i(h, fit.y + fit.h), clip.bottom - y);
    if (left >= right || top >= bottom) return;
    int inset = min_i(px, py);
    int curved = rounded(&n->s, w, h, inset);
    // Advance the nearest-neighbour coordinate by quotient and remainder.
    // Avoid two integer divisions per pixel, including for Canvas and SVG.
    long long first = (long long)(left - fit.x) * im->width;
    int start = (int)(first / fit.w), fraction = (int)(first % fit.w);
    int step = im->width / fit.w, remainder = im->width % fit.w;
    u32 opaque = 0;
#if USE_COMPOSITE
    if (layer_depth) opaque = 0xff000000u;
#endif
    for (int j = top; j < bottom; j++) {
        int row = (int)((long long)(j - fit.y) * im->height / fit.h);
        const u8 *src = im->rgba + 4 * im->width * row;
        u32 *out = pixels + (y + j) * sys.width + (x + left);
#if USE_VECTOR || PICTURE_COUNT
        if (!curved && !opaque && clip.alpha == 255 && fit.w == im->width) {
            rgba_row(out, src + 4 * start, right - left);
            continue;
        }
#endif
        int u = start, rem = fraction;
        for (int i = left; i < right; i++) {
            const u8 *p = src + 4 * u;
            int a = p[3];
            if (a) {
                u32 rgb = (p[0] << 16) | (p[1] << 8) | p[2];
                if (curved) a = a * coverage(i, j, w, h, corner(&n->s, i, j, w, h, inset)) / 255;
                if (a == 255 && clip.alpha == 255)
                    *out = rgb | opaque;
                else
                    paint_pixel(out, rgb, a * clip.alpha / 255);
            }
            out++;
            u += step;
            rem += remainder;
            if (rem >= fit.w) {
                rem -= fit.w;
                u++;
            }
        }
    }
}
#include "player.h"
#if USE_RICH_CHOICES
#include "choice.h"
#endif
#include "popups.h"
#if USE_LISTBOX
#include "listbox.h"
#endif
#include "widgets.h"
#if USE_COLLAPSE && USE_TABLES
#include "collapsed.h"
#endif
static void draw_formula(Node *n, int y) {
    int width = n->math_span, x = n->x + n->s.px + offset(n->s.text_align, n->w - pad_x(&n->s) - width);
    y += n->s.py;
    int stroke = max_i(1, n->s.size / 14);
    u32 ink = n->s.color;
    if (n->math == MATH_FRACTION) {
        rect(x + 1, y + n->math_mark, width - 2, stroke, 0, ink, 0, 0);
    } else if (n->math == MATH_SQRT || n->math == MATH_ROOT) {
        int pad = n->math_inset, h = n->h - pad_y(&n->s) - 3;
        int mark = n->math_mark - pad;
        rect(x + pad + mark - 2, y + 1, width - n->math_mark + 2, stroke, 0, ink, 0, 0);
        for (int k = 0; k < h; k++) {
            int left = x + pad + mark - 2 - k * (mark / 2) / h;
            rect(left, y + 1 + k, stroke + 1, 1, 0, ink, 0, 0);
            if (k > h / 2)
                rect(x + pad + (k - h / 2) * (mark - 2) / h, y + 1 + k, stroke + 1, 1, 0, ink, 0, 0);
        }
    }
}
static void draw_focus(Node *n, int y) {
    Style *s = &n->s;
    int width = s->outline_width;
    if (!width) return;
    int pad = width + 2, radius = s->radius ? s->radius + pad : 0;
    // Two neutral strokes keep keyboard focus visible on light and dark surfaces.
    u32 ink = s->outline_color;
#if USE_OUTLINES
    if (s->outline_style < 0) return;
    if (s->outline_style > 0) {
        pad = width + s->outline_offset;
        radius = s->radius ? max_i(0, s->radius + pad) : 0;
        if (ink == TRANSPARENT) ink = s->color;
        if (s->outline_style > 1) {
            int w = n->w + 2 * pad, h = n->h + 2 * pad;
            int dash = width * (s->outline_style == 2 ? 3 : 1);
            for (int j = max_i(0, clip.top - y + pad); j < min_i(h, clip.bottom - y + pad); ++j) {
                for (int i = max_i(0, clip.left - n->x + pad); i < min_i(w, clip.right - n->x + pad); ++i) {
                    int dx = min_i(i, w - 1 - i), dy = min_i(j, h - 1 - j);
                    int d = min_i(dx, dy);
                    if (d >= width) continue;
                    if (s->outline_style == 4) {
                        if (width >= 3 && d >= width / 3 && d < width - width / 3) continue;
                    } else if (((dx < dy ? j : i) / dash) % 2)
                        continue;
                    dot(n->x - pad + i, y - pad + j, ink,
                        coverage(i, j, w, h, min_i(radius, min_i(w, h) / 2)));
                }
            }
            return;
        }
    }
#endif
    if (ink == TRANSPARENT) {
        ink = 0x333333;
        if (width > 1) {
            rect(n->x - pad, y - pad, n->w + 2 * pad, n->h + 2 * pad, radius, TRANSPARENT, width, 0xffffff);
            --width;
        }
    }
    rect(n->x - pad, y - pad, n->w + 2 * pad, n->h + 2 * pad, radius, TRANSPARENT, width, ink);
}
static void paint_error(void) {
#if VUEFI_DEV
    reset_clip();
    fill_pixels(pixels, sys.width * sys.height, 0xffffff);
    Node message = {.font = fonts, .x = 24, .w = sys.width - 48, .y = 24, .h = 80};
    message.s.color = 0x991b1b;
    message.s.size = fonts->size;
    used = scroll = 0;
    append_str(L"VueFI  /  ");
    append_str(fault);
    draw_text(&message, 0);
#endif
}
static void paint(void) {
#ifndef PREVIEW
    begin_paint();
#endif
    if (fault) {
        paint_error();
        return;
    }
    reset_clip();
    fill_pixels(pixels, sys.width * sys.height, 0xffffff);
#if USE_MEDIA
    if (fullscreen) {
        Node full = media_full();
        draw_media(&full);
        return;
    }
#endif
    for (int pass = 0; pass <= (root_modal >= 0); pass++) {
        if (pass)
            for (int i = 0; i < sys.width * sys.height; i++)
                pixels[i] = blend(pixels[i], 0, 96);
        for (int k = 0; k < paint_count; ++k) {
            int i = paint_order[k];
            Node *n = &nodes[i];
            if (n->hidden || ((root_modal >= 0 && i >= root_modal && i < nodes[root_modal].end) != pass))
                continue;
            Style *s = &n->s;
#if USE_COMPOSITE
            close_layers(i);
            begin_layer(i);
            if (fault) {
                // Discard the partial frame, including any open layers.
                layer_depth = layer_used = 0;
                paint_error();
                return;
            }
#endif
            int y = n->y - scroll;
            if (s->invisible || !n->alpha || (!s->shadow && (y + n->h <= 0 || y >= sys.height))) continue;
            clip = (ClipRect){n->clip_left, n->clip_top, n->clip_right, n->clip_bottom, n->alpha};
#if USE_COMPOSITE
            // The group opacity is applied when its complete layer closes.
            if (layer_depth) clip.alpha = 255;
            limit_clip();
#endif
#if USE_BACKDROP
            if (s->backdrop) draw_backdrop(n, i, y);
#endif
            u32 bg = hover == i && s->hover_bg != TRANSPARENT ? s->hover_bg : s->bg;
#if USE_PARAGRAPHS
            if (n->first_piece) {
                paint_pieces(n, bg, i == focus && n->interactive, n->s.color);
                continue;
            }
#endif
            draw_surface(n, y, bg);
#if USE_COLLAPSE && USE_TABLES
            if (n->role == ROLE_CELL && s->collapse && n->w > 0 && n->h > 0) draw_cell_edges(n, y);
#endif
            if (n->kind == INPUT)
                draw_control(n, y, i == focus);
            else if (n->kind == GAUGE)
                gauge(n, y);
            else if (n->font) {
#if USE_SCROLLING
                ClipRect outer = clip;
                if (s->overflow_x) {
                    clip.left = max_i(clip.left, n->x);
                    clip.right = min_i(clip.right, n->x + n->w);
                }
                if (s->overflow) {
                    clip.top = max_i(clip.top, y);
                    clip.bottom = min_i(clip.bottom, y + n->h);
                }
#endif
                draw_text(n, i == focus);
#if USE_SCROLLING
                clip = outer;
#endif
            }
            if (n->math) draw_formula(n, y);
            if (n->role == ROLE_ITEM && *n->list.marker) {
                Node run = {.font = fonts};
                int width = string_width(&run, n->list.marker, 24);
                if (s->marker == 2 || s->marker == 3)
                    rect(n->x - 13, y + s->py + line_height(n) / 2 - 3, 6, 6, s->marker == 2 ? 3 : 0,
                         s->marker == 2 ? TRANSPARENT : s->color, 1, s->color);
                else
                    overlay_text(n->list.marker, n->x - width - 7, y + n->s.py, width + 2, line_height(n),
                                 s->color);
            }
            if (n->role == ROLE_SUMMARY) draw_summary(n, y);
#if USE_MEDIA
            if (n->player)
                draw_media(n);
            else
#endif
                if (n->image)
                draw_picture(n);
#if USE_OUTLINES
            if (s->outline_style > 0 || (i == focus && n->interactive)) draw_focus(n, y);
#else
            if (i == focus && n->interactive) draw_focus(n, y);
#endif
        }
#if USE_COMPOSITE
        close_layers(-1);
#endif
    }
    reset_clip();
#if USE_SCROLLING
    for (int j = 0; j < paint_count; j++) {
        Node *n = nodes + paint_order[j];
        if (root_modal >= 0 && (paint_order[j] < root_modal || paint_order[j] >= nodes[root_modal].end))
            continue;
        clip = (ClipRect){n->clip_left, n->clip_top, n->clip_right, n->clip_bottom, n->alpha};
        ScrollBar vertical = scroll_bar(n, 1), horizontal = scroll_bar(n, 0);
        if (vertical.length)
            rect(n->x + n->w - 5, n->y - scroll + vertical.start, 4, vertical.length, 2, 0x808080, 0, 0);
        if (horizontal.length)
            rect(n->x + horizontal.start, n->y - scroll + n->h - 5, horizontal.length, 4, 2, 0x808080, 0, 0);
    }
    reset_clip();
#endif
#if USE_FIELDS
    if (!popup.type && report_key && focus >= 0 && nodes[focus].key == report_key &&
        nodes[focus].state->invalid) {
        Node *n = nodes + focus;
        int errors = field_errors(n);
        Text message = validation_message(errors, n->field.type, n->state);
        Text hint = (errors & PATTERN_MISMATCH) && !(errors & CUSTOM_ERROR) ? n->title : 0;
        Node run = {.font = fonts};
        run.s.size = fonts->size;
        int w = string_width(&run, message, 256);
        if (hint && *hint) w = max_i(w, string_width(&run, hint, 256));
        w = min_i(min_i(sys.width, 480), w + 18);
        int lead = report_height(&run, message, w - 16), tail = report_height(&run, hint, w - 16);
        int h = min_i(sys.height, lead + tail + 6);
        int x = clamp(n->x, 0, sys.width - w), y = n->y + n->h - scroll + 4;
        if (y + h > sys.height) y = max_i(0, n->y - scroll - h - 4);
        rect(x, y, w, h, 3, 0xffffff, 1, 0x9a2c2a);
        overlay_text(message, x + 8, y + 3, w - 16, lead, 0x701916);
        if (tail) overlay_text(hint, x + 8, y + 3 + lead, w - 16, tail, 0x333333);
    } else
#endif
        if (!popup.type && hover >= 0 && hover < count && nodes[hover].title) {
        Node run = {.font = fonts};
        Text title = nodes[hover].title;
        int w = min_i(sys.width, string_width(&run, title, 256) + 18);
        int x = clamp(nodes[hover].x, 0, sys.width - w), y = nodes[hover].y + nodes[hover].h - scroll + 4;
        if (y + 28 > sys.height) y = max_i(0, nodes[hover].y - scroll - 32);
        rect(x, y, w, 28, 2, 0xffffef, 1, 0x555555);
        overlay_text(title, x + 8, y + 2, w - 16, 24, 0x202020);
    }
    if (popup.type)
        for (int i = 0; i < count; i++)
            if (nodes[i].key == popup.key && !nodes[i].hidden) draw_popup(&nodes[i]);
    if (content_height > sys.height) {
        int bar = max_i(12, sys.height * sys.height / content_height);
        int top = (int)((long long)scroll * (sys.height - bar) / (content_height - sys.height));
        rect(sys.width - 5, top, 4, bar, 0, 0x808080, 0, 0);
    }
}
