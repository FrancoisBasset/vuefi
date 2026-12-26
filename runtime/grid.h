#pragma once
// Grid tracks are local to the container. A spanning item consumes adjacent
// columns, then starts the next row if it cannot fit in the remaining tracks.
static int grid_tracks(Node *p, int w, int *x) {
    const Grid *g = p->s.grid;
    int gap = p->s.col_gap, n = g ? g->n : 1;
    if (g && g->auto_fit) {
        n = clamp((w + gap) / (g->minimum + gap), 1, 32);
        if (g->auto_fit == 1) {
            int used = 0;
            for (int j = 0; j < p->flow_count; j++)
                used += item(p, j)->s.span;
            n = min_i(n, max_i(1, used));
        }
    }
    int rest = w - gap * (n - 1), weights = 0;
    for (int k = 0; k < n; k++) {
        int track = g && g->n ? g->tracks[k] : -1;
        if (track > 0)
            rest -= track;
        else
            weights -= track;
    }
    x[0] = 0;
    for (int k = 0; k < n; k++) {
        int track = g && g->n ? g->tracks[k] : -1;
        if (track < 0) {
            int wgt = -track;
            track = max_i(g ? g->minimum : 0, (int)((long long)max_i(0, rest) * wgt / weights));
            rest -= track;
            weights -= wgt;
        }
        x[k + 1] = x[k] + track + gap;
    }
    return n;
}
static void size_grid(int index, int w, int h, int fixed) {
    Node *p = nodes + index;
    Style *s = &p->s;
    int x[33], cols = grid_tracks(p, w, x), y = 0;
    for (int j = 0; j < p->flow_count;) {
        int first = j, row_h = s->row_height, k = 0;
        for (; j < p->flow_count; j++) {
            Node *a = item(p, j);
            int span = clamp(a->s.span, 1, cols);
            if (k + span > cols) break;
            int width = x[k + span] - x[k] - s->col_gap;
            int justify = a->s.justify_self == AUTO_ALIGN ? s->justify_items : a->s.justify_self;
            size_item(a, width, s->row_height ? s->row_height : h, justify == STRETCH);
            a->fx = x[k] + aligned(justify, width - a->w, a->s.ml, a->s.mr);
            size_children((int)(a - nodes), 0);
            if (!s->row_height) row_h = max_i(row_h, a->h + margin_y(&a->s));
            k += span;
        }
        for (int l = first; l < j; l++) {
            Node *a = item(p, l);
            int align = align_of(p, a);
            if (!a->s.height && !a->image && (align == STRETCH || align == AUTO_ALIGN))
                a->h = height_of(a, row_h, max_i(0, row_h - margin_y(&a->s)));
            a->fy = y + aligned(align, row_h - a->h, a->s.mt, a->s.mb);
        }
        y = min_i(16777216, y + row_h + (j < p->flow_count ? s->row_gap : 0));
    }
    natural_height(index, y, fixed);
}
