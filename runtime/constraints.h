#pragma once
// Negative percentages are resolved only when the parent has a size.
// Keep a generous bound on intermediate layout to contain pathological CSS.
// Flex, grid, inline and positioned boxes all exchange outer dimensions.
// Only convert explicitly declared CSS lengths. A natural size already
// includes the padding and any non-overlay border.
static int edge_space(Node *n, int horizontal) {
#if USE_BOX_MODEL
    Style *s = &n->s;
    if (s->box_mode) {
        if (horizontal) return pad_x(s) + (n->image ? border_x(s) : 0);
        return pad_y(s) + (n->image ? border_y(s) : 0);
    }
#endif
    return 0;
}
static int content_keyword(int v) {
#if USE_FIT_LENGTH
    if (fit_length(v)) return 1;
#endif
    return v <= DIM_MIN_CONTENT && v >= BASIS_CONTENT;
}
static int declared_size(Node *n, int horizontal, int value, int available, int natural) {
    if (!value) return natural;
#if USE_INTRINSIC
    // The intrinsic measurements already include padding and border.
    // During the bottom-up pass a parent has no definite width yet.
    if (content_keyword(value)) {
        if (!horizontal) return n->block_content;
        if (value == DIM_MIN_CONTENT) return n->min_content;
#if USE_FIT_LENGTH
        if (fit_length(value)) {
            int relative = value <= CSS_FIT_RELATIVE;
            if (relative && available < 0) return n->max_content;
            int formula = value + (CSS_FORMULA - (relative ? CSS_FIT_RELATIVE : CSS_FIT));
            int limit = max_i(0, css_pixels(formula, available));
#if USE_BOX_MODEL
            if (n->s.box_mode == 2) limit += edge_space(n, 1);
#endif
            return clamp(limit, n->min_content, n->max_content);
        }
#endif
        if (value == DIM_FIT_CONTENT && available >= 0)
            return clamp(available - margin_x(&n->s), n->min_content, n->max_content);
        return n->max_content;
    }
#endif
    int result = dimension(value, available, natural);
#if USE_BOX_MODEL
    if (n->s.box_mode == 2) result += edge_space(n, horizontal);
#endif
    return result;
}
static int bound_size(Node *n, int horizontal, int value, int available, int intrinsic) {
    Style *s = &n->s;
    int low = horizontal ? s->min_width : s->min_height;
    int high = horizontal ? s->max_width : s->max_height;
    // Percentages are deferred until the containing block is sized.
    if (intrinsic) {
        if (low < 0 && low != DIM_ZERO && !content_keyword(low)) low = 0;
        if (high < 0 && high != DIM_ZERO && !content_keyword(high)) high = 0;
        available = -1;
    }
    int floor = max_i(edge_space(n, horizontal), declared_size(n, horizontal, low, available, 0));
    return clamp(value, floor, declared_size(n, horizontal, high, available, 16777216));
}
static int measured_size(Node *n, int horizontal, int natural) {
    int value = horizontal ? n->s.width : n->s.height;
    if (value > 0 || value == DIM_ZERO || content_keyword(value))
        natural = declared_size(n, horizontal, value, -1, natural);
    return bound_size(n, horizontal, natural, 0, 1);
}
static int width_of(Node *n, int available, int natural) {
    return bound_size(n, 1, declared_size(n, 1, n->s.width, available, natural), available, 0);
}
static int height_of(Node *n, int available, int natural) {
    n->limit_h = available;
    return bound_size(n, 0, declared_size(n, 0, n->s.height, available, natural), available, 0);
}
static int ratio_box(Node *n) {
#if USE_RATIO
    if (n->s.ratio_x) return 1;
#endif
    return n->image != 0;
}
// Natural images preserve the ratio of their pixel area. A CSS ratio
// follows the box named by box-sizing, even for an empty container.
static int other_side(Node *n, int horizontal, int size) {
    int w, h, x = 0, y = 0;
#if USE_RATIO
    if (n->s.ratio_x) {
        w = n->s.ratio_x;
        h = n->s.ratio_y;
#if USE_BOX_MODEL
        if (n->s.box_mode == 2) {
            x = edge_space(n, 1);
            y = edge_space(n, 0);
        }
#endif
    } else
#endif
    {
        w = n->image->width;
        h = n->image->height;
        x = pad_x(&n->s) + border_x(&n->s);
        y = pad_y(&n->s) + border_y(&n->s);
    }
    int source = horizontal ? h : w, target = horizontal ? w : h;
    int inner = max_i(0, size - (horizontal ? y : x));
    long long result = (long long)inner * target / max_i(1, source) + (horizontal ? x : y);
    return result > 16777216 ? 16777216 : (int)result;
}
static int preferred_width(Node *n, int height, int natural) {
    if (n->s.height && !n->s.width && ratio_box(n)) return other_side(n, 1, height_of(n, height, 0));
    return natural;
}
static int preferred_height(Node *n, int natural) {
    return ratio_box(n) ? other_side(n, 0, n->w) : natural;
}
static void natural_height(int i, int h, int fixed) {
    Node *n = nodes + i;
    h = clamp(h + pad_y(&n->s), 0, 16777216);
    n->extent = h;
#if USE_INTRINSIC
    n->block_content = h;
    if (!fixed && (content_keyword(n->s.height) || content_keyword(n->s.min_height) ||
                   content_keyword(n->s.max_height))) {
        n->h = height_of(n, n->limit_h, h);
        return;
    }
#endif
    if (!fixed && !n->s.height && !ratio_box(n)) {
        int natural = i || n->kind != BOX ? h : max_i(n->h, h);
        n->h = bound_size(n, 0, natural, n->limit_h, 0);
    }
}
#if USE_INTRINSIC
#include "intrinsic.h"
#endif
static int align_of(Node *p, Node *n) {
    return n->s.self != AUTO_ALIGN ? n->s.self : p->s.align;
}
static int aligned(int align, int space, int left, int right) {
    space -= margin(left) + margin(right);
#if USE_ALIGNMENT
    if (space < 0 && left != MARGIN_AUTO && right != MARGIN_AUTO) {
        if (align & ALIGN_REVERSE_SAFE) return left + space;
        if (align & ALIGN_UNSAFE) {
            int edge = align & 15;
            return left + (edge == END ? space : edge == CENTER ? space / 2 : 0);
        }
    }
    align &= 15;
#endif
    space = max_i(0, space);
    if (left == MARGIN_AUTO) return right == MARGIN_AUTO ? space / 2 : space;
    return left + (right == MARGIN_AUTO ? 0 : offset(align, space));
}
static int distribute(int align, int free, int i, int count) {
#if USE_ALIGNMENT
    if (free < 0 && (align & ALIGN_UNSAFE) && count > 0) {
        int edge = align & 15;
        return edge == END ? free : edge == CENTER ? free / 2 : 0;
    }
    align &= 15;
#endif
    if (free <= 0 || count <= 0) return 0;
    long long amount = free;
    if (align == BETWEEN && count > 1) return (int)(amount * i / (count - 1));
    if (align == AROUND) return (int)(amount * (i * 2 + 1) / (count * 2));
    if (align == EVENLY) return (int)(amount * (i + 1) / (count + 1));
    return offset(align, free);
}
typedef struct {
    int x, y, w, h;
} Fit;
// Shared by bitmaps, video, SVG hit regions and background images.
static Fit fit_image(Style *s, int wall, int w, int h, int iw, int ih) {
    int fit = wall ? s->bg_fit : s->fit;
    int dw = w, dh = h;
    if (iw <= 0 || ih <= 0 || w <= 0 || h <= 0) return (Fit){0};
    if (fit == 3 || (fit == 4 && iw <= w && ih <= h)) {
        dw = iw;
        dh = ih;
    } else if (fit) {
        if (((long long)w * ih <= (long long)h * iw) != (fit == 2))
            dh = max_i(1, (int)((long long)min_i(65536, w) * ih / iw));
        else
            dw = max_i(1, (int)((long long)min_i(65536, h) * iw / ih));
    }
#if USE_FIT_POSITION
    int dx = wall ? s->wall_x : s->object_x, dy = wall ? s->wall_y : s->object_y;
    return (Fit){(int)((long long)(w - dw) * dx / 1000), (int)((long long)(h - dh) * dy / 1000), dw, dh};
#else
    return (Fit){(w - dw) / 2, (h - dh) / 2, dw, dh};
#endif
}
