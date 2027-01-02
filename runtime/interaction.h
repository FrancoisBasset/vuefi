#pragma once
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
    if (numeric_popup()) {
        if (channel_pointer(x, y, pressed) && pick_popup(n)) changed_field(popup.key, 1);
        return 1;
    }
    if (popup.type == POP_COLORS && y >= popup.y + popup.h - 32) {
        if (pressed == 1) {
            open_mixer(n);
            adjust_popup(n);
        }
        return 1;
    }
    if (popup.type == POP_DATE || popup.type == POP_WEEK) {
        y -= 28;
        if (y < popup.y) {
            if (pressed == 1) calendar_page(x < popup.x + popup.w / 2 ? -1 : 1);
            return 1;
        }
    }
    int column = clamp((x - popup.x - 2) * popup.cols / max_i(1, popup.w - 4), 0, popup.cols - 1);
    int index = (popup.top + (y - popup.y - 2) / popup.row_height) * popup.cols + column - popup.offset;
    if (index >= 0 && index < popup.total && !popup_disabled(n, index)) {
        popup.at = index;
        if (popup.type == POP_OPTIONS) popup.choice = choice_key(n, popup.at);
        if (pressed == 1 && pick_popup(n)) changed_field(popup.key, 1);
    }
    return 1;
}

