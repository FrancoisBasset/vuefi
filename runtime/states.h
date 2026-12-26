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
    CSS_OPEN = 4096
};
typedef struct {
    u64 key;
    int flags, index;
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
static int css_index(Node *n) {
    return css_previous(n).index;
}
static int css_pointer;
static int css_capture(void) {
    if (fault || count > MAX_NODES) return 0;
    int changed = css_total != count;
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
        if (!field_valid(n)) flags |= CSS_INVALID;
        if (n->state && n->state->open) flags |= CSS_OPEN;
        int index = 1;
        if (n->parent >= 0) {
            Node *p = nodes + n->parent;
            for (int j = n->parent + 1; j < i; j = nodes[j].end)
                index++;
            if (index == 1) flags |= CSS_FIRST_CHILD;
            if (n->end >= p->end) {
                flags |= CSS_LAST_CHILD;
                if (index == 1) flags |= CSS_ONLY_CHILD;
            }
        }
        CssState old = css_state[i];
        if (old.key != n->key || old.flags != flags || old.index != index) changed = 1;
        css_state[i] = (CssState){n->key, flags, index};
    }
    css_total = count;
    return changed;
}
#endif
