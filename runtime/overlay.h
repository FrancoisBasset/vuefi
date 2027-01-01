#pragma once
// Absolute boxes have two independent frames of reference. Insets and
// percentages use a containing block. A pair of auto insets can instead
// align the used size inside the immediate parent's formatting context.
typedef struct {
    int origin, size, area;
} PositionAxis;
static PositionAxis position_block(Node *p, Node *n, int horizontal) {
    if (!p) return (PositionAxis){horizontal ? 0 : scroll, horizontal ? sys.width : sys.height, 0};
    Style *s = &p->s;
    int origin = horizontal ? p->x - p->inner_x : p->y - p->inner_scroll;
    int size = main_size(p, horizontal);
    int before = 0, after = 0;
#if USE_BOX_MODEL
    // Classic VueFI borders are overlays. Explicit sizing puts the
    // padding edge inside the border, including asymmetric sides.
    if (s->box_mode) {
        before = border_at(s, horizontal ? 3 : 0);
        after = border_at(s, horizontal ? 1 : 2);
    }
#endif
#if USE_GRID
    if (grid_layout(s->layout)) {
        GridLines lines = grid_slot(n)->edges[!horizontal];
        if (lines.start != INSET_AUTO || lines.end != INSET_AUTO) {
            int reverse = horizontal && s->rtl;
            int edge = horizontal ? reverse ? s->pr : s->px : s->py;
            int start = lines.start != INSET_AUTO ? edge + lines.start : reverse ? after : before;
            int end = lines.end != INSET_AUTO ? edge + lines.end : size - (reverse ? before : after);
            return (PositionAxis){origin + (reverse ? size - end : start), max_i(0, end - start), 1};
        }
    }
#endif
    return (PositionAxis){origin + before, max_i(0, size - before - after), 0};
}
static int static_origin(Node *p, int horizontal, int fixed) {
    int origin = horizontal ? p->x + p->s.px : p->y + p->s.py;
    if (!fixed) return origin - (horizontal ? p->inner_x : p->inner_scroll);
    // Compute a fixed child's hypothetical position before scrolling.
    // The global page offset is subtracted later when drawing each node.
    for (Node *a = p; a && a->s.position != POS_FIXED;) {
        a = a->parent >= 0 ? nodes + a->parent : 0;
        if (a) origin += horizontal ? a->inner_x : a->inner_scroll;
    }
    if (!horizontal && !p->fixed) origin += scroll;
    return origin;
}
static int static_position(Node *n, Node *p, PositionAxis block, int horizontal) {
    Style *s = &n->s;
    int size = main_size(n, horizontal);
    int start = margin(horizontal ? s->ml : s->mt), end = margin(horizontal ? s->mr : s->mb);
    if (!p) return block.origin + start;
    if (!flex_layout(p->s.layout) && !grid_layout(p->s.layout) && p->s.layout != LAY_BLOCK)
        return block.origin + start;
    Style *parent = &p->s;
    int origin = static_origin(p, horizontal, s->position == POS_FIXED);
    int space = max_i(0, main_size(p, horizontal) - (horizontal ? pad_x(parent) : pad_y(parent)));
    int rtl = horizontal && parent->rtl;
    if (parent->layout == LAY_BLOCK) {
        if (horizontal) return origin + (rtl ? space - size - end : start);
        // Approximate the next block boundary without reserving the
        // overlay's own size. Previous overlays cannot move that boundary.
        int last = 0;
        CHILDREN((int)(p - nodes), j) {
            if (nodes + j >= n) break;
            Node *a = nodes + j;
            last = a->fy + a->h + margin(a->s.mb) + parent->row_gap;
        }
        return origin + last + start;
    }
    int align;
    if (flex_layout(parent->layout)) {
        // The hypothetical sole flex child never flexes, wraps or receives
        // free space via auto margins. Other siblings have no influence.
        if (horizontal == parent->row) {
            int reverse = parent->reverse ^ rtl;
            int justify = axis_alignment(parent->justify, parent->reverse, reverse, horizontal);
            int at = (reverse ? end : start) + distribute(justify, space - size - start - end, 0, 1);
            return origin + (reverse ? space - at - size : at);
        }
        align = align_of(p, n);
        if (align == AUTO_ALIGN || align == STRETCH) align = START;
        align = item_alignment(align, flip_cross(parent), rtl, horizontal && s->rtl, 0);
    } else {
        if (block.area && (p == nodes || p->s.position != POS_STATIC || n->parent == root_modal)) {
            origin = block.origin;
            space = block.size;
        }
        align = horizontal ? (s->justify_self == AUTO_ALIGN ? parent->justify_items : s->justify_self)
                           : align_of(p, n);
        if (align == AUTO_ALIGN || align == STRETCH) align = START;
        align = item_alignment(align, rtl, rtl, horizontal && s->rtl, 0);
    }
    return origin + aligned(align, space - size, start, end);
}
static int position_axis(Node *n, Node *p, PositionAxis block, int horizontal) {
    Style *s = &n->s;
    int start = horizontal ? s->left : s->top, end = horizontal ? s->right : s->bottom;
    int before = horizontal ? s->ml : s->mt, after = horizontal ? s->mr : s->mb;
    int space = block.size - main_size(n, horizontal);
    if (start == INSET_AUTO && end == INSET_AUTO)
        return static_position(n, n->parent >= 0 ? nodes + n->parent : 0, block, horizontal);
    if (start == INSET_AUTO) return block.origin + space - inset(end, block.size) - margin(after);
    int edge = inset(start, block.size);
    if (end == INSET_AUTO) return block.origin + edge + margin(before);
    int rtl = horizontal && p && p->s.rtl;
    int align = horizontal ? s->justify_self : s->self;
    if (align == AUTO_ALIGN || align == STRETCH) align = START;
    align = item_alignment(align, rtl, rtl, horizontal && s->rtl, 0);
    return block.origin + edge + aligned(align, space - edge - inset(end, block.size), before, after);
}
static void position_outside(Node *n, int *x, int *y) {
    Style *s = &n->s;
    int k = n->parent;
    while (k > 0 && nodes[k].s.position == POS_STATIC && k != root_modal)
        k = nodes[k].parent;
    Node *p = k >= 0 && s->position != POS_FIXED ? nodes + k : 0;
    PositionAxis across = position_block(p, n, 1), down = position_block(p, n, 0);
    int w = across.size, h = down.size;
#if USE_SPACING
    apply_edges(n, w, 1);
#endif
    measure((int)(n - nodes));
    int pair_x = s->left != INSET_AUTO && s->right != INSET_AUTO;
    int pair_y = s->top != INSET_AUTO && s->bottom != INSET_AUTO;
    int fill_x = pair_x && (s->justify_self == STRETCH || (s->justify_self == AUTO_ALIGN && !ratio_box(n)));
    int fill_y = pair_y && (s->self == STRETCH || (s->self == AUTO_ALIGN && !ratio_box(n)));
    int width = max_i(0, w - inset(s->left, w) - inset(s->right, w) - margin_x(s));
    if (!fill_x) width = preferred_width(n, h, min_i(n->w, width));
    n->w = width_of(n, w, width);
    int height =
        fill_y ? h - inset(s->top, h) - inset(s->bottom, h) - margin_y(s) : preferred_height(n, n->h);
    n->h = height_of(n, h, max_i(0, height));
    size_branch((int)(n - nodes), fill_y);
    scroll_bounds((int)(n - nodes));
    *x = position_axis(n, p, across, 1);
    *y = position_axis(n, p, down, 0);
}
