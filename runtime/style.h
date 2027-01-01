#pragma once
#include "attributes.h"
#if USE_EDGES
static int border_pattern(const Style *s, int side) {
    return s->edge[side].pattern < 0 ? s->pattern : s->edge[side].pattern;
}
#endif
static int border_at(const Style *s, int side) {
#if USE_EDGES
    if (s->detailed) {
        if (border_pattern(s, side) == 1 || border_pattern(s, side) == 5) return 0;
        if (s->edge[side].border >= 0) return s->edge[side].border;
    }
#endif
    return s->border;
}
static int border_x(const Style *s) {
    return border_at(s, 3) + border_at(s, 1);
}
static int border_y(const Style *s) {
    return border_at(s, 0) + border_at(s, 2);
}
static int pad_x(const Style *s) {
    return s->px + s->pr;
}
static int pad_y(const Style *s) {
    return s->py + s->pb;
}
static int has_class(Text s, Text name) {
    if (!s) return 0;
    for (int i = 0; s[i];) {
        while (s[i] && s[i] <= 32)
            ++i;
        int n = 0;
        while (name[n] && s[i + n] == name[n])
            ++n;
        if (!name[n] && s[i + n] <= 32) return 1;
        while (s[i] > 32)
            ++i;
    }
    return 0;
}
static void style_case(int mode, u16 *text) {
    int start = 1;
    for (int i = 0; text[i]; i++) {
        int c = text[i];
        if ((mode == 1 || (mode == 3 && start)) &&
            ((c >= 'a' && c <= 'z') || (c >= 224 && c <= 254 && c != 247)))
            text[i] -= 32;
        else if (mode == 2 && ((c >= 'A' && c <= 'Z') || (c >= 192 && c <= 222 && c != 215)))
            text[i] += 32;
        start = c <= 32;
    }
}
static int style_percent(int n) {
    return n <= 0 ? DIM_ZERO : -min_i(500, n);
}
static int style_length(int n) {
    return n <= 0 ? DIM_ZERO : min_i(8192, n);
}
// Keep the signed parent percentage in hundredths and the rounded
// difference in pixels. The encoded value fits in a signed 32-bit field.
static int style_sum(int percent, long long lengths) {
    long long relative = (lengths + (lengths < 0 ? -50000 : 50000)) / 100000;
    int px = clamp((int)relative, -8192, 8192);
    return percent ? -100000 - (percent + 50000) * 16385 - px - 8192 : style_length(px);
}
#if USE_CURRENT_COLOR
#define CURRENT_COLOR 0x1000001u
static void resolve_current_color(Node *n) {
    Style *s = &n->s;
    if (s->color == CURRENT_COLOR) {
        s->color = n->parent >= 0 ? nodes[n->parent].s.color : 0;
        s->color_alpha = n->parent >= 0 ? nodes[n->parent].s.color_alpha : 255;
    }
    if (s->bg == CURRENT_COLOR) {
        s->bg = s->color;
        s->bg_alpha = s->color_alpha;
    }
    if (s->stroke == CURRENT_COLOR) {
        s->stroke = s->color;
        s->stroke_alpha = s->color_alpha;
    }
    if (s->outline_color == CURRENT_COLOR) s->outline_color = s->color;
#if USE_EDGES
    if (s->detailed)
        for (int i = 0; i < 4; i++)
            if (s->edge[i].stroke == CURRENT_COLOR) {
                s->edge[i].stroke = s->color;
                s->edge[i].stroke_alpha = s->color_alpha;
            }
#endif
}
#endif
static void finish_style(Node *n) {
    Style *s = &n->s;
#if USE_CURRENT_COLOR
    resolve_current_color(n);
#endif
    if (s->layout == LAY_NONE) n->hidden = 1;
    if (flex_layout(s->layout) && !s->oriented) s->row = 1;
    if (s->content_align < 0) s->content_align = flex_layout(s->layout) ? STRETCH : START;
    s->gap = s->row ? s->col_gap : s->row_gap;
    n->alpha = s->opacity * (n->parent >= 0 ? nodes[n->parent].alpha : 255) / 255;
}
static int margin(int x) {
    return x == MARGIN_AUTO ? 0 : x;
}
static int margin_x(Style *s) {
    return margin(s->ml) + margin(s->mr);
}
static int margin_y(Style *s) {
    return margin(s->mt) + margin(s->mb);
}
