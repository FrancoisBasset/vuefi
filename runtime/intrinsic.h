#pragma once
// Bottom-up content contributions use the actual glyph advances. Emergency
// breaks to keep text in a narrower box are not natural wrapping points.
static int minimum_word(Node *n) {
    int widest = 0, current = 0;
    for (Text str = pool + n->start; *str; str += glyph_units(str)) {
        if (*str == ' ' || *str == '\n') {
            widest = max_i(widest, current);
            current = 0;
        } else
            current += (current ? n->s.spacing : 0) + advance_width(n, code_point(str));
    }
    return max_i(widest, current) + pad_x(&n->s);
}
static int minimum_content(Node *n, int row) {
    Style *s = &n->s;
    if (n->font && n->kind != INPUT && s->preserve < 2) return minimum_word(n);
    if (n->kind != BOX || n->math || !n->flow_count || s->preserve >= 2) return n->max_content;
    int sum = row && !s->wrap && s->layout != LAY_INLINE && s->layout != LAY_INLINE_BLOCK;
    int first = 1, width = 0;
    CHILDREN((int)(n - nodes), c) {
        Node *a = nodes + c;
        int contribution = measured_size(a, 1, a->min_content);
        if (sum && flex_layout(s->layout) && !a->s.shrink && a->s.basis > 0)
            contribution = max_i(contribution, bound_size(a, 1, declared_size(a, 1, a->s.basis, 0, 0), 0, 1));
        contribution += margin_x(&a->s);
        width =
            sum ? min_i(16777216, width + contribution + (first ? 0 : s->gap)) : max_i(width, contribution);
        first = 0;
    }
    return clamp(width + pad_x(s), 0, n->max_content);
}

// A definite preferred size caps the content-based minimum. Explicit
// minima, including zero, and scrolling are handled by the normal bounds.
static int flex_minimum(Node *n, int row, int available) {
    Style *s = &n->s;
    int overflow = row ? s->overflow_x : s->overflow;
    if ((row ? s->min_width : s->min_height) || overflow == 1 || overflow == 2) return 0;
    int floor = row ? n->min_content : n->block_content;
    int preferred = row ? s->width : s->height;
    if (preferred)
        floor = min_i(floor, declared_size(n, row, preferred, available, floor));
    else if (ratio_box(n) && (row ? s->height : s->width)) {
        int transferred = other_side(n, row, row ? n->h : n->w);
        floor = n->image ? min_i(floor, transferred) : max_i(floor, transferred);
    }
    return floor;
}
