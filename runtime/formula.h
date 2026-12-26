#pragma once
enum {
    MATH_ROW = 1,
    MATH_SQRT,
    MATH_ROOT,
    MATH_FRACTION,
    MATH_SUB,
    MATH_SUP,
    MATH_BOTH,
    MATH_OVER,
    MATH_UNDER,
    MATH_LIMITS
};
// Children have already been measured. Formula boxes keep a natural width,
// including the numerator and denominator, when stretched by a parent.
static void size_children(int i, int fixed_height);
static void measure_formula(int i, int *w, int *h) {
    Node *n = nodes + i;
    int m = n->math, width = 0, height = 0, total = 0;
    Node *first[3] = {0};
    CHILDREN(i, c) {
        Node *a = nodes + c;
        if (a->role == ROLE_TABLE) size_children(c, 0);
        if (total < 3) first[total] = a;
        total++;
        height = max_i(height, a->h);
        a->fx = width;
        width += a->w;
    }
    Node *a = first[0], *b = first[1], *d = first[2];
    if (m == MATH_ROW || m == MATH_SQRT) {
        int mark = m == MATH_SQRT ? max_i(11, n->s.size * 2 / 3) : 0;
        CHILDREN(i, c) {
            nodes[c].fx += mark;
            nodes[c].fy = (height - nodes[c].h) / 2 + (mark ? 4 : 0);
        }
        width += mark;
        height += mark ? 5 : 0;
        n->math_mark = mark;
    } else {
        int expected = m == MATH_BOTH || m == MATH_LIMITS ? 3 : 2;
        if (total != expected) {
            check(0, L"Missing visible math operand");
            return;
        }
        if (m == MATH_FRACTION) {
            width = max_i(a->w, b->w) + 6;
            height = a->h + b->h + 7;
            a->fx = (width - a->w) / 2;
            b->fx = (width - b->w) / 2;
            b->fy = a->h + 7;
            n->math_mark = a->h + 3;
        } else if (m == MATH_ROOT) {
            int mark = max_i(11, n->s.size * 2 / 3);
            int prefix = max_i(0, b->w - mark / 2);
            n->math_mark = mark + prefix;
            a->fx = n->math_mark;
            a->fy = max_i(5, b->h / 2);
            b->fx = 0;
            b->fy = 0;
            width = a->fx + a->w;
            height = a->h + a->fy;
            n->math_inset = prefix;
        } else if (m == MATH_SUB || m == MATH_SUP || m == MATH_BOTH) {
            Node *sub = m == MATH_SUP ? 0 : b, *sup = m == MATH_SUB ? 0 : d ? d : b;
            int rise = sup ? max_i(3, sup->h / 2) : 0;
            width = a->w + max_i(b->w, d ? d->w : 0) + 1;
            a->fy = rise;
            height = a->h + rise;
            if (sup) {
                sup->fx = a->w + 1;
                sup->fy = 0;
            }
            if (sub) {
                sub->fx = a->w + 1;
                sub->fy = max_i(height - sub->h / 2, sup ? sup->h : 0);
                height = max_i(height, sub->fy + sub->h);
            }
        } else {
            Node *below = m == MATH_OVER ? 0 : b, *above = m == MATH_UNDER ? 0 : d ? d : b;
            width = max_i(a->w, max_i(b->w, d ? d->w : 0));
            height = 0;
            if (above) {
                above->fx = (width - above->w) / 2;
                above->fy = height;
                height += above->h;
            }
            a->fx = (width - a->w) / 2;
            a->fy = height;
            height += a->h;
            if (below) {
                below->fx = (width - below->w) / 2;
                below->fy = height;
                height += below->h;
            }
        }
    }
    n->math_span = *w = width;
    *h = height;
}
