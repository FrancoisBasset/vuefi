#pragma once
// A select with size > 1 is an inline list, not a popup. The keyboard
// cursor and scroll position belong to the stable control, while selected
// values live in the regular field model.
static int list_rows(Node *n) {
    return max_i(1, (n->h - pad_y(&n->s)) / max_i(1, n->field.row_height));
}
static int list_valid(Node *n, int i) {
    return i >= 0 && i < n->field.choices && !choices[n->field.first + i].disabled;
}
static void list_reveal(Node *n) {
    ListCursor *c = &n->state->list;
    int rows = list_rows(n);
    c->top = clamp(c->top, c->active - rows + 1, c->active);
    c->top = clamp(c->top, 0, max_i(0, n->field.choices - rows));
    c->key = choice_key(n, c->active);
}
static ListCursor *list_sync(Node *n) {
    ListCursor *c = &n->state->list;
    Field *f = &n->field;
    int rows = list_rows(n);
    c->top = clamp(c->top, 0, max_i(0, f->choices - rows));
    if (c->ready && list_valid(n, c->active) && choice_key(n, c->active) == c->key &&
        (f->multiple || f->selected < 0 || f->selected == c->active))
        return c;
    int next = list_valid(n, f->selected) ? f->selected : -1;
    for (int i = 0; i < f->choices; i++)
        if (list_valid(n, i)) {
            if (f->multiple && c->ready && choice_key(n, i) == c->key) {
                next = i;
                break;
            }
            if (next < 0) next = i;
        }
    c->active = c->anchor = next;
    c->ready = 1;
    list_reveal(n);
    return c;
}
static int list_scroll(Node *n, int delta) {
    if (n->disabled || n->field.rows <= 1) return 0;
    ListCursor *c = list_sync(n);
    int top = c->top;
    c->top = clamp(top + delta, 0, max_i(0, n->field.choices - list_rows(n)));
    return top != c->top;
}
static int list_pick(Node *n, int next, int select, int extend) {
    Field *f = &n->field;
    ListCursor *c = &n->state->list;
    if (!list_valid(n, next)) return 0;
    c->active = next;
    list_reveal(n);
    if (f->multiple && extend && c->anchor >= 0) {
        int changed = 0;
        for (int i = min_i(c->anchor, next); i <= max_i(c->anchor, next); i++)
            if (list_valid(n, i) && !choice_matches(f, choices + f->first + i)) {
                select_option(n, i);
                changed = 1;
            }
        return changed;
    }
    c->anchor = next;
    if (f->multiple ? !select : next == f->selected) return 0;
    select_option(n, next);
    return 1;
}
static int list_pointer(Node *n, int x, int y, int extend) {
    int local = y + scroll - n->y - n->s.py;
    if (local < 0 || local >= n->h - pad_y(&n->s)) return 0;
    ListCursor *c = list_sync(n);
    int rows = list_rows(n);
    if (n->field.choices > rows && x >= n->x + n->w - n->s.pr - 7) {
        c->top = clamp(local * n->field.choices / max_i(1, n->h - pad_y(&n->s)) - rows / 2, 0,
                       n->field.choices - rows);
        return 0;
    }
    int index = local / max_i(1, n->field.row_height);
    if (index >= rows) return 0;
    return list_pick(n, c->top + index, 1, extend);
}
// -1 delegates to normal focus navigation, 0 consumes a movement,
// and 1 requests one input/change pair for the entire selection.
static int list_key(Node *n, int key, int extend) {
    ListCursor *c = list_sync(n);
    int next = c->active, dir = 1;
    if (key == KEY_ENTER || key == KEY_SPACE) return list_pick(n, next, 1, extend);
    if (key == KEY_DOWN || key == KEY_UP) {
        dir = key == KEY_DOWN ? 1 : -1;
        next += dir;
    } else if (key == KEY_HOME || key == KEY_END) {
        dir = key == KEY_HOME ? 1 : -1;
        next = key == KEY_HOME ? 0 : n->field.choices - 1;
    } else if (key == KEY_PAGE_UP || key == KEY_PAGE_DOWN) {
        dir = key == KEY_PAGE_DOWN ? 1 : -1;
        next = clamp(next + dir * list_rows(n), 0, n->field.choices - 1);
        if (next == 0 || next == n->field.choices - 1) dir = -dir;
    } else if (key > 32 && key <= 255 && n->field.choices) {
        for (int j = 1; j <= n->field.choices; j++) {
            int i = (c->active + j) % n->field.choices;
            if (list_valid(n, i) && (choices[n->field.first + i].label[0] | 32) == (key | 32))
                return list_pick(n, i, 0, 0);
        }
        return 0;
    } else
        return -1;
    while (next >= 0 && next < n->field.choices && !list_valid(n, next))
        next += dir;
    return list_pick(n, next, 0, extend);
}
static void draw_listbox(Node *n, int y, int focused) {
    ListCursor *c = list_sync(n);
    int rows = list_rows(n), total = n->field.choices;
    int x = n->x + n->s.px, w = n->w - pad_x(&n->s), h = n->h - pad_y(&n->s);
    if (w < 1 || h < 1) return;
    y += n->s.py;
    ClipRect outer = clip;
    clip.left = max_i(clip.left, x);
    clip.right = min_i(clip.right, x + w);
    clip.top = max_i(clip.top, y);
    clip.bottom = min_i(clip.bottom, y + h);
    for (int i = 0; i < rows && i + c->top < total; i++) {
        int id = i + c->top;
        draw_option_row(n, id, x, y + i * n->field.row_height, w, n->field.row_height,
                        focused && c->active == id, 1);
    }
    if (total > rows) {
        int size = min_i(h, max_i(7, rows * h / total));
        rect(x + w - 4, y + (h - size) * c->top / (total - rows), 3, size, 1, 0x777777, 0, 0);
    }
    clip = outer;
}
