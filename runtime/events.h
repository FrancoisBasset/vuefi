#pragma once
static int pointer_x = -1, pointer_y = -1;
static int keyboard_mode, forced_blur;
static int down_button;
static u64 drag_key, last_click;
static u64 focus_key;
static int lookup(u64 key) {
    if (key)
        for (int i = 0; i < count && i < MAX_NODES; i++)
            if (nodes[i].key == key) return i;
    return -1;
}
static int by_id(Text id) {
    if (id)
        for (int i = 0; i < count && i < MAX_NODES; i++)
            if (equal(id, nodes[i].id)) return i;
    return -1;
}
static int ancestor(int i, int role) {
    for (; i >= 0; i = nodes[i].parent)
        if (nodes[i].role == role) return i;
    return -1;
}
static int in_dialog(int i) {
    return root_modal < 0 || (i >= root_modal && i < nodes[root_modal].end);
}
static int can_focus(int i) {
    return !fault && i >= 0 && i < count && in_dialog(i) && nodes[i].interactive;
}
static int element_focused(u64 key) {
    return key && focus_key == key;
}
static void set_focus(int i) {
    focus = i;
    focus_key = i >= 0 ? nodes[i].key : 0;
}
static void reveal(int i) {
    if (i < 0 || i >= count) return;
    Node *n = nodes + i;
#if USE_SCROLLING
    for (int k = n->viewport; k >= 0; k = nodes[k].viewport) {
        Node *port = nodes + k;
        int dy = n->y < port->y ? n->y - port->y : max_i(0, n->y + n->h - port->y - port->h);
        if (scroll_by(port, dy)) return;
    }
    if (n->fixed) return;
#endif
    if (n->y < scroll + 6) scroll = max_i(0, n->y - 6);
    if (n->y + n->h > scroll + sys.height - 6) scroll = n->y + n->h + 6 - sys.height;
    scroll = clamp(scroll, 0, content_height - sys.height);
}
// Commands from handlers run after the next stable tree. A click can
// replace its own subtree, so queue identities, never transient indices.
typedef struct {
    u64 key;
    int kind;
} Request;
static Request requests[32];
static int requested;
static void request_action(u64 key, int kind) {
    if (requested >= COUNT(requests)) {
        check(0, L"Too many element actions");
        return;
    }
    requests[requested++] = (Request){key, kind};
}
static void frame(int action) {
    used = count = next_string = choice_count = 0;
    root_modal = -1;
    if (action < 0) {
        generation++;
#if USE_MOTION
        motion_dirty = 0;
#endif
#if USE_MEDIA
        media_begin();
#endif
    }
    app_view(action);
}
static void dispatch(int id, int kind) {
    event_receiver = nodes[id].key;
    event_kind = kind;
    frame(id);
    event_receiver = 0;
    event_kind = EV_CLICK;
}
static int relative_pointer(Node *n, int *x, int *y) {
    *x = pointer_x;
    *y = pointer_y;
#if USE_COMPOSITE
    double px = pointer_x + 0.5, py = pointer_y + 0.5;
    if (!local_coordinates(n, &px, &py)) return 0;
    *x = (int)px;
    *y = (int)py;
#endif
    return 1;
}
static int under_pointer(Node *n) {
    int x, y;
    return !n->hidden && !n->s.invisible && !n->s.inert && relative_pointer(n, &x, &y) && x >= n->clip_left &&
           x < n->clip_right && y >= n->clip_top && y < n->clip_bottom && x >= n->x && x < n->x + n->w &&
           y + scroll >= n->y && y + scroll < n->y + n->h && inside_region(n, x, y + scroll);
}
static int pointed(void) {
    if (fault || pointer_x < 0 || pointer_y < 0) return -1;
    for (int j = paint_count - 1; j >= 0; j--) {
        int i = paint_order[j];
        if (in_dialog(i) && under_pointer(nodes + i)) return i;
    }
    return -1;
}
#include "states.h"
static int hit_test(void) {
    if (fault || pointer_x < 0 || pointer_y < 0) return -1;
#if USE_MEDIA
    if (fullscreen) return fullscreen->node;
#endif
    for (int k = paint_count - 1; k >= 0; --k) {
        int i = paint_order[k];
        Node *n = &nodes[i];
        if (!in_dialog(i) || n->hidden || n->disabled) continue;
        if (!n->interactive && !n->listeners && !n->title) continue;
        if (under_pointer(n)) {
            if (n->region) {
                // First matching area wins when shapes overlap.
                for (int j = n->parent + 1; j < i; j++) {
                    Node *r = nodes + j;
                    if (r->region && !r->disabled && (r->interactive || r->listeners || r->title) &&
                        under_pointer(r))
                        return j;
                }
            }
            return i;
        }
    }
    return -1;
}
enum { ARROW, HAND, I_BEAM };
static int cursor_kind(void) {
    int id = pointed();
    if (id >= 0 && nodes[id].s.cursor) return nodes[id].s.cursor - 1;
    return !can_focus(hover)                                              ? ARROW
           : nodes[hover].model && nodes[hover].field.type != FIELD_COLOR ? I_BEAM
                                                                          : HAND;
}
static void render_tree(void) {
#if HAS_DYNAMIC
    int rounds = 0;
    do {
        check(++rounds <= 16, L"Dynamic component cycle");
#endif
        if (fault) return;
#if HAS_WATCHERS
        for (int pass = 0; !fault && app_watch(); ++pass)
            check(pass < 15, L"Reactive update cycle");
        if (fault) return;
#endif
        frame(-1);
#if HAS_DYNAMIC
    } while (!fault && app_sync());
#endif
}
static void refresh_tree(void) {
    render_tree();
#if USE_MOTION
    while (!fault && signal_index < signal_count) {
        int k = signal_index++;
        int id = lookup(signals[k].key);
        if (id >= 0) {
            ev.target = nodes[id].key;
            dispatch(id, signals[k].kind);
            if (!fault) render_tree();
        }
    }
    signal_index = signal_count = 0;
#endif
#if USE_MEDIA
    int id, kind, limit = 0;
    while (!fault && media_signal(&id, &kind)) {
        if (++limit > 128) {
            check(0, L"Repeated media event");
            break;
        }
        dispatch(id, kind);
        if (!fault) render_tree();
    }
#endif
    if (fault) return;
    arrange();
    if (root_modal >= 0) {
        Node *n = nodes + root_modal;
        measure(root_modal);
        n->w = min_i(sys.width, width_of(n, sys.width, max_i(288, n->w)));
        n->h = min_i(sys.height, height_of(n, sys.height, n->h));
        size_children(root_modal, 0);
        place(root_modal, max_i(0, (sys.width - n->w) / 2), scroll + max_i(0, (sys.height - n->h) / 2));
    } else if (modal_key)
        modal_key = 0;
    int next = lookup(focus_key);
    if (!can_focus(next)) {
        next = -1;
        if (!forced_blur)
            for (int i = 0; i < count; i++) {
                if (!can_focus(i) || nodes[i].tab_index < 0 || nodes[i].role == ROLE_LABEL) continue;
                if (nodes[i].autofocus) {
                    next = i;
                    reveal(i);
                    break;
                }
                if (next < 0 && nodes[i].y >= scroll && nodes[i].y < scroll + sys.height) next = i;
            }
    }
    set_focus(next);
    if (popup.type && !can_focus(lookup(popup.key))) popup.type = POP_NONE;
    hover = hit_test();
}
static void describe_event(Node *target) {
    Field *f = &target->field;
    ev.target = target->key;
    ev.checked = f->checked;
    ev.number = f->number ? *f->number : f->amount;
    ev.index = f->selected;
    int px, py;
    relative_pointer(target, &px, &py);
    ev.local_x = px - target->x;
    ev.local_y = py + scroll - target->y;
    Text value = target->value ? target->value : target->model ? target->model : f->text;
    copy(ev.value, value ? value : L"", TEXT_CAP);
    copy(ev.id, target->id ? target->id : L"", TEXT_CAP);
    copy(ev.name, target->name ? target->name : L"", TEXT_CAP);
}
static int fire(int id, int kind) {
    ev.handled = ev.prevent = ev.stop = 0;
    if (id < 0 || id >= count || fault) return 0;
    u64 route[44];
    int size = 0;
    for (int i = id; i >= 0 && size < COUNT(route); i = nodes[i].parent) {
        if (nodes[i].listeners & LISTEN(kind)) route[size++] = nodes[i].key;
        if (nodes[i].role == ROLE_FRAME || kind == EV_BLUR || kind == EV_FOCUS || kind == EV_MOUSEENTER ||
            kind == EV_MOUSELEAVE || kind == EV_POINTERENTER || kind == EV_POINTERLEAVE || kind == EV_INVALID)
            break;
    }
    if (!size) return 0;
    describe_event(nodes + id);
    for (int j = 0; j < size && !ev.stop && !fault; j++) {
        int i = lookup(route[j]);
        if (i < 0) continue;
        copy(ev.receiver_id, nodes[i].id ? nodes[i].id : L"", TEXT_CAP);
        copy(ev.receiver_name, nodes[i].name ? nodes[i].name : L"", TEXT_CAP);
        dispatch(i, kind);
        refresh_tree();
    }
    return ev.handled;
}
static void changed_field(u64 key, int change) {
    refresh_tree();
    fire(lookup(key), EV_INPUT);
    if (change) fire(lookup(key), EV_CHANGE);
}
static void finish_edit(int id) {
    if (id < 0 || id >= count || !nodes[id].model) return;
    Node *n = nodes + id;
    u64 key = n->key;
    commit_edit(n);
    if (n->state->changed) {
        n->state->changed = 0;
        refresh_tree();
        fire(lookup(key), EV_CHANGE);
    }
}
static void change_focus(int id) {
    u64 key = id >= 0 && id < count ? nodes[id].key : 0;
    if (key == focus_key) return;
    u64 old = focus_key;
    finish_edit(focus);
    fire(lookup(old), EV_BLUR);
    id = lookup(key);
    forced_blur = !key;
    set_focus(can_focus(id) ? id : -1);
    if (focus >= 0) {
        if (keyboard_mode) reveal(focus);
        fire(focus, EV_FOCUS);
    }
}
static void move_focus(int direction) {
    // Positive tabindex precedes ordinary document order. Negative indices
    // remain addressable by a label or a programmatic focus command.
    int ids[MAX_NODES], n = 0;
    for (int i = 0; i < count && !fault; i++) {
        if (!can_focus(i) || nodes[i].role == ROLE_LABEL || nodes[i].tab_index < 0) continue;
        int j = n++;
        if (nodes[i].tab_index)
            while (j && (!nodes[ids[j - 1]].tab_index || nodes[ids[j - 1]].tab_index > nodes[i].tab_index)) {
                ids[j] = ids[j - 1];
                j--;
            }
        ids[j] = i;
    }
    if (!n) return;
    int pos = direction > 0 ? -1 : 0;
    for (int j = 0; j < n; j++)
        if (ids[j] == focus) pos = j;
    change_focus(ids[(pos + n + direction) % n]);
    reveal(focus);
}
static void form_action(int id, int reset) {
    int form = ancestor(id, ROLE_FORM);
    if (form < 0 || fault) return;
    u64 key = nodes[form].key;
    finish_edit(focus);
    form = lookup(key);
    if (form < 0) return;
    if (reset) {
        fire(form, EV_RESET);
        if (ev.prevent) return;
        form = lookup(key);
        if (form < 0) return;
        for (int i = form + 1; i < nodes[form].end; i++)
            reset_field(nodes + i);
        refresh_tree();
        return;
    }
    if (!nodes[form].skip_validation)
        for (int i = form + 1; i < nodes[form].end; i++) {
            if (!field_valid(nodes + i)) {
                nodes[i].state->invalid = 1;
                u64 invalid = nodes[i].key;
                change_focus(i);
                reveal(focus);
                fire(lookup(invalid), EV_INVALID);
                return;
            }
        }
    fire(form, EV_SUBMIT);
}
static int popup_key(int k) {
    int i = lookup(popup.key);
    if (!can_focus(i)) {
        popup.type = 0;
        return 0;
    }
    Node *n = nodes + i;
    if (k == KEY_ESCAPE || k == KEY_TAB) {
        popup.type = 0;
        return k != KEY_TAB;
    }
    if (k == KEY_ENTER || k == KEY_SPACE) {
        if (pick_popup(n)) changed_field(n->key, 1);
    } else if (popup.type == POP_DATE && (k == KEY_PAGE_UP || k == KEY_PAGE_DOWN)) {
        calendar_page(k == KEY_PAGE_UP ? -1 : 1);
    } else if (k == KEY_UP || k == KEY_DOWN)
        popup_next(n, k == KEY_UP ? -popup.cols : popup.cols);
    else if (k == KEY_LEFT || k == KEY_RIGHT)
        popup_next(n, k == KEY_LEFT ? -1 : 1);
    else if (k == KEY_HOME || k == KEY_END)
        popup.at = k == KEY_HOME ? 0 : popup.total - 1;
    else if (k >= 32 && k <= 255 && popup.type == POP_OPTIONS) {
        for (int j = 1; j <= popup.total; j++) {
            int index = (popup.at + j) % popup.total;
            if (!popup_disabled(n, index) && (choices[n->field.first + index].label[0] | 32) == (k | 32)) {
                popup.at = index;
                break;
            }
        }
    }
    return 1;
}
static void position_caret(Node *n) {
    if (!n->model) return;
    int dx = pointer_x - n->x - n->s.px;
    int line = 0;
    if (n->field.type == FIELD_TEXTAREA)
        line = max_i(0, (pointer_y + scroll - n->y - n->s.py) / max_i(1, line_height(n)));
    Text str = n->model;
    int len = length(str), start = 0;
    for (int k = 0; k < line; k++) {
        start += next_line(n, str + start, n->w - pad_x(&n->s));
        if (start >= len) break;
        if (str[start] == '\n') start++;
    }
    int i = start;
    while (i < len && str[i] != '\n') {
        int width = glyph(n->font, str[i])->advance + n->s.spacing;
        if (dx < width / 2) break;
        dx -= width;
        ++i;
    }
    n->state->caret = i;
    n->state->all = 0;
}
static void set_slider(Node *n, int x) {
    Field *f = &n->field;
    int w = max_i(1, n->w - 14);
    int position = clamp(x - n->x - 7, 0, w);
    int value = (int)(f->lo + (((long long)f->hi - f->lo) * position + w / 2) / w);
    if (set_amount(n, value)) changed_field(n->key, 1);
}
static void activate(int id, int mouse) {
    if (!can_focus(id)) return;
    Node *n = nodes + id;
    u64 key = n->key;
    if (n->role == ROLE_LABEL) {
        int selected = by_id(n->target);
        if (selected < 0)
            for (int j = id + 1; j < n->end; j++)
                if (nodes[j].kind == INPUT) {
                    selected = j;
                    break;
                }
        if (can_focus(selected) && nodes[selected].kind == INPUT)
            request_action(nodes[selected].key, ACT_CLICK);
        fire(id, EV_CLICK);
        return;
    }
    change_focus(id);
    id = lookup(key);
    if (!can_focus(id)) return;
    n = nodes + id;
    int type = n->field.type, role = n->role;
    fire(id, EV_CLICK);
    if (ev.prevent) return;
    id = lookup(key);
    if (!can_focus(id)) return;
    n = nodes + id;
#if USE_MEDIA
    if (n->player) {
        media_click(n, pointer_x, pointer_y);
        return;
    }
#endif
    if (role == ROLE_LINK) {
#if USE_STORAGE
        if (n->value) {
            launch(n->value);
            return;
        }
#endif
        int dest = n->target && *n->target ? by_id(n->target) : 0;
        if (dest >= 0 && !nodes[dest].hidden) {
            scroll = clamp(nodes[dest].y, 0, content_height - sys.height);
            for (int j = dest; j < nodes[dest].end; j++)
                if (can_focus(j)) {
                    change_focus(j);
                    break;
                }
            fire(0, EV_SCROLL);
        } else
            check(0, L"Link target not found");
        return;
    }
    if (role == ROLE_SUMMARY) {
        int details = ancestor(id, ROLE_DETAILS);
        if (details >= 0) {
            nodes[details].state->open = !nodes[details].state->open;
            fire(details, EV_TOGGLE);
        }
    }
    if (role == ROLE_SUBMIT || role == ROLE_RESET) form_action(id, role == ROLE_RESET);
    if (!type || n->field.readonly) return;
    int right = mouse && pointer_x >= n->x + n->w - 22;
    if (type == FIELD_CHECKBOX || type == FIELD_RADIO) {
        toggle_choice(n);
        changed_field(key, 1);
    } else if (type == FIELD_SELECT || type == FIELD_FILE || type == FIELD_COLOR ||
               ((n->field.choices || type == FIELD_DATE || type == FIELD_MONTH ||
                 type == FIELD_DATETIME_LOCAL) &&
                right))
        show_popup(n);
    else if (type == FIELD_RANGE && mouse)
        set_slider(n, pointer_x);
    else if (type == FIELD_NUMBER && right) {
        if (change_digit(n, pointer_y + scroll < n->y + n->h / 2 ? 1 : -1)) changed_field(key, 1);
    } else if (type == FIELD_SEARCH && right) {
        n->field.text[0] = 0;
        n->state->caret = 0;
        changed_field(key, 1);
    } else if (mouse)
        position_caret(n);
}
static void apply_request(Request action) {
    int id = lookup(action.key);
    if (id < 0) return;
    Node *n = nodes + id;
    switch (action.kind) {
    case ACT_SCROLL:
        reveal(id);
        break;
    case ACT_FOCUS:
        if (can_focus(id)) {
            change_focus(id);
            reveal(focus);
        }
        break;
    case ACT_BLUR:
        if (focus == id) change_focus(-1);
        break;
    case ACT_CLICK:
        activate(id, 0);
        break;
    case ACT_SUBMIT:
    case ACT_RESET:
        form_action(id, action.kind == ACT_RESET);
        break;
    case ACT_SELECT:
        if (n->model) {
            change_focus(id);
            n->state->all = 1;
            fire(id, EV_SELECT);
        }
        break;
    case ACT_SHOW:
    case ACT_MODAL:
    case ACT_CLOSE: {
        if (!n->state || (n->role != ROLE_DIALOG && n->role != ROLE_DETAILS)) break;
        int open = action.kind != ACT_CLOSE;
        if (action.kind == ACT_MODAL) {
            restore_focus_key = focus_key;
            modal_key = n->key;
            forced_blur = 0;
        }
        n->state->open = open;
        if (!open && modal_key == n->key) {
            modal_key = 0;
            focus_key = restore_focus_key;
            restore_focus_key = 0;
        }
        fire(id, n->role == ROLE_DETAILS ? EV_TOGGLE : !open ? EV_CLOSE : EV_TOGGLE);
        break;
    }
    }
}
static void redraw(void) {
    refresh_tree();
    for (int i = 0; !fault && i < requested; i++) {
        apply_request(requests[i]);
        refresh_tree();
    }
    requested = 0;
#if USE_PSEUDO
    // A hover rule can move its own target. Bound restyling even then.
    if (css_capture()) refresh_tree();
#endif
    hover = hit_test();
    paint();
}
static void start_app(void) {
    app_init();
#if HAS_MOUNT
    refresh_tree();
    if (!fault) app_mount();
#endif
    redraw();
}
static int animate(int ms) {
    if (ms <= 0 || fault) return 0;
    int changed = 0;
#if USE_ANIMATION
    elapsed_time = (int)(((u32)elapsed_time + ms) & 0x7fffffffu);
    changed = app_frame(ms) || USE_ELAPSED;
#if USE_MOTION
    changed |= motion_dirty;
#endif
#endif
#if USE_MEDIA
    changed |= media_step(ms);
#endif
    if (changed || fault) redraw();
    return changed || fault;
}
static Text key_name(int key) {
    switch (key) {
    case KEY_UP:
        return L"ArrowUp";
    case KEY_DOWN:
        return L"ArrowDown";
    case KEY_LEFT:
        return L"ArrowLeft";
    case KEY_RIGHT:
        return L"ArrowRight";
    case KEY_BACKSPACE:
        return L"Backspace";
    case KEY_TAB:
        return L"Tab";
    case KEY_ESCAPE:
        return L"Escape";
    case KEY_ENTER:
        return L"Enter";
    case KEY_HOME:
        return L"Home";
    case KEY_END:
        return L"End";
    case KEY_PAGE_UP:
        return L"PageUp";
    case KEY_PAGE_DOWN:
        return L"PageDown";
    case KEY_DELETE:
        return L"Delete";
    case KEY_INSERT:
        return L"Insert";
    }
    return L"";
}
static int key_field(int key) {
    if (!can_focus(focus)) return 0;
    Node *n = nodes + focus;
    Field *f = &n->field;
    u64 key_id = n->key;
    if (!f->readonly && (key == KEY_UP || key == KEY_DOWN) &&
        (f->type == FIELD_TIME || f->type == FIELD_WEEK ||
         (f->type == FIELD_DATETIME_LOCAL && n->state->caret > 10))) {
        step_clock(n, key == KEY_UP ? 1 : -1);
        changed_field(key_id, 1);
        return 1;
    }
    if (f->type == FIELD_RANGE || f->type == FIELD_NUMBER) {
        if (!f->readonly && (key == KEY_UP || key == KEY_DOWN ||
                             (f->type == FIELD_RANGE && (key == KEY_LEFT || key == KEY_RIGHT)))) {
            if (change_digit(n, key == KEY_UP || key == KEY_RIGHT ? 1 : -1)) changed_field(key_id, 1);
            return 1;
        }
        if (f->type == FIELD_RANGE && (key == KEY_HOME || key == KEY_END)) {
            if (set_amount(n, key == KEY_HOME ? f->lo : f->hi)) changed_field(key_id, 1);
            return 1;
        }
    }
    if (f->type == FIELD_SELECT && (key == KEY_UP || key == KEY_DOWN) && f->choices && !f->multiple) {
        int next = f->selected;
        for (int i = 0; i < f->choices; i++) {
            next = (next + f->choices + (key == KEY_UP ? -1 : 1)) % f->choices;
            if (!choices[f->first + next].disabled) {
                select_option(n, next);
                changed_field(key_id, 1);
                break;
            }
        }
        return 1;
    }
    if (!f->readonly && ((f->choices && key == KEY_DOWN) ||
                         (key == KEY_ENTER && (f->type == FIELD_COLOR || f->type == FIELD_DATE ||
                                               f->type == FIELD_MONTH || f->type == FIELD_DATETIME_LOCAL)))) {
        show_popup(n);
        return 1;
    }
    if (n->model) {
        int edit = edit_key(n, key);
        if (edit == 2) changed_field(key_id, 0);
        if (edit) return 1;
        if (key == KEY_ENTER) {
            finish_edit(focus);
            form_action(lookup(key_id), 0);
            return 1;
        }
    }
    return 0;
}
static void keyboard(int key) {
    if (fault) {
        if (key == KEY_ESCAPE) sys.exit_requested = 1;
        return;
    }
    keyboard_mode = 1;
    ev.keycode = key;
    if (key >= 32 && key < 65536) {
        ev.key[0] = (u16)key;
        ev.key[1] = 0;
    } else if (key >= KEY_F1 && key < KEY_F1 + 12) {
        ev.key[0] = 'F';
        int_string(ev.key + 1, key - KEY_F1 + 1);
    } else
        copy(ev.key, key_name(key), COUNT(ev.key));
    if (popup.type && popup_key(key)) {
        redraw();
        return;
    }
    int id = can_focus(focus) ? focus : 0;
    u64 receiver = count ? nodes[id].key : 0;
    int handled = fire(id, EV_KEYDOWN) && ev.prevent;
    if (!handled && key >= 32 && key <= 65535) handled = fire(lookup(receiver), EV_KEYPRESS) && ev.prevent;
    if (!handled && key == KEY_ESCAPE && root_modal >= 0) {
        u64 dialog = modal_key;
        fire(root_modal, EV_CANCEL);
        if (!ev.prevent) request_action(dialog, ACT_CLOSE);
        handled = 1;
    }
#if USE_MEDIA
    if (!handled && fullscreen && key == KEY_ESCAPE) {
        media_command(fullscreen, MEDIA_INLINE, 0);
        handled = 1;
    }
    Player *active = fullscreen ? fullscreen : can_focus(focus) ? nodes[focus].player : 0;
    if (!handled && active) handled = media_key(active, key);
#endif
    if (!handled && !fault && !key_field(key)) {
        if (key == KEY_ESCAPE)
            sys.exit_requested = 1;
        else if (key == KEY_TAB || key == KEY_DOWN || key == KEY_RIGHT)
            move_focus(1);
        else if (key == KEY_UP || key == KEY_LEFT)
            move_focus(-1);
        else if (key == KEY_ENTER || key == KEY_SPACE)
            activate(focus, 0);
        else if (key == KEY_PAGE_UP || key == KEY_PAGE_DOWN || key == KEY_HOME || key == KEY_END) {
            int pos = key == KEY_HOME  ? 0
                      : key == KEY_END ? content_height
                                       : scroll + (key == KEY_PAGE_UP ? -1 : 1) * sys.height * 3 / 4;
            scroll = clamp(pos, 0, content_height - sys.height);
            fire(0, EV_SCROLL);
        }
    }
    fire(lookup(receiver), EV_KEYUP);
    redraw();
}
static int hover_feedback(int i) {
    return i >= 0 && i < count && !fault && (nodes[i].title || nodes[i].s.hover_bg != TRANSPARENT);
}
static int popup_pointer(int x, int y, int pressed, int wheel) {
    int i = lookup(popup.key);
    if (i < 0) {
        popup.type = POP_NONE;
        return 0;
    }
    Node *n = nodes + i;
    if (wheel) {
        popup_next(n, wheel > 0 ? -1 : 1);
        return 1;
    }
    if (x < popup.x || x >= popup.x + popup.w || y < popup.y || y >= popup.y + popup.h) {
        if (pressed) popup.type = POP_NONE;
        return 1;
    }
    if (popup.type == POP_DATE) {
        y -= 28;
        if (y < popup.y) {
            if (pressed) calendar_page(x < popup.x + popup.w / 2 ? -1 : 1);
            return 1;
        }
    }
    int column = clamp((x - popup.x - 2) * popup.cols / max_i(1, popup.w - 4), 0, popup.cols - 1);
    int index = (popup.top + (y - popup.y - 2) / 28) * popup.cols + column - popup.offset;
    if (index >= 0 && index < popup.total && !popup_disabled(n, index)) {
        popup.at = index;
        if (pressed && pick_popup(n)) changed_field(popup.key, 1);
    }
    return 1;
}