static unsigned elapsed_click;
static void event_timer(int delta) {
    if (elapsed_click < 1000) elapsed_click += delta;
}
#include "drag.h"
static u64 context_key;
static int fire_pair(u64 key, int a, int b) {
    int changed = fire(lookup(key), a);
    int prevent = ev.prevent;
    changed |= fire(lookup(key), b);
    ev.prevent |= prevent;
    return changed;
}
// The original preview ABI sends 1 for a click. A held report is 2. A
// release after a real press generates pointerup/mouseup just once.
#if USE_SCROLLING
#include "scrollinput.h"
#endif
static int last_x, last_y;
static int nearby_click(void) {
    return elapsed_click <= 360 && pointer_x >= last_x - 4 && pointer_x <= last_x + 4 &&
           pointer_y >= last_y - 4 && pointer_y <= last_y + 4;
}
static int horizontal_wheel;
static int pointer_event(int x, int y, int pressed, int wheel) {
    if (fault) return 0;
    keyboard_mode = 0;
    int previous = hover, top = scroll, moved = pointer_x != x || pointer_y != y;
    ev.x = pointer_x = x;
    ev.y = pointer_y = y;
    int horizontal = horizontal_wheel || (ev.modifiers & MOD_SHIFT);
    ev.delta_x = horizontal ? -wheel : 0;
    ev.delta = horizontal ? 0 : -wheel;
    ev.button = pressed == 3 || pressed == 4 || context_key ? 2 : 0;
    ev.buttons = (pressed == 1 || pressed == 2) ? 1 : pressed == 3 || pressed == 4 ? 2 : 0;
    if (pressed == 5) {
#if USE_SCROLLING
        grab_port = 0;
#endif
        fire(lookup(drag_key), EV_POINTERCANCEL);
#if USE_DRAG
        drag_end(0, 1);
#endif
#if USE_SELECTION
        document_range.dragging = 0;
#endif
        drag_key = context_key = down_button = 0;
        redraw();
        return 1;
    }
    if (popup.type && popup_pointer(x, y, pressed == 2 && numeric_popup() ? 2 : pressed == 1, wheel)) {
        redraw();
        return 1;
    }
#if USE_SCROLLING
    if (bar_pointer(x, y, pressed)) {
        redraw();
        return 1;
    }
#endif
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
    if (moved) {
        if (key) changed |= fire(lookup(key), EV_MOUSEMOVE);
        u64 capture = pressed == 2 && drag_key ? drag_key : key;
        if (capture) changed |= fire(lookup(capture), EV_POINTERMOVE);
        if (ev.touch && pressed == 2) changed |= fire(lookup(capture), EV_TOUCHMOVE);
    }
    if (context_key && pressed != 3 && pressed != 4) {
        changed |= fire_pair(context_key, EV_MOUSEUP, EV_POINTERUP);
        context_key = 0;
        ev.button = 0;
    }
    if (wheel) {
        changed |= fire(key ? lookup(key) : 0, EV_WHEEL);
        if (!ev.prevent) {
            int delta = -clamp(wheel, -16, 16) * 48;
#if USE_LISTBOX
            int target = key ? lookup(key) : -1;
            if (!horizontal && target >= 0 && list_scroll(nodes + target, delta / 48))
                changed = 1;
            else
#endif
            {
#if USE_SCROLLING
                if (wheel_port(delta, horizontal))
                    changed = 1;
                else if (!horizontal)
                    scroll_axis(nodes, 1, delta, 1, 1);
#else
                if (!horizontal) scroll = clamp(scroll + delta, 0, content_height - sys.height);
#endif
            }
        }
        if (scroll != top) {
#if !USE_SCROLLING
            fire(0, EV_SCROLL);
#endif
            changed = 1;
        }
    }
    if (pressed == 1) {
#if USE_MEDIA
        media_drag = 0;
#endif
        down_button = 1;
        drag_key = key;
#if USE_SELECTION
        int may_select = 1;
        document_range.dragging = 0;
#endif
        if (key) {
            changed |= fire_pair(key, EV_MOUSEDOWN, EV_POINTERDOWN);
            int prevent = ev.prevent;
            if (ev.touch) {
                changed |= fire(lookup(key), EV_TOUCHSTART);
                prevent |= ev.prevent;
            }
#if USE_SELECTION
            may_select = !prevent;
#endif
            int i = lookup(key);
            while (i >= 0 && !can_focus(i) && !nodes[i].disabled && nodes[i].role != ROLE_FRAME)
                i = nodes[i].parent;
#if USE_DRAG
            if (!prevent && drag_begin(key)) {
                changed = 1;
#if USE_SELECTION
                may_select = 0;
#endif
            } else
#endif
                if (!prevent && can_focus(i)) {
#if USE_SELECTION
                may_select = 0;
#endif
                key = nodes[i].key;
                activate(i, 1);
                changed = 1;
                i = lookup(key);
                if (i >= 0 && last_click == key && nearby_click()) {
                    if (nodes[i].model) {
                        select_word(nodes + i);
                        fire(i, EV_SELECT);
                    }
                    fire(lookup(key), EV_DBLCLICK);
                    last_click = 0;
                } else
                    last_click = key;
                elapsed_click = 0;
            }
        }
#if USE_SELECTION
        if (may_select) {
            int owner = pointed();
            u64 place = owner >= 0 ? nodes[owner].key : 0;
            int twice = place && last_click == place && nearby_click();
            if (start_selection(twice)) {
                last_click = twice ? 0 : place;
                elapsed_click = 0;
                changed = 1;
            } else if (owner >= 0 && selection_mode(owner) != SELECT_NONE)
                changed |= clear_document_range();
        }
#endif
        last_x = pointer_x;
        last_y = pointer_y;
    } else if (pressed == 3) {
        if (key) {
            context_key = key;
            changed |= fire_pair(key, EV_MOUSEDOWN, EV_POINTERDOWN);
            changed |= fire(lookup(key), EV_CONTEXTMENU);
        }
    } else if (pressed == 2) {
#if USE_SELECTION
        if (moved) changed |= extend_selection();
#endif
#if USE_DRAG
        if (moved) changed |= drag_move(key);
#endif
        int id = lookup(drag_key);
#if USE_MEDIA
        if (moved && media_drag && can_focus(id) && nodes[id].player) {
            media_pointer(nodes + id, x, y, 1);
            changed = 1;
        } else
#endif
            if (can_focus(id) && nodes[id].field.type == FIELD_RANGE) {
            set_slider(nodes + id, x);
            changed = 1;
        } else if (can_focus(id) && nodes[id].model && moved) {
            position_caret(nodes + id, 1);
            fire(id, EV_SELECT);
            changed = 1;
        }
    } else if (!pressed && down_button) {
#if USE_SELECTION
        if (moved) changed |= extend_selection();
        document_range.dragging = 0;
#endif
#if USE_DRAG
        if (moved) changed |= drag_move(key);
        changed |= drag_end(key, 0);
#endif
        if (ev.touch) changed |= fire(lookup(drag_key), EV_TOUCHEND);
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

static int pointer_input(int x, int y, int state, int wheel, int touch, int modifiers) {
#if WIFI_SPINNER && NET_SPINNER == 2
    // Continue draining the device. A press that began while blocked must
    // not turn into a drag or a click when the address arrives.
    static int held;
    if (wifi_starting() || held) {
        held = state >= 1 && state <= 4;
        return 0;
    }
#endif
#if USE_ROUTER
    if (!touch && (state == 6 || state == 7)) {
        if (fault || root_modal >= 0 || popup.type) return 0;
        route_go(state == 6 ? -1 : 1);
        redraw();
        return 1;
    }
#endif
    ev.touch = touch;
    ev.modifiers = modifiers & 15;
    horizontal_wheel = modifiers & 16;
    int result = pointer_event(x, y, state, wheel);
    ev.modifiers = ev.touch = horizontal_wheel = 0;
    return result;
}
