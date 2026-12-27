#pragma once
// The same line boundaries drive mouse hits, keyboard navigation and painting.
// Offsets are UTF-16 code units in the model, including explicit line endings.
static int control_icon(Node *n) {
    int t = n->field.type;
    return n->field.choices || t == FIELD_FILE || t == FIELD_SEARCH || t == FIELD_NUMBER ||
           t == FIELD_MONTH || t == FIELD_DATE || t == FIELD_DATETIME_LOCAL || t == FIELD_SELECT ||
           t == FIELD_WEEK || t == FIELD_TIME;
}
static int edit_width(Node *n) {
    return max_i(1, n->w - pad_x(&n->s) - (n->w >= 34 && control_icon(n) ? 17 : 0));
}
static int selection_start(Control *s) {
    return min_i(s->caret, s->anchor);
}
static int selection_end(Control *s) {
    return max_i(s->caret, s->anchor);
}
static void select_text(Node *n, int anchor, int caret) {
    Control *s = n->state;
    int len = length(n->model);
    s->anchor = glyph_start(n->model, clamp(anchor, 0, len));
    s->caret = glyph_start(n->model, clamp(caret, 0, len));
}
// A password displays one bullet per glyph. Convert offsets only for paint
// and pointer coordinates, leaving the model and public offsets in UTF-16.
static int display_index(Node *n, int at) {
    if (n->field.type != FIELD_PASSWORD || !n->model) return at;
    int displayed = 0;
    for (int i = 0; i < at && n->model[i]; i += glyph_units(n->model + i))
        displayed++;
    return displayed;
}
static int word_class(u16 c) {
    if (c <= 32) return 0;
    return c >= 128 || c == '_' || is_digit(c) || ((c | 32) >= 'a' && (c | 32) <= 'z') ? 1 : 2;
}
static void select_word(Node *n) {
    if (!n->model || !*n->model) return;
    int len = length(n->model);
    int left = min_i(len - 1, n->state->caret), right = left + 1, kind = word_class(n->model[left]);
    while (left && word_class(n->model[left - 1]) == kind)
        left--;
    while (right < len && word_class(n->model[right]) == kind)
        right++;
    select_text(n, left, right);
}
typedef struct {
    int first, end, row;
} TextLine;
static int multiline(Node *n) {
    return n->field.type == FIELD_TEXTAREA;
}
static Text edit_display(Node *n) {
    return n->model && *n->model ? pool + n->start : L"";
}
static TextLine edit_line(Node *n, int target, int caret) {
    Text text = edit_display(n);
    int w = edit_width(n), first = 0;
    for (int row = 0;; row++) {
        int end = first + next_line(n, text + first, w);
        if (!text[end] || row == target ||
            (caret >= 0 && (caret < end || (caret == end && text[end] == '\n'))))
            return (TextLine){first, end, row};
        first = end + (text[end] == '\n');
    }
}
static int edit_x(Node *n, TextLine line, int caret) {
    return string_width(n, edit_display(n) + line.first, max_i(0, min_i(caret, line.end) - line.first));
}
static int nearest(Node *n, TextLine line, int dx) {
    Text text = edit_display(n);
    for (int k = line.first; k < line.end; k += glyph_units(text + k)) {
        int step = advance_width(n, code_point(text + k)) + (k == line.first ? 0 : n->s.spacing);
        if (dx < step / 2) return k;
        dx -= step;
    }
    return line.end;
}
static void edit_visible(Node *n, int w) {
    Control *s = n->state;
    if (multiline(n)) {
        int rows = max_i(1, (n->h - pad_y(&n->s)) / max_i(1, line_height(n)));
        int row = edit_line(n, -1, s->caret).row;
        int last = edit_line(n, -1, -1).row;
        s->first_line = clamp(s->first_line, max_i(0, row - rows + 1), min_i(row, max_i(0, last - rows + 1)));
        s->pan_x = 0;
    } else {
        int width = string_width(n, edit_display(n), TEXT_CAP);
        int x = string_width(n, edit_display(n), display_index(n, s->caret));
        s->pan_x = clamp(s->pan_x, max_i(0, x - w + 2), min_i(x, max_i(0, width - w + 2)));
    }
}
static void position_text(Node *n, int px, int py, int extend) {
    int row =
        multiline(n) ? max_i(0, n->state->first_line + (py - n->y - n->s.py) / max_i(1, line_height(n))) : 0;
    TextLine line = edit_line(n, row, -1);
    int dx = px - n->x - n->s.px + n->state->pan_x;
    dx -= offset(n->s.text_align, edit_width(n) - edit_x(n, line, line.end));
    int pos = nearest(n, line, dx);
    if (n->field.type == FIELD_PASSWORD) {
        int at = 0;
        for (int k = 0; k < pos; k++)
            at = following_glyph(n->model, at);
        pos = at;
    }
    select_text(n, extend ? n->state->anchor : pos, pos);
}
static int move_word(Text text, int pos, int right) {
    if (right) {
        int kind = word_class(text[pos]);
        while (text[pos] && word_class(text[pos]) == kind)
            pos++;
        while (text[pos] && text[pos] <= 32)
            pos++;
    } else {
        while (pos && text[pos - 1] <= 32)
            pos--;
        if (pos) {
            int kind = word_class(text[pos - 1]);
            while (pos && word_class(text[pos - 1]) == kind)
                pos--;
        }
    }
    return pos;
}
static int edit_move(Node *n, int key, int ctrl, int shift) {
    Control *s = n->state;
    int pos = s->caret, len = length(n->model), start = selection_start(s), end = selection_end(s);
    if (key == KEY_LEFT || key == KEY_RIGHT) {
        int right = key == KEY_RIGHT;
        if (!shift && start != end)
            pos = right ? end : start;
        else if (ctrl)
            pos = move_word(n->model, pos, right);
        else
            pos = right ? following_glyph(n->model, pos) : previous_glyph(n->model, pos);
    } else if (key == KEY_HOME || key == KEY_END) {
        if (!ctrl && multiline(n)) {
            TextLine here = edit_line(n, -1, pos);
            pos = key == KEY_HOME ? here.first : here.end;
            if (key == KEY_END && pos < len && n->model[pos] != '\n') pos = max_i(here.first, pos - 1);
        } else
            pos = key == KEY_HOME ? 0 : len;
    } else if (multiline(n) &&
               (key == KEY_UP || key == KEY_DOWN || key == KEY_PAGE_UP || key == KEY_PAGE_DOWN)) {
        TextLine here = edit_line(n, -1, pos);
        int step = (key == KEY_PAGE_UP || key == KEY_PAGE_DOWN)
                       ? max_i(1, (n->h - pad_y(&n->s)) / max_i(1, line_height(n)))
                       : 1;
        if (key == KEY_UP || key == KEY_PAGE_UP) step = -step;
        TextLine there = edit_line(n, max_i(0, here.row + step), -1);
        pos = nearest(n, there, edit_x(n, here, pos));
        if (pos == there.end && pos < len && n->model[pos] != '\n') pos = max_i(there.first, pos - 1);
    } else
        return 0;
    select_text(n, shift ? s->anchor : pos, pos);
    return 1;
}
// Replace a selection atomically, retaining both sides on invalid input.
static int replace_selection(Node *n, int lo, int hi, Text insert) {
    Field *f = &n->field;
    Control *s = n->state;
    int len = length(n->model);
    lo = clamp(lo, 0, len);
    hi = clamp(hi, lo, len);
    if (f->readonly || (!*insert && lo == hi)) return 1;
    static u16 buf[TEXT_CAP];
    int p = 0;
    for (; p < lo; p++)
        buf[p] = n->model[p];
    for (int j = 0; insert[j]; j++) {
        if (p + len - hi + glyph_units(insert + j) > min_i(f->limit, TEXT_CAP - 1)) break;
        u16 c = insert[j];
        if (c == '\r') continue;
        if (c == '\n' && !multiline(n)) c = ' ';
        buf[p++] = c;
    }
    int caret = p;
    for (int j = hi; j < len; j++)
        buf[p++] = n->model[j];
    buf[p] = 0;
    if (f->numeric)
        for (int j = 0; j < p; j++)
            if (!is_digit(buf[j]) && (j || buf[j] != '-')) return 1;
    start_edit(n);
    copy(n->model, buf, TEXT_CAP);
    s->anchor = s->caret = caret;
    if (f->numeric && !f->lazy) {
        int value;
        if (parse_int(buf, &value)) {
            s->previous = value;
            *f->number = value;
        }
    }
    s->invalid = 0;
    s->changed = 1;
    return 2;
}
static int clipboard_edit(Node *n, int command) {
    int lo = selection_start(n->state), hi = selection_end(n->state);
    if (command == EV_PASTE) return *clipboard ? replace_selection(n, lo, hi, clipboard) : 1;
    if (hi > lo && n->field.type != FIELD_PASSWORD) {
        copy(clipboard, text_range(n->model, lo, hi, 0), TEXT_CAP);
        if (command == EV_CUT) return replace_selection(n, lo, hi, L"");
    }
    return 1;
}
// Returns 0 for an unhandled key, 1 for cursor motion, 2 for an edit.
static int edit_key(Node *n, int k) {
    if (!n->model || !n->state) return 0;
    Control *s = n->state;
    int ctrl = ev.modifiers & (MOD_CTRL | MOD_META), shift = ev.modifiers & MOD_SHIFT;
    if (edit_move(n, k, ctrl, shift)) return 1;
    int lo = selection_start(s), hi = selection_end(s);
    if (k == 1 || (ctrl && (k | 32) == 'a')) {
        select_text(n, 0, length(n->model));
        return 1;
    }
    if (k == KEY_BACKSPACE || k == KEY_DELETE) {
        if (lo == hi) {
            if (k == KEY_BACKSPACE)
                lo = ctrl ? move_word(n->model, lo, 0) : previous_glyph(n->model, lo);
            else
                hi = ctrl ? move_word(n->model, hi, 1) : following_glyph(n->model, hi);
        }
        return replace_selection(n, lo, hi, L"");
    }
    if (ctrl || (ev.modifiers & MOD_ALT)) return 0;
    if (k == KEY_ENTER && multiline(n)) k = '\n';
    if (k != '\n' && (k < 32 || k > 65535 || high_surrogate(k) || low_surrogate(k) || presentation_mark(k)))
        return 0;
    return replace_selection(n, lo, hi, (u16[]){(u16)k, 0});
}
