#pragma once
// Stable state for unbound inputs, selections, disclosures and event modifiers.
// Reclaim a state only after the control has disappeared for a full render.
typedef struct {
    Text label, value;
    int number, disabled, selected, heading;
#if USE_RICH_CHOICES
    int face, trigger;
#endif
} Choice;
// Plain options do not consume render nodes. A small form may have a long list.
static Choice choices[512];
static int choice_count;
static Control controls[MAX_NODES];
static u32 seen[MAX_NODES], generation;
static int root_modal = -1;
static u64 modal_key, restore_focus_key;
static Control *state_for(u64 key) {
    int free_slot = -1;
    for (int k = 0; k < MAX_NODES; k++) {
        int i = (int)((key + k) & (MAX_NODES - 1));
        if (controls[i].key == key) {
            // Once listeners survive rerenders and reordering, but a new
            // mount of the same key gets a fresh set of listeners.
            if (generation - seen[i] > 1) {
                controls[i].fired = 0;
#if USE_FRAME_LOAD
                controls[i].frame_page = 0;
#endif
            }
            seen[i] = generation;
            return &controls[i];
        }
        if (free_slot < 0 && (!controls[i].key || generation - seen[i] > 1)) free_slot = i;
        if (!controls[i].key) break;
    }
    if (free_slot < 0) {
        check(0, L"Too many live controls");
        return &controls[0];
    }
    Control *s = controls + free_slot;
    *s = (Control){.key = key};
    seen[free_slot] = generation;
    return s;
}
static int event_once(u64 key, int listener) {
    Control *s = state_for(key);
    if (s->fired & LISTEN(listener)) return 0;
    s->fired |= LISTEN(listener);
    return 1;
}
static int element_open(u64 key) {
    return key && state_for(key)->open;
}
static void bind_disclosure(Node *node, int open, int controlled) {
    Control *s = node->state = state_for(node->key);
    if (!s->ready || (controlled && open != s->previous)) s->open = !!open;
    s->previous = open;
    s->ready = 1;
    if (node->role == ROLE_DIALOG) {
        if (!s->open) node->hidden = 1;
        if (!node->hidden && node->key == modal_key) root_modal = count - 1;
    }
}
static void int_string(u16 *to, int number) {
    u32 value = number < 0 ? 0u - (u32)number : (u32)number;
    int pos = 0;
    if (number < 0) to[pos++] = '-';
    int start = pos;
    do {
        to[pos++] = (u16)('0' + value % 10);
        value /= 10;
    } while (value);
    to[pos] = 0;
    for (int i = start, j = pos - 1; i < j; ++i, --j) {
        u16 c = to[i];
        to[i] = to[j];
        to[j] = c;
    }
}
static int parse_int(Text text, int *out) {
    if (!text) return 0;
    int neg = *text == '-';
    text += neg;
    if (!*text) return 0;
    u64 v = 0;
    while (*text) {
        if (*text < '0' || *text > '9') return 0;
        v = v * 10 + (*text++ - '0');
        if (v > 2147483647ULL + neg) return 0;
    }
    *out = neg ? (int)(0u - (u32)v) : (int)v;
    return 1;
}
static int field_middle(Node *n) {
    return (int)(((long long)n->field.lo + n->field.hi) / 2);
}
static void add_choice(Node *n, Text label, Text value, int number, int disabled, int selected, int heading) {
    if (choice_count >= COUNT(choices)) {
        check(0, L"More than 512 choices");
        return;
    }
    Field *f = &n->field;
    if (!f->choices) f->first = choice_count;
    choices[choice_count++] = (Choice){label, value ? value : label, number, disabled, selected, heading};
    ++f->choices;
}
static int contains_value(Text values, Text value) {
    while (values && *values) {
        int i = 0;
        while (values[i] && values[i] != ',' && value[i] == values[i])
            ++i;
        if (!value[i] && (!values[i] || values[i] == ',')) return 1;
        while (*values && *values != ',')
            ++values;
        if (*values) ++values;
    }
    return 0;
}
static int selection_index(Selection *s, Text value, int number) {
    for (int i = 0; i < *s->count; i++)
        if (s->numeric ? ((int *)s->items)[i] == number : equal((u16 *)s->items + i * TEXT_CAP, value))
            return i;
    return -1;
}
static void selection_toggle(Selection *s, Text value, int number) {
    int i = selection_index(s, value, number);
    int size = s->numeric ? sizeof(int) : sizeof(u16) * TEXT_CAP;
    if (i >= 0)
        change_list(s->items, size, s->count, s->capacity, i, 1, 0, 0);
    else if (*s->count == s->capacity)
        check(0, L"Selection list is full");
    else if (s->numeric)
        ((int *)s->items)[(*s->count)++] = number;
    else
        copy((u16 *)s->items + (*s->count)++ * TEXT_CAP, value, TEXT_CAP);
}
static int choice_matches(Field *f, Choice *c) {
    if (f->selection) return !c->heading && selection_index(f->selection, c->value, c->number) >= 0;
    return !c->heading && (f->numeric    ? c->number == *f->number
                           : f->multiple ? contains_value(f->text, c->value)
                                         : equal(f->text, c->value));
}
static int field_length(Node *n, int horizontal, int size, int decoration) {
#if USE_BOX_MODEL
    Style *s = &n->s;
    if (s->box_mode == 2) return size;
    if (s->box_mode) decoration = horizontal ? pad_x(s) + border_x(s) : pad_y(s) + border_y(s);
#endif
    return size + decoration;
}
static int editable_field(int type) {
    return (type >= FIELD_TEXT && type <= FIELD_NUMBER) || type == FIELD_COLOR ||
           (type >= FIELD_DATE && type <= FIELD_WEEK) || type == FIELD_TEXTAREA;
}
static void join_value(u16 *to, Text value) {
    int len = length(to);
    if (len) {
        if (len + 1 >= TEXT_CAP) {
            check(0, L"Selection too long");
            return;
        }
        to[len++] = ',';
    }
    copy(to + len, value, TEXT_CAP - len);
}
static void bind_field(Node *n, u16 *text, int *number, Text value, int numeric_value, int checked,
                       int bound) {
    Field *f = &n->field;
    Control *s = n->state = state_for(n->key);
    int fresh = !s->ready;
    int t = f->type;
    check(!f->numeric || t == FIELD_SELECT || t == FIELD_RADIO || (f->hi >= f->lo && f->step > 0),
          L"Invalid min, max or step");
    if (t == FIELD_SELECT && !text && !number && !f->selection && fresh && !f->explicit_value) {
        if (f->multiple) {
            s->text[0] = 0;
            value = s->text;
        }
        for (int i = 0; i < f->choices; i++) {
            Choice *c = &choices[f->first + i];
            if (c->disabled) continue;
            if ((f->selected < 0 && !f->multiple) || c->selected) {
                f->selected = i;
                if (f->multiple)
                    join_value(s->text, c->value);
                else
                    value = c->value;
                numeric_value = c->number;
            }
        }
    }
    if (t == FIELD_RADIO || t == FIELD_CHECKBOX) {
        n->value = value;
        f->amount = numeric_value;
        if (f->selection)
            f->checked = selection_index(f->selection, value, numeric_value) >= 0;
        else if (!text && !number) {
            if (fresh || bound) s->number = !!checked;
            f->checked = s->number;
        } else if (t == FIELD_CHECKBOX)
            f->checked = !!*number;
        else
            f->checked = f->numeric ? *number == numeric_value : equal(text, value);
        f->number = number;
        f->text = text;
    } else {
        if (!number && !text && (fresh || bound)) {
            if (f->numeric)
                s->number = numeric_value;
            else
                copy(s->text, value ? value : L"", TEXT_CAP);
        }
        f->number = number ? number : &s->number;
        f->text = text ? text : s->text;
        if (t == FIELD_SELECT) {
            f->selected = -1;
            if (f->selection) f->text[0] = 0;
#if USE_RICH_CHOICES && USE_PSEUDO
            for (int i = 0; i < f->choices; i++) {
                Choice *c = choices + f->first + i;
                if (c->face) nodes[c->face].field.checked = choice_matches(f, c);
            }
#endif
            for (int i = 0; i < f->choices; i++)
                if (choice_matches(f, &choices[f->first + i])) {
                    f->selected = i;
                    if (f->selection) {
                        Choice *c = &choices[f->first + i];
                        if (f->selection->numeric)
                            int_string(f->text, c->number);
                        else
                            copy(f->text, c->value, TEXT_CAP);
                    }
                    break;
                }
        }
        if (f->numeric) {
            if (t == FIELD_RANGE) *f->number = clamp(*f->number, f->lo, f->hi);
            if (!s->editing || s->previous != *f->number) int_string(s->text, *f->number);
            s->previous = *f->number;
            f->text = s->text;
        }
        if (editable_field(t)) {
            check(f->limit >= 0 && f->limit < TEXT_CAP && f->min_length >= 0 && f->min_length <= f->limit,
                  L"Invalid field length");
            if (f->lazy && s->editing)
                n->model = s->text;
            else
                n->model = f->text;
            int len = length(n->model);
            s->caret = fresh ? len : glyph_start(n->model, clamp(s->caret, 0, len));
            s->anchor = fresh ? len : glyph_start(n->model, clamp(s->anchor, 0, len));
        }
    }
    if (fresh) {
        s->initial_number = f->number ? *f->number : s->number;
        if (f->text) copy(s->initial, f->text, TEXT_CAP);
        s->ready = 1;
    }
    if (t == FIELD_HIDDEN) n->hidden = 1;
}
static void field_caption(Node *n) {
    Field *f = &n->field;
    n->start = used;
    if (n->model) {
        if (!*n->model)
            append_str(n->placeholder);
        else if (f->type == FIELD_PASSWORD) {
            for (int i = 0; n->model[i]; i += glyph_units(n->model + i))
                append_char(0x2022);
        } else
            append_str(n->model);
    } else if (f->type == FIELD_SELECT) {
        if (f->multiple) {
            int first = 1;
            for (int i = 0; i < f->choices; i++) {
                Choice *c = &choices[f->first + i];
                if (!choice_matches(f, c)) continue;
                if (!first) append_str(L", ");
                append_str(c->label);
                first = 0;
            }
        } else if (f->selected >= 0)
            append_str(choices[f->first + f->selected].label);
    } else if (f->type == FIELD_FILE)
        append_str(*f->text ? f->text : *n->placeholder ? n->placeholder : L"Choose file...");
    else if (f->type == FIELD_RANGE)
        append_int(*f->number);
    else if (f->type == FIELD_CHECKBOX || f->type == FIELD_RADIO)
        append_str(f->checked ? L"true" : L"false");
}
