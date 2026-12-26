#pragma once
static int scaled_value(int value, int lo, int hi, int span) {
    if (hi <= lo || span < 1) return 0;
    return (int)(((long long)clamp(value, lo, hi) - lo) * span / ((long long)hi - lo));
}
static void field_arrow(int x, int y, int up, u32 ink) {
    for (int i = 0; i < 5; i++)
        rect(x - 4 + i, y + (up ? -i : i), 9 - 2 * i, 1, 0, ink, 0, 0);
}
static void gauge(Node *n, int y) {
    Field *f = &n->field;
    int x = n->x, w = n->w, h = n->h, r = min_i(n->s.radius, h / 2);
    u32 ink = n->s.accent_color == TRANSPARENT ? n->s.color : n->s.accent_color;
    if (n->role == ROLE_METER) {
        if (f->low < f->high) {
            int zone = f->amount < f->low ? -1 : f->amount > f->high;
            int optimal = f->optimum < f->low ? -1 : f->optimum > f->high;
            if (zone != optimal) ink = zone * optimal == -1 ? 0xb32832 : 0xc87812;
        }
    }
    int length = scaled_value(f->amount, f->lo, f->hi, w);
    if (f->indeterminate) {
        int span = max_i(1, w / 3), distance = max_i(0, w - span - 4);
        int step = (elapsed_time / 5) % 400;
        if (step > 200) step = 400 - step;
        rect(x + 2 + (int)((long long)step * distance / 200), y + 2, span, h - 4, r, ink, 0, 0);
    } else if (w > 2 && length > 0)
        rect(x + 1, y + 1, max_i(1, length - 2), h - 2, r, ink, 0, 0);
}
static void draw_control(Node *n, int y, int focused) {
    Field *f = &n->field;
    int x = n->x, w = n->w, h = n->h, cy = y + h / 2;
    u32 ink = n->s.color;
#if USE_LISTBOX
    if (f->rows > 1) {
        draw_listbox(n, y, focused);
        if (n->state->invalid) rect(x, y, w, h, n->s.radius, TRANSPARENT, 2, 0xbe1e2d);
        return;
    }
#endif
    if (f->type == FIELD_CHECKBOX || f->type == FIELD_RADIO) {
        if (n->s.accent_color != TRANSPARENT) ink = n->s.accent_color;
        int size = min_i(w, h);
        if (f->checked) {
            if (f->type == FIELD_RADIO) {
                int r = max_i(1, size / 2 - 3);
                rect(x + w / 2 - r, cy - r, r * 2, r * 2, r, ink, 0, 0);
            } else {
                int ox = x + (w - size) / 2, oy = y + (h - size) / 2;
                for (int i = 0; i < size * 6 / 10; ++i) {
                    int j = i - size / 5;
                    rect(ox + size / 5 + i, oy + size * 2 / 3 - (j < 0 ? -j : j), 2, 2, 0, ink, 0, 0);
                }
            }
        }
        return;
    }
    if (f->type == FIELD_RANGE) {
        if (n->s.accent_color != TRANSPARENT) ink = n->s.accent_color;
        int radius = min_i(7, min_i(w, h) / 2);
        int track = w - 2 * radius;
        int pos = scaled_value(*f->number, f->lo, f->hi, track);
        rect(x + radius, cy - 2, track, 4, 2, 0xcacaca, 0, 0);
        rect(x + radius, cy - 2, pos, 4, 2, ink, 0, 0);
        rect(x + pos, cy - radius, 2 * radius, 2 * radius, radius, ink, 0, 0);
        return;
    }
    if (f->type == FIELD_COLOR) {
        rect(x + 4, y + 4, w - 8, h - 8, 1, (u32)max_i(0, parse_color(f->text)), 1, 0x777777);
        return;
    }
    int icon = w >= 34 && control_icon(n);
    Node text = *n;
    if (icon) text.w = max_i(0, w - 17);
#if USE_RICH_CHOICES
    int face = selected_face(n);
    if (face)
        draw_choice(n, face, x + n->s.px, y + n->s.py, text.w - pad_x(&n->s), h - pad_y(&n->s), ink);
    else
#endif
        draw_text(&text, focused);
    if (icon) {
        if (f->type == FIELD_SEARCH) {
            if (*f->text)
                for (int j = -4; j <= 4; j++) {
                    dot(x + w - 12 + j, cy + j, ink, 255);
                    dot(x + w - 12 + j, cy - j, ink, 255);
                }
        } else if (f->type == FIELD_NUMBER) {
            field_arrow(x + w - 12, cy - 2, 1, ink);
            field_arrow(x + w - 12, cy + 2, 0, ink);
        } else
            field_arrow(x + w - 12, cy - 2, 0, ink);
    }
    if (n->state->invalid) rect(x, y, w, h, n->s.radius, TRANSPARENT, 2, 0xbe1e2d);
}
static void draw_summary(Node *n, int y) {
    if (n->parent < 0 || nodes[n->parent].role != ROLE_DETAILS) return;
    if (nodes[n->parent].state->open)
        field_arrow(n->x + 9, y + n->h / 2 - 2, 0, n->s.color);
    else
        for (int i = 0; i < 5; i++)
            rect(n->x + 7 + i, y + n->h / 2 - 4 + i, 1, 9 - 2 * i, 0, n->s.color, 0, 0);
}
