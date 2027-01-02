#pragma once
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
    if (f->type == FIELD_RADIO && (key == KEY_LEFT || key == KEY_UP || key == KEY_RIGHT || key == KEY_DOWN)) {
        int step = (key == KEY_LEFT || key == KEY_UP) ? -1 : 1;
        int next = focus;
        for (int i = 1; i < count; i++) {
            next = (next + count + step) % count;
            Node *other = nodes + next;
            if (other->field.type != FIELD_RADIO || !can_focus(next) || !in_group(n, other)) continue;
            activate(next, 0);
            return 1;
        }
        return 0;
    }
#if USE_LISTBOX
    if (f->rows > 1) {
        int result = list_key(n, key, ev.modifiers & MOD_SHIFT);
        if (result > 0) changed_field(key_id, 1);
        return result >= 0;
    }
#endif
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
                         (key == KEY_ENTER && (f->type == FIELD_COLOR || f->type == FIELD_WEEK ||
                                               f->type == FIELD_TIME || f->type == FIELD_DATE ||
                                               f->type == FIELD_MONTH || f->type == FIELD_DATETIME_LOCAL)))) {
        show_popup(n);
        return 1;
    }
    if (n->model) {
        int ctrl = ev.modifiers & (MOD_CTRL | MOD_META);
        int shortcut = ctrl ? (key | 32) : 0;
        int cmd = shortcut == 'c' ? EV_COPY : shortcut == 'x' ? EV_CUT : shortcut == 'v' ? EV_PASTE : 0;
        if (!cmd && key == KEY_INSERT) cmd = ctrl ? EV_COPY : ev.modifiers & MOD_SHIFT ? EV_PASTE : 0;
        if (!cmd && key == KEY_DELETE && (ev.modifiers & MOD_SHIFT)) cmd = EV_CUT;
        if (cmd) {
            fire(focus, cmd);
            int current = lookup(key_id);
            if (!ev.prevent && current >= 0 && nodes[current].model &&
                clipboard_edit(nodes + current, cmd) == 2)
                changed_field(key_id, 0);
            return 1;
        }
        int edit = edit_key(n, key);
        if (edit == 2) changed_field(key_id, 0);
        if (edit == 1 && n->state->caret != n->state->anchor) fire(lookup(key_id), EV_SELECT);
        if (edit) return 1;
        if (key == KEY_ENTER) {
            finish_edit(focus);
            form_action(lookup(key_id), 0);
            return 1;
        }
    }
    return 0;
}
static void describe_key(int key, int modifiers, int repeat) {
    ev.keycode = key;
    ev.repeat = repeat;
    ev.modifiers = modifiers;
    if (key >= 32 && key < 65536) {
        ev.key[0] = (u16)key;
        ev.key[1] = 0;
    } else if (key >= KEY_F1 && key < KEY_F1 + 12) {
        ev.key[0] = 'F';
        int_string(ev.key + 1, key - KEY_F1 + 1);
    } else
        copy(ev.key, key_name(key), COUNT(ev.key));
}
typedef struct {
    int key, modifiers, timeout;
    u64 receiver;
} HeldKey;
static HeldKey held[24];
static int same_key(int a, int b) {
    if (a >= 'A' && a <= 'Z') a += 32;
    if (b >= 'A' && b <= 'Z') b += 32;
    return a == b;
}
static HeldKey *held_key(int key) {
    for (int i = 0; i < COUNT(held); i++)
        if (same_key(held[i].key, key)) return held + i;
    return 0;
}
static int key_held(int key) {
    return key && held_key(key) != 0;
}
static int held_named(Text name) {
    if (!*name) return 0;
    if (!name[1]) return key_held(name[0]);
    for (int i = 0; i < COUNT(held); i++) {
        int key = held[i].key;
        if (!key) continue;
        if (equal(name, key_name(key))) return 1;
        if (name[0] == 'F' && key >= KEY_F1 && key < KEY_F1 + 12) {
            u16 number[16];
            int_string(number, key - KEY_F1 + 1);
            if (equal(name + 1, number)) return 1;
        }
    }
    return 0;
}
static int release_key(HeldKey *entry) {
    if (!entry || !entry->key) return 0;
    describe_key(entry->key, entry->modifiers, 0);
    int id = lookup(entry->receiver);
    *entry = (HeldKey){0};
    int changed = fire(id, EV_KEYUP) || USE_HELD_KEYS;
    ev.modifiers = ev.repeat = 0;
    return changed;
}
static int release_keys(int ms) {
    int changed = 0;
    for (int i = 0; i < COUNT(held); i++)
        if (held[i].key && (!ms || (held[i].timeout > 0 && (held[i].timeout -= ms) <= 0)))
            changed |= release_key(held + i);
    if (changed) redraw();
    return changed;
}
static void key_down(int key, int modifiers, int repeat, int timeout) {
    if (!key) return;
    if (fault) {
        if (key == KEY_ESCAPE) sys.exit_requested = 1;
        return;
    }
    keyboard_mode = 1;
    describe_key(key, modifiers, repeat);
    if (popup.type && popup_key(key)) {
        redraw();
        return;
    }
    int id = can_focus(focus) ? focus : 0;
    u64 receiver = count ? nodes[id].key : 0;
    HeldKey *entry = held_key(key);
    if (entry)
        ev.repeat = 1;
    else
        entry = held_key(0);
    if (entry) *entry = (HeldKey){key, modifiers, timeout, receiver};
    int handled = fire(id, EV_KEYDOWN) && ev.prevent;
#if USE_ROUTER
    if (!handled && modifiers == MOD_ALT && root_modal < 0 && (key == KEY_LEFT || key == KEY_RIGHT)) {
        if (!ev.repeat) route_go(key == KEY_LEFT ? -1 : 1);
        handled = 1;
    }
#endif
    if (!handled && key == KEY_ESCAPE && report_key) {
        report_key = 0;
        handled = 1;
    }
    if (!handled && !(modifiers & (MOD_CTRL | MOD_ALT | MOD_META)) && key >= 32 && key <= 65535)
        handled = fire(lookup(receiver), EV_KEYPRESS) && ev.prevent;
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
    if (!handled && active && !(modifiers & (MOD_CTRL | MOD_ALT | MOD_META)))
        handled = media_key(active, key);
#endif
#if USE_SELECTION
    if (!handled && !fault) handled = document_key(key, modifiers);
#endif
    if (!handled && !fault && !key_field(key)) {
        if (key == KEY_ESCAPE)
            sys.exit_requested = 1;
        else if (key == KEY_TAB && (modifiers & MOD_SHIFT))
            move_focus(-1);
        else if (key == KEY_TAB || key == KEY_DOWN || key == KEY_RIGHT)
            move_focus(1);
        else if (key == KEY_UP || key == KEY_LEFT)
            move_focus(-1);
        else if (key == KEY_ENTER || key == KEY_SPACE)
            activate(focus, 0);
        else if (key == KEY_PAGE_UP || key == KEY_PAGE_DOWN || key == KEY_HOME || key == KEY_END) {
#if USE_SCROLLING
            int axis = !(modifiers & MOD_SHIFT);
            for (int k = focus; k >= 0; k = nodes[k].parent) {
                Node *n = nodes + k;
                if (axis && page_port(n)) continue;
                int limit = axis ? n->h : n->w;
                int delta = key == KEY_HOME  ? -16777216
                            : key == KEY_END ? 16777216
                                             : (key == KEY_PAGE_UP ? -1 : 1) * limit * 3 / 4;
                if (scroll_axis(n, axis, delta, 1, 1)) {
                    redraw();
                    return;
                }
            }
#endif
            int pos = key == KEY_HOME  ? 0
                      : key == KEY_END ? content_height
                                       : scroll + (key == KEY_PAGE_UP ? -1 : 1) * sys.height * 3 / 4;
#if USE_SCROLLING
            if (axis) scroll_axis(nodes, 1, pos, 0, 1);
#else
            scroll = clamp(pos, 0, content_height - sys.height);
            fire(0, EV_SCROLL);
#endif
        }
    }
    redraw();
}
// Firmware consoles report keystrokes, not physical key releases. Renew a
// short lease on each repeat. Preview drivers also provide explicit keyup.
static void key_event(int key, int modifiers, int phase) {
#if WIFI_SPINNER && NET_SPINNER == 2
    if (wifi_starting()) return;
#endif
    if ((key == 1 || key == 3 || key == 22 || key == 24) ||
        ((modifiers & MOD_CTRL) && key > 0 && key <= 26)) {
        key += 96;
        modifiers |= MOD_CTRL;
    }
    if (!phase) {
        if (release_key(held_key(key))) redraw();
    } else {
        key_down(key, modifiers, phase == 2, phase == 3 ? 180 : 0);
        ev.modifiers = ev.repeat = 0;
    }
}
static void keyboard(int key) {
    key_event(key, 0, 1);
    key_event(key, 0, 0);
}
