#pragma once
static u64 report_key;
// Form boundaries also apply to unnamed radio groups sharing a model.
// Compiled iframe contents never borrow constraints from their parent view.
static int form_owner(Node *n) {
    for (int i = n->parent; i >= 0; i = nodes[i].parent) {
        if (nodes[i].role == ROLE_FORM || nodes[i].role == ROLE_FRAME) return i;
    }
    return -1;
}
static int in_group(Node *a, Node *b) {
    if (a == b) return 1;
    if (form_owner(a) != form_owner(b)) return 0;
    if ((a->name && *a->name) || (b->name && *b->name)) return equal(a->name, b->name);
    return (a->field.text && a->field.text == b->field.text) ||
           (a->field.number && a->field.number == b->field.number);
}
enum {
    MISSING_VALUE = 1,
    BAD_INPUT = 2,
    TYPE_MISMATCH = 4,
    PATTERN_MISMATCH = 8,
    TOO_SHORT = 16,
    TOO_LONG = 32,
    RANGE_UNDERFLOW = 64,
    RANGE_OVERFLOW = 128,
    STEP_MISMATCH = 256,
    CUSTOM_ERROR = 512
};
#if USE_PATTERNS
static int matches_pattern(const Pattern *pattern, Text s, int len) {
    if (!pattern) return 1;
    const PatternState *state = pattern->states;
    for (int i = 0; i < len; i++) {
        // Quantifiers consume code points. A presentation selector still
        // counts as a separate scalar, even though it has no advance.
        u32 value = code_point(s + i);
        if (value > 65535) i++;
        int left = state->first, right = state->end;
        while (left < right) {
            int mid = (left + right) / 2;
            if (pattern->arcs[mid].high < value)
                left = mid + 1;
            else
                right = mid;
        }
        if (left == state->end || pattern->arcs[left].low > value) return 0;
        state = pattern->states + pattern->arcs[left].next;
    }
    return state->accept;
}
#endif
static int letter(int c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
}
static int valid_url(Text s) {
    if (!letter(*s)) return 0;
    while (*++s && *s != ':')
        if (!letter(*s) && !is_digit(*s) && *s != '+' && *s != '-' && *s != '.') return 0;
    if (!*s || !s[1]) return 0;
    while (*++s)
        if (*s <= ' ') return 0;
    return 1;
}
static int valid_address(Text s, int len) {
    int i = 0;
    for (; i < len && s[i] != '@'; ++i) {
        if (letter(s[i]) || is_digit(s[i])) continue;
        Text allowed = L".!#$%&'*+/=?^_"
                       L"`{|}~-";
        while (*allowed && *allowed != s[i])
            allowed++;
        if (!*allowed) return 0;
    }
    if (!i || i >= len - 1) return 0;
    int start = ++i;
    for (; i < len; i++) {
        if (s[i] == '.') {
            if (start == i || s[i - 1] == '-') return 0;
            start = i + 1;
        } else if (i - start >= 63 || (!letter(s[i]) && !is_digit(s[i]) && (s[i] != '-' || i == start)))
            return 0;
    }
    return start < i && s[i - 1] != '-';
}
static int address_errors(Field *f, Text s) {
    int errors = 0;
    for (;;) {
        int i = 0;
        while (s[i] && (!f->multiple || s[i] != ','))
            i++;
        int lo = 0, hi = i;
        if (f->multiple) {
            while (lo < hi && s[lo] <= ' ')
                lo++;
            while (hi > lo && s[hi - 1] <= ' ')
                hi--;
        }
        if (!valid_address(s + lo, hi - lo)) errors |= TYPE_MISMATCH;
#if USE_PATTERNS
        if (!matches_pattern(f->pattern, s + lo, hi - lo)) errors |= PATTERN_MISMATCH;
#endif
        if (!s[i]) break;
        s += i + 1;
    }
    return errors;
}
static int will_validate(Node *n) {
    return n->field.type && n->field.type != FIELD_HIDDEN && !n->disabled && !n->hidden && !n->field.readonly;
}
static int field_errors(Node *n) {
#if !USE_FIELDS
    return 0;
#else
    Field *f = &n->field;
    int t = f->type;
    if (!will_validate(n)) return 0;
    int errors = 0;
#if USE_CUSTOM_VALIDITY
    if (n->state->custom[0]) errors |= CUSTOM_ERROR;
#endif
    if (t == FIELD_RADIO) {
        if (f->checked) return errors;
        int required = 0;
        for (int i = 0; i < count; i++) {
            Node *other = nodes + i;
            if (other->field.type != FIELD_RADIO || !will_validate(other) || !in_group(n, other)) continue;
            if (other->field.checked) return errors;
            required |= other->field.required;
        }
        return errors | (required ? MISSING_VALUE : 0);
    }
    if (t == FIELD_CHECKBOX) return errors | (f->required && !f->checked ? MISSING_VALUE : 0);
    if (t == FIELD_SELECT)
        return errors |
               (f->required && (f->selected < 0 || (!f->numeric && !f->multiple && !*f->text)) ? MISSING_VALUE
                                                                                               : 0);
    Text s = n->model ? n->model : f->text;
    if (!s || !*s) return errors | (f->required ? MISSING_VALUE : 0);
    int len = length(s);
    if (len < f->min_length) errors |= TOO_SHORT;
    if (n->model && len > f->limit) errors |= TOO_LONG;
    if (f->numeric) {
        int value;
        if (!parse_int(s, &value) || f->step <= 0)
            errors |= BAD_INPUT;
        else {
            if (value < f->lo) errors |= RANGE_UNDERFLOW;
            if (value > f->hi) errors |= RANGE_OVERFLOW;
            int base = f->lo == -2147483647 ? 0 : f->lo;
            if (((long long)value - base) % f->step != 0) errors |= STEP_MISMATCH;
        }
    }
    if (t == FIELD_COLOR && parse_color(s) < 0) errors |= BAD_INPUT;
    if (t >= FIELD_DATE && t <= FIELD_WEEK) {
        if (!date_valid(s, t))
            errors |= BAD_INPUT;
        else {
            if (f->earliest && lex_compare(s, f->earliest) < 0) errors |= RANGE_UNDERFLOW;
            if (f->latest && lex_compare(s, f->latest) > 0) errors |= RANGE_OVERFLOW;
        }
    }
    if (t == FIELD_EMAIL) errors |= address_errors(f, s);
    if (t == FIELD_URL && !valid_url(s)) errors |= TYPE_MISMATCH;
#if USE_PATTERNS
    if (t != FIELD_EMAIL && !matches_pattern(f->pattern, s, len)) errors |= PATTERN_MISMATCH;
#endif
    return errors;
#endif
}
static int form_errors(int owner) {
    int errors = 0;
    for (int i = owner + 1; i < nodes[owner].end; i++)
        if (nodes[i].field.type && form_owner(nodes + i) == owner) errors |= field_errors(nodes + i);
    return errors;
}
static int field_valid(Node *n) {
    return field_errors(n) == 0;
}
static Text validation_message(int errors, int type, Control *state) {
#if USE_CUSTOM_VALIDITY
    if ((errors & CUSTOM_ERROR) && state) return state->custom;
#endif
    if (errors & MISSING_VALUE) {
        if (type == FIELD_RADIO || type == FIELD_SELECT) return L"Choose an option.";
        if (type == FIELD_CHECKBOX) return L"Check this box to continue.";
        if (type == FIELD_FILE) return L"Choose a file.";
        return L"Fill in this field.";
    }
    if (errors & BAD_INPUT) {
        if (type == FIELD_COLOR) return L"Enter a color like #42b883.";
        if (type >= FIELD_DATE && type <= FIELD_WEEK) return L"Choose a valid date or time.";
        return L"Enter a whole number.";
    }
    if (errors & TYPE_MISMATCH)
        return type == FIELD_EMAIL ? L"Enter a valid email address." : L"Enter a URL with a scheme.";
    if (errors & TOO_SHORT) return L"The value is too short.";
    if (errors & TOO_LONG) return L"The value is too long.";
    if (errors & PATTERN_MISMATCH) return L"Match the requested format.";
    if (errors & RANGE_UNDERFLOW) return L"The value is below the minimum.";
    if (errors & RANGE_OVERFLOW) return L"The value is above the maximum.";
    if (errors & STEP_MISMATCH) return L"Use a valid step.";
    return L"";
}

