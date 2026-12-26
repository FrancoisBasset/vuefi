#pragma once
static int is_digit(int c) {
    return c >= '0' && c <= '9';
}
static int choose_hex(u16 c) {
    if (is_digit(c)) return c - '0';
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    return -1;
}
static int parse_color(Text text) {
    if (!text || text[0] != '#' || length(text) != 7) return -1;
    int value = 0;
    for (int i = 1; i <= 6; i++) {
        int digit = choose_hex(text[i]);
        if (digit < 0) return -1;
        value = 16 * value + digit;
    }
    return value;
}
static void color_text(int rgb, u16 *text) {
    text[0] = '#';
    text[7] = 0;
    for (int i = 6; i >= 1; --i) {
        text[i] = L"0123456789abcdef"[rgb & 15];
        rgb >>= 4;
    }
}
static int lex_compare(Text a, Text b) {
    while (*a && *a == *b) {
        a++;
        b++;
    }
    return *a - *b;
}
static int decimal_at(Text str, int start, int len) {
    int value = 0;
    for (int i = start; i < start + len; i++) {
        if (!is_digit(str[i])) return -1;
        value = value * 10 + str[i] - '0';
    }
    return value;
}
static int leap_year(int year) {
    return year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
}
static int month_days(int year, int month) {
    const u8 days[] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
    return days[clamp(month - 1, 0, 11)] + (month == 2 && leap_year(year));
}
static int time_valid(Text s) {
    int len = length(s);
    if ((len != 5 && len != 8) || s[2] != ':') return 0;
    int h = decimal_at(s, 0, 2), m = decimal_at(s, 3, 2), sec = len == 5 ? 0 : decimal_at(s, 6, 2);
    return h >= 0 && h < 24 && m >= 0 && m < 60 && sec >= 0 && sec < 60 && (len != 8 || s[5] == ':');
}
static int date_valid(Text s, int type) {
    if (type == FIELD_TIME) return time_valid(s);
    int len = length(s);
    if (len < 7 || s[4] != '-') return 0;
    int year = decimal_at(s, 0, 4);
    if (year < 1) return 0;
    if (type == FIELD_WEEK) {
        if (len != 8 || s[5] != 'W') return 0;
        int week = decimal_at(s, 6, 2);
        int y = year - 1, d = (y + y / 4 - y / 100 + y / 400) % 7;
        return week >= 1 && week <= 52 + (d == 3 || (d == 2 && leap_year(year)));
    }
    int month = decimal_at(s, 5, 2);
    if (month < 1 || month > 12) return 0;
    if (type == FIELD_MONTH) return len == 7;
    if (len < 10 || s[7] != '-') return 0;
    int day = decimal_at(s, 8, 2);
    if (day < 1 || day > month_days(year, month)) return 0;
    return type == FIELD_DATETIME_LOCAL ? len > 11 && s[10] == 'T' && time_valid(s + 11) : len == 10;
}
static int field_valid(Node *n) {
    Field *f = &n->field;
    int t = f->type;
    if (n->disabled || n->hidden || f->readonly || !t) return 1;
    if (t == FIELD_CHECKBOX || t == FIELD_RADIO) {
        if (!f->required || f->checked) return 1;
        if (t == FIELD_RADIO)
            for (int i = 0; i < count; i++) {
                Node *other = nodes + i;
                if (other->field.type == t && other->field.checked &&
                    ((n->name && equal(n->name, other->name)) || (f->text && f->text == other->field.text) ||
                     (f->number && f->number == other->field.number)))
                    return 1;
            }
        return 0;
    }
    if (t == FIELD_SELECT) return !f->required || (f->selected >= 0 && (f->numeric || *f->text));
    Text s = f->text;
    if (!s || !*s) return !f->required;
    if (length(s) < f->min_length) return 0;
    if (f->numeric) {
        int value;
        if (!parse_int(s, &value) || value < f->lo || value > f->hi || f->step <= 0) return 0;
        int base = f->lo == -2147483647 ? 0 : f->lo;
        return ((long long)value - base) % f->step == 0;
    }
    if (t == FIELD_COLOR) return parse_color(s) >= 0;
    if (t >= FIELD_DATE && t <= FIELD_WEEK) {
        return date_valid(s, t) && (!f->earliest || lex_compare(s, f->earliest) >= 0) &&
               (!f->latest || lex_compare(s, f->latest) <= 0);
    }
    if (t == FIELD_EMAIL) {
        int start = 0, at = -1;
        for (int i = 0;; i++) {
            if (!s[i] || (f->multiple && s[i] == ',')) {
                if (at <= start || at + 1 >= i) return 0;
                if (!s[i]) return 1;
                at = -1;
                start = i + 1;
            } else if (s[i] == '@') {
                if (at >= 0) return 0;
                at = i;
            } else if (s[i] <= ' ' || s[i] == ',')
                return 0;
        }
    }
    if (t == FIELD_URL) {
        int colon = 0;
        for (int i = 0; s[i]; i++) {
            if (s[i] <= ' ') return 0;
            if (s[i] == ':' && i > 0 && s[i + 1]) colon = 1;
        }
        return colon;
    }
    return 1;
}
static void reset_field(Node *n) {
    Field *f = &n->field;
    Control *s = n->state;
    if (!s || !f->type) return;
    if (f->selection) memcpy(f->selection->storage, f->selection->initial, f->selection->size);
    if (f->number) *f->number = s->initial_number;
    s->number = s->initial_number;
    if (f->text) copy(f->text, s->initial, TEXT_CAP);
    s->editing = s->all = s->invalid = s->changed = 0;
    s->caret = length(s->initial);
}
static void commit_edit(Node *n) {
    Field *f = &n->field;
    Control *s = n->state;
    if (!s || !n->model) return;
    if (f->trim) {
        int a = 0, b = length(n->model);
        while (a < b && n->model[a] <= ' ')
            a++;
        while (b > a && n->model[b - 1] <= ' ')
            b--;
        for (int i = 0; i < b - a; i++)
            n->model[i] = n->model[i + a];
        n->model[b - a] = 0;
    }
    if (f->numeric) {
        int value;
        if (parse_int(n->model, &value)) *f->number = value;
    } else if (f->lazy && s->editing)
        copy(f->text, s->text, TEXT_CAP);
    s->editing = s->all = 0;
}
static int set_amount(Node *n, int value) {
    Field *f = &n->field;
    int old = *f->number;
    value = clamp(value, f->lo, f->hi);
    if (f->step > 1) {
        long long base = f->lo == -2147483647 ? 0 : f->lo;
        long long steps = ((long long)value - base) / f->step;
        value = (int)(base + steps * f->step);
    }
    *f->number = value;
    int_string(n->state->text, value);
    n->state->caret = length(n->state->text);
    n->state->invalid = n->state->editing = 0;
    return old != value;
}
static int change_digit(Node *n, int dir) {
    Field *f = &n->field;
    long long value = (long long)*f->number + (long long)dir * f->step;
    return set_amount(n, (int)(value < f->lo ? f->lo : value > f->hi ? f->hi : value));
}
static void start_edit(Node *n) {
    Control *s = n->state;
    if (s->editing) return;
    if (n->field.lazy && n->model != s->text) {
        copy(s->text, n->model, TEXT_CAP);
        n->model = s->text;
    }
    s->editing = 1;
}
// Returns 0 for an unhandled key, 1 for cursor motion, 2 for an edit.
static int edit_key(Node *n, int k) {
    Control *s = n->state;
    Field *f = &n->field;
    if (!n->model || !s) return 0;
    int len = length(n->model);
    if (k == KEY_HOME || k == KEY_END || k == KEY_LEFT || k == KEY_RIGHT) {
        s->caret = k == KEY_HOME  ? 0
                   : k == KEY_END ? len
                                  : clamp(s->caret + (k == KEY_LEFT ? -1 : 1), 0, len);
        s->all = 0;
        return 1;
    }
    if (k == 1) {
        s->all = 1;
        s->caret = len;
        return 1;
    }
    if (f->readonly) return 0;
    if (k == KEY_ENTER && f->type == FIELD_TEXTAREA) k = '\n';
    if (k != KEY_DELETE && k != KEY_BACKSPACE && k != '\n' && (k < 32 || k > 65535)) return 0;
    if (f->numeric && k != KEY_DELETE && k != KEY_BACKSPACE && !is_digit(k) && k != '-') return 1;
    if (k == '-' && f->numeric && !s->all && (s->caret || n->model[0] == '-')) return 1;
    start_edit(n);
    u16 *v = n->model;
    int selected = s->all;
    if (s->all) {
        len = s->caret = s->all = 0;
        *v = 0;
    }
    if (k == KEY_BACKSPACE || k == KEY_DELETE) {
        if (!selected) {
            if ((k == KEY_BACKSPACE && !s->caret) || (k == KEY_DELETE && s->caret >= len)) return 1;
            if (k == KEY_BACKSPACE) --s->caret;
            for (int i = s->caret; i < len; ++i)
                v[i] = v[i + 1];
        }
    } else {
        if (len >= f->limit || len >= TEXT_CAP - 1) return 1;
        for (int i = len; i >= s->caret; --i)
            v[i + 1] = v[i];
        v[s->caret++] = (u16)k;
    }
    if (f->numeric && !f->lazy) {
        int value;
        if (parse_int(v, &value)) {
            s->previous = value;
            *f->number = value;
        }
    }
    s->invalid = 0;
    s->changed = 1;
    return 2;
}
static int in_group(Node *a, Node *b) {
    return (a->name && equal(a->name, b->name)) || (a->field.text && a->field.text == b->field.text) ||
           (a->field.number && a->field.number == b->field.number);
}
static void toggle_choice(Node *n) {
    Field *f = &n->field;
    if (f->type == FIELD_CHECKBOX) {
        if (f->selection)
            selection_toggle(f->selection, n->value, f->amount);
        else if (f->number)
            *f->number = !f->checked;
        else
            n->state->number = !f->checked;
    } else {
        if (f->number)
            *f->number = f->amount;
        else if (f->text)
            copy(f->text, n->value, TEXT_CAP);
        else {
            for (int i = 0; i < count; ++i)
                if (nodes[i].field.type == FIELD_RADIO && in_group(n, nodes + i)) nodes[i].state->number = 0;
            n->state->number = 1;
        }
    }
    n->state->invalid = 0;
}
static void select_option(Node *n, int index) {
    Field *f = &n->field;
    if (index < 0 || index >= f->choices) return;
    Choice *c = &choices[f->first + index];
    if (c->disabled) return;
    if (f->selection)
        selection_toggle(f->selection, c->value, c->number);
    else if (f->multiple) {
        u16 joined[TEXT_CAP] = {0};
        for (int i = 0; i < f->choices; i++) {
            Choice *item = choices + f->first + i;
            if (choice_matches(f, item) != (i == index)) {
                int len = length(joined);
                if (len) joined[len++] = ',';
                if (len >= TEXT_CAP) {
                    check(0, L"Selection too long");
                    return;
                }
                copy(joined + len, item->value, TEXT_CAP - len);
            }
        }
        copy(f->text, joined, TEXT_CAP);
    } else if (f->numeric)
        *f->number = c->number;
    else
        copy(f->text, c->value, TEXT_CAP);
    n->state->caret = length(f->text);
    n->state->editing = n->state->invalid = 0;
}
