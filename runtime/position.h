#pragma once
// Painting and hit testing share a stable order. Never reorder the tree itself,
// because generated callbacks and keyboard focus use the original indices.
static int paint_order[MAX_NODES], paint_count;
static int first_layer[MAX_NODES], next_layer[MAX_NODES];
static int layer_z(Node *n) {
    return n->s.position == POS_STICKY && !n->s.z ? 1 : n->s.z;
}
static void add_layer(int i) {
    Node *n = nodes + i;
    if (n->hidden) return;
    paint_order[paint_count++] = i;
    first_layer[i] = -1;
#if USE_RICH_CHOICES
    // The control paints its own non-interactive faces inside a clipped
    // region. Choice fragments never become independent pointer targets.
    if (n->field.type == FIELD_SELECT) return;
#endif
    for (int c = i + 1; c < n->end; c = nodes[c].end) {
        Node *a = nodes + c;
        if (a->hidden) continue;
        int *slot = first_layer + i;
        while (*slot >= 0) {
            Node *b = nodes + *slot;
            if (layer_z(b) > layer_z(a) || (layer_z(b) == layer_z(a) && b->s.order > a->s.order)) break;
            slot = next_layer + *slot;
        }
        next_layer[c] = *slot;
        *slot = c;
    }
    for (int k = first_layer[i]; k >= 0; k = next_layer[k])
        add_layer(k);
}
#if USE_SCROLLING
#include "scroll.h"
static int inset(int value, int total) {
#if USE_GEOMETRY
    if (value <= CSS_FORMULA) return css_pixels(value, total);
#endif
    return value == INSET_AUTO ? 0
           : value > 98000     ? (int)((long long)(value - 100000) * min_i(total, 1048576) / 100)
                               : value;
}
static int inset_position(int before, int after, int start, int available, int size) {
    if (before != INSET_AUTO) return inset(before, available);
    if (after != INSET_AUTO) return available - size - inset(after, available);
    return start;
}
static void position_outside(Node *n, int *x, int *y) {
    Style *s = &n->s;
    int k = n->parent;
    while (k > 0 && nodes[k].s.position == POS_STATIC && k != root_modal)
        k = nodes[k].parent;
    Node *p = k >= 0 && s->position != POS_FIXED ? nodes + k : 0;
    int w = p ? p->w : sys.width, h = p ? p->h : sys.height;
#if USE_SPACING
    apply_edges(n, w, 1);
#endif
    measure((int)(n - nodes));
    int pair_x = s->left != INSET_AUTO && s->right != INSET_AUTO;
    int pair_y = s->top != INSET_AUTO && s->bottom != INSET_AUTO;
    int width = pair_x ? w - inset(s->left, w) - inset(s->right, w) - margin_x(s) : min_i(n->w, w);
    n->w = width_of(n, w, max_i(0, pair_x ? width : preferred_width(n, h, width)));
    int height =
        pair_y ? h - inset(s->top, h) - inset(s->bottom, h) - margin_y(s) : preferred_height(n, n->h);
    n->h = height_of(n, h, max_i(0, height));
    size_branch((int)(n - nodes), pair_y);
    scroll_bounds((int)(n - nodes));
    *x = (p ? p->x - p->inner_x : 0) + inset_position(s->left, s->right, 0, w, n->w + margin_x(s)) +
         margin(s->ml);
    *y = (p ? p->y - p->inner_scroll : scroll) + inset_position(s->top, s->bottom, 0, h, n->h + margin_y(s)) +
         margin(s->mt);
}
#endif
static void place(int i, int x, int y) {
    Node *n = nodes + i;
    Style *s = &n->s;
    n->clip_left = n->clip_top = 0;
    n->clip_right = sys.width;
    n->clip_bottom = sys.height;
    n->viewport = -1;
#if USE_SCROLLING
    Node *p = n->parent >= 0 ? nodes + n->parent : 0;
    n->fixed = s->position == POS_FIXED || (p && p->fixed);
    if (p && s->position != POS_FIXED && i != root_modal) {
        n->clip_left = p->clip_left;
        n->clip_top = p->clip_top;
        n->clip_right = p->clip_right;
        n->clip_bottom = p->clip_bottom;
        n->viewport = p->viewport;
        if (p->s.overflow || p->s.overflow_x) n->viewport = n->parent;
        if (p->s.overflow_x) {
            n->clip_left = max_i(n->clip_left, p->x);
            n->clip_right = min_i(n->clip_right, p->x + p->w);
        }
        if (p->s.overflow) {
            n->clip_top = max_i(n->clip_top, p->y - scroll);
            n->clip_bottom = min_i(n->clip_bottom, p->y - scroll + p->h);
        }
    }
    if (out_of_flow(n)) position_outside(n, &x, &y);
    if (s->position == POS_RELATIVE) {
        x += s->left == INSET_AUTO ? -inset(s->right, p ? p->w : sys.width)
                                   : inset(s->left, p ? p->w : sys.width);
        y += s->top == INSET_AUTO ? -inset(s->bottom, p ? p->h : sys.height)
                                  : inset(s->top, p ? p->h : sys.height);
    }
    if (s->position == POS_STICKY) {
        if (s->top != INSET_AUTO) y = max_i(y, n->clip_top + scroll + inset(s->top, sys.height));
        if (s->bottom != INSET_AUTO)
            y = min_i(y, n->clip_bottom + scroll - inset(s->bottom, sys.height) - n->h);
        if (s->left != INSET_AUTO) x = max_i(x, n->clip_left + inset(s->left, sys.width));
        if (s->right != INSET_AUTO) x = min_i(x, n->clip_right - inset(s->right, sys.width) - n->w);
        if (p && n->parent != n->viewport) {
            if (s->top != INSET_AUTO || s->bottom != INSET_AUTO) y = clamp(y, p->y, p->y + p->h - n->h);
            if (s->left != INSET_AUTO || s->right != INSET_AUTO) x = clamp(x, p->x, p->x + p->w - n->w);
        }
    }
    scroll_resolve(n);
#endif
    x += s->tx + (int)((long long)n->w * s->tx_percent / 1000);
    y += s->ty + (int)((long long)n->h * s->ty_percent / 1000);
    n->x = x;
    n->y = y;
#if USE_RICH_CHOICES
    if (n->field.type == FIELD_SELECT) return;
#endif
    int shift = n->math ? offset(s->text_align, n->w - pad_x(s) - n->math_span) : 0;
#if USE_SCROLLING
    shift -= n->inner_x;
#endif
    for (int c = i + 1; c < n->end; c = nodes[c].end) {
        Node *a = nodes + c;
        if (a->hidden || c == root_modal) continue;
        place(c, x + s->px + a->fx + shift, y + s->py + a->fy - n->inner_scroll);
    }
}
static void arrange(void) {
    paint_count = 0;
    if (!count || count > MAX_NODES || fault) return;
#if USE_SCROLLING
    ++layout_number;
#endif
#if USE_DIRECTION
    resolve_directions();
#endif
    prepare_flow();
    Node *root = nodes;
    if (root->hidden) {
        content_height = scroll = 0;
        return;
    }
    measure(0);
    Style *s = &root->s;
    int natural =
        root->interactive || root->image || s->layout == LAY_INLINE_FLEX || s->layout == LAY_INLINE_BLOCK;
    int w = max_i(0, sys.width - margin_x(s)), h = max_i(0, sys.height - margin_y(s));
    root->w = width_of(root, sys.width, min_i(w, preferred_width(root, sys.height, natural ? root->w : w)));
    root->h = height_of(root, sys.height, preferred_height(root, root->kind == BOX ? h : root->h));
    size_branch(0, 0);
#if USE_SCROLLING
    if (!s->height && s->overflow && root->kind == BOX) root->h = min_i(root->h, h);
    scroll_bounds(0);
#endif
    content_height = root->h + margin_y(s);
    scroll = clamp(scroll, 0, content_height - sys.height);
    int left = aligned(natural && !s->width ? START : CENTER, sys.width - root->w, s->ml, s->mr);
    place(0, left, margin(s->mt));
    add_layer(0);
}