// Event dispatch temporarily rebuilds part of the tree and a label can
// precede its control. Reads use the last complete pass, keyed by identity.
#if USE_VALIDITY
typedef struct {
    u64 key;
    int errors, type, enabled;
    Control *state;
} Validation;
static Validation validity[MAX_NODES];
static int validity_count;
static Validation validity_of(u64 key) {
    if (key)
        for (int i = 0; i < validity_count; i++)
            if (validity[i].key == key) return validity[i];
    return (Validation){0};
}
static Text element_message(u64 key) {
    Validation entry = validity_of(key);
    return validation_message(entry.errors, entry.type, entry.state);
}
static int capture_validity(void) {
    int used_slots = 0, changed = 0;
    for (int i = 0; i < count; i++) {
        Node *n = nodes + i;
        if (!n->field.type && n->role != ROLE_FORM) continue;
        int errors = field_errors(n);
        if (n->role == ROLE_FORM) errors = form_errors(i);
        Validation *v = validity + used_slots++;
        int enabled = will_validate(n);
        if (v->key != n->key || v->errors != errors || v->enabled != enabled || v->type != n->field.type)
            changed = 1;
        *v = (Validation){n->key, errors, n->field.type, enabled, n->state};
    }
    changed |= validity_count != used_slots;
    validity_count = used_slots;
    return changed;
}
#endif
#if USE_CUSTOM_VALIDITY
static void set_custom_validity(u64 key, Text message) {
    if (!key) return;
    Control *state = state_for(key);
    if (length(message) >= COUNT(state->custom)) {
        check(0, L"Use up to 255 characters in validation messages");
        return;
    }
    copy(state->custom, message, COUNT(state->custom));
#if USE_VALIDITY
    for (int i = 0; i < validity_count; i++) {
        Validation *v = validity + i;
        if (v->key == key && v->enabled)
            v->errors = (v->errors & ~CUSTOM_ERROR) | (*message ? CUSTOM_ERROR : 0);
    }
#endif
}
#endif
