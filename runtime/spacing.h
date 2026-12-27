#pragma once
// Padding and margins use the same basis on all four sides. The gutters
// use their own axis. Store formulas outside Style so a second layout
// pass after stretching always starts from the original declarations.
static void apply_edges(Node *n, int width, int folded) {
    Style *s = &n->s;
    int *sides[] = {&s->py, &s->pr, &s->pb, &s->px, &s->mt, &s->mr, &s->mb, &s->ml};
    for (int k = 0; k < 8; k++) {
        int code = n->distances[k];
        if (code > CSS_FORMULA) continue;
        int value = clamp(css_pixels(code, width), k < 4 ? 0 : -4096, 4096);
#if USE_BOX_MODEL
        if (k < 4 && folded && s->box_mode && !n->image && n->kind != MEDIA) value += border_at(s, k);
#endif
        *sides[k] = value;
    }
}
static void apply_gaps(Node *n, int width, int height) {
    Style *s = &n->s;
    if (n->distances[8] <= CSS_FORMULA) s->row_gap = clamp(css_pixels(n->distances[8], height), 0, 4096);
    if (n->distances[9] <= CSS_FORMULA) s->col_gap = clamp(css_pixels(n->distances[9], width), 0, 4096);
    s->gap = s->row ? s->col_gap : s->row_gap;
}
static void save_spacing(Node *n) {
    Style *s = &n->s;
    int values[] = {s->py, s->pr, s->pb, s->px, s->mt, s->mr, s->mb, s->ml, s->row_gap, s->col_gap};
    for (int k = 0; k < COUNT(values); k++)
        n->distances[k] = values[k];
    apply_edges(n, n->parent < 0 ? sys.width : 0, 0);
    apply_gaps(n, 0, 0);
}
