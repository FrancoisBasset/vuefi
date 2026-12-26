#pragma once
#if USE_PSEUDO
// Structural selectors and focus are evaluated on a completed tree. Match
// by identity on the next pass so a v-if sibling cannot transfer its style.
enum {
    CSS_HOVER = 1,
    CSS_ACTIVE = 2,
    CSS_FOCUS = 4,
    CSS_FOCUS_VISIBLE = 8,
    CSS_FOCUS_WITHIN = 16,
    CSS_CHECKED = 32,
    CSS_INVALID = 64,
    CSS_REQUIRED = 128,
    CSS_READ_ONLY = 256,
    CSS_FIRST_CHILD = 512,
    CSS_LAST_CHILD = 1024,
    CSS_ONLY_CHILD = 2048,
    CSS_OPEN = 4096,
    CSS_FIRST_OF_TYPE = 8192,
    CSS_LAST_OF_TYPE = 16384,
    CSS_ONLY_OF_TYPE = 32768,
    CSS_EMPTY = 65536,
    CSS_VALID = 131072
};
typedef struct {
    u64 key;
    int flags;
#if USE_STRUCTURAL
    int index, total, type_index, type_total;
#endif
} CssState;
static CssState css_state[MAX_NODES];
static int css_total;
static CssState css_previous(Node *n) {
    int i = (int)(n - nodes);
    if (i < css_total && css_state[i].key == n->key) return css_state[i];
    for (int j = 0; j < css_total; j++)
        if (css_state[j].key == n->key) return css_state[j];
    return (CssState){0};
}
static int css_match(Node *n, int bit) {
    return css_previous(n).flags & bit;
}
#if USE_STRUCTURAL
// Count and index all direct children in two scans per parent. Anonymous
// text runs take part in painting but never consume a CSS child index.
static int css_positions(void) {
    static int totals[CSS_TYPES], seen[CSS_TYPES];
    int changed = 0;
    for (int i = 0; i < count; i++) {
        int total = 0, index = 0;
        for (int j = i + 1; j < nodes[i].end; j = nodes[j].end) {
            int tag = nodes[j].css_type;
            if (!tag) continue;
            total++;
            totals[tag]++;
        }
        for (int j = i + 1; j < nodes[i].end; j = nodes[j].end) {
            int tag = nodes[j].css_type;
            if (!tag) continue;
            CssState *s = css_state + j;
            int k = ++seen[tag], n = totals[tag];
            index++;
            if (s->index != index || s->total != total || s->type_index != k || s->type_total != n)
                changed = 1;
            s->index = index;
            s->total = total;
            s->type_index = k;
            s->type_total = n;
            if (k == n) seen[tag] = totals[tag] = 0;
        }
    }
    return changed;
}
static int css_nth(Node *n, int step, int offset, int reverse, int same_type) {
    CssState previous = css_previous(n);
    int index = same_type ? previous.type_index : previous.index;
    if (!index) return 0;
    if (reverse) index = (same_type ? previous.type_total : previous.total) + 1 - index;
    if (!step) return index == offset;
    return (index - offset) % step == 0 && (index - offset) / step >= 0;
}
#endif
static int css_pointer;
static int css_capture(void) {
    if (fault || count > MAX_NODES) return 0;
    int changed = css_total != count;
#if USE_STRUCTURAL
    changed |= css_positions();
#endif
    int active = down_button ? lookup(drag_key) : -1;
    css_pointer = pointed();
    for (int i = 0; i < count; i++) {
        Node *n = nodes + i;
        int flags = 0;
        if (css_pointer >= i && css_pointer < n->end) {
            flags |= CSS_HOVER;
            if (down_button && (active < 0 || (active >= i && active < n->end))) flags |= CSS_ACTIVE;
        }
        if (focus == i) flags |= CSS_FOCUS | (keyboard_mode ? CSS_FOCUS_VISIBLE : 0);
        if (focus >= i && focus < n->end) flags |= CSS_FOCUS_WITHIN;
        if (n->field.checked) flags |= CSS_CHECKED;
        if (n->field.required) flags |= CSS_REQUIRED;
        if (n->field.readonly) flags |= CSS_READ_ONLY;
        if (will_validate(n)) flags |= field_valid(n) ? CSS_VALID : CSS_INVALID;
        if (n->role == ROLE_FORM) flags |= form_errors(i) ? CSS_INVALID : CSS_VALID;
        if (n->state && n->state->open) flags |= CSS_OPEN;
        if (n->end == i + 1 && (!n->font || !pool[n->start] || n->kind == INPUT)) flags |= CSS_EMPTY;
        CssState *s = css_state + i;
#if USE_STRUCTURAL
        if (n->parent >= 0 && n->css_type) {
            if (s->index == 1) flags |= CSS_FIRST_CHILD;
            if (s->index == s->total) flags |= CSS_LAST_CHILD;
            if (s->total == 1) flags |= CSS_ONLY_CHILD;
            if (s->type_index == 1) flags |= CSS_FIRST_OF_TYPE;
            if (s->type_index == s->type_total) flags |= CSS_LAST_OF_TYPE;
            if (s->type_total == 1) flags |= CSS_ONLY_OF_TYPE;
        } else
            s->index = s->total = s->type_index = s->type_total = 0;
#endif
        if (s->key != n->key || s->flags != flags) changed = 1;
        s->key = n->key;
        s->flags = flags;
    }
    css_total = count;
    return changed;
}
#endif