static unsigned elapsed_click;
static void event_timer(int delta) {
    if (elapsed_click < 1000) elapsed_click += delta;
}
static int fire_pair(u64 key, int a, int b) {
    int changed = fire(lookup(key), a);
    changed |= fire(lookup(key), b);
    return changed;
}
// The original preview ABI sends 1 for a click. A held report is 2. A
// release after a real press generates pointerup/mouseup just once.
static int pointer_event(int x, int y, int pressed, int wheel) {
    if (fault) return 0;
    keyboard_mode = 0;
    int previous = hover, top = scroll, moved = pointer_x != x || pointer_y != y;
    ev.x = pointer_x = x;
    ev.y = pointer_y = y;
    ev.delta = -wheel;
    ev.button = pressed == 3 ? 2 : 0;
    if (popup.type && popup_pointer(x, y, pressed == 1, wheel)) {
        redraw();
        return 1;
    }
    hover = hit_test();
    u64 old = previous >= 0 && previous < count ? nodes[previous].key : 0;
    u64 key = hover >= 0 ? nodes[hover].key : 0;
    int changed = previous != hover && (hover_feedback(previous) || hover_feedback(hover));
    if (old != key) {
        if (old) {
            changed |= fire_pair(old, EV_MOUSELEAVE, EV_POINTERLEAVE);
            changed |= fire(lookup(old), EV_MOUSEOUT);
        }
        if (key) {
            changed |= fire_pair(key, EV_MOUSEENTER, EV_POINTERENTER);
            changed |= fire(lookup(key), EV_MOUSEOVER);
        }
    }
    if (moved && key) changed |= fire_pair(key, EV_MOUSEMOVE, EV_POINTERMOVE);
    if (wheel) {
        changed |= fire(key ? lookup(key) : 0, EV_WHEEL);
        if (!ev.prevent) {
            int delta = -clamp(wheel, -16, 16) * 48;
#if USE_SCROLLING
            for (int k = pointed(); k >= 0; k = nodes[k].parent) {
                if (scroll_by(nodes + k, delta)) {
                    fire(k, EV_SCROLL);
                    changed = 1;
                    delta = 0;
                    break;
                }
            }
#endif
            scroll = clamp(scroll + delta, 0, content_height - sys.height);
        }
        if (scroll != top) {
            fire(0, EV_SCROLL);
            changed = 1;
        }
    }
    if (pressed == 1) {
        down_button = 1;
        drag_key = key;
        if (key) {
            changed |= fire_pair(key, EV_MOUSEDOWN, EV_POINTERDOWN);
            int i = lookup(key);
            if (can_focus(i)) {
                activate(i, 1);
                changed = 1;
                if (last_click == key && elapsed_click <= 360) {
                    fire(lookup(key), EV_DBLCLICK);
                    last_click = 0;
                } else
                    last_click = key;
                elapsed_click = 0;
            }
        }
    } else if (pressed == 3) {
        if (key) changed |= fire(lookup(key), EV_CONTEXTMENU);
    } else if (pressed == 2) {
        int id = lookup(drag_key);
        if (can_focus(id) && nodes[id].field.type == FIELD_RANGE) {
            set_slider(nodes + id, x);
            changed = 1;
        }
    } else if (down_button) {
        changed |= fire_pair(drag_key, EV_MOUSEUP, EV_POINTERUP);
        down_button = 0;
        drag_key = 0;
    }
#if USE_PSEUDO
    changed |= css_pointer != pointed() || css_capture();
#endif
    if (changed || fault || requested) {
        redraw();
        return 1;
    }
    return 0;
}
