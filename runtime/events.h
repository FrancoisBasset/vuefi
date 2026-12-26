#pragma once
static int can_focus(int i) {
    return !fault && i >= 0 && i < count && nodes[i].interactive;
}
static u64 focus_key;
static void set_focus(int i) {
    focus = i;
    focus_key = i >= 0 ? nodes[i].key : 0;
}
static void move_focus(int direction) {
    for (int k = 0; k < count; ++k) {
        focus = (focus + count + direction) % count;
        if (can_focus(focus)) {
            set_focus(focus);
            Node *n = &nodes[focus];
            if (n->y < scroll + 6) scroll = max_i(0, n->y - 6);
            if (n->y + n->h > scroll + sys.height - 6) scroll = n->y + n->h + 6 - sys.height;
            scroll = clamp(scroll, 0, content_height - sys.height);
            return;
        }
    }
    set_focus(-1);
}
static void frame(int action) {
    used = count = next_string = 0;
#if USE_MEDIA
    if (action < 0) media_begin();
#endif
    app_view(action);
}
static void dispatch(int id, int kind) {
    event_kind = kind;
    frame(id);
    event_kind = EV_CLICK;
}
// Keep the hit target in sync even when a click replaces the view under the mouse.
static int pointer_x = -1, pointer_y = -1;
static int hit_test(void) {
    if (fault || pointer_x < 0 || pointer_y < 0) return -1;
#if USE_MEDIA
    if (fullscreen) return fullscreen->node;
#endif
    for (int i = count - 1; i >= 0; --i) {
        Node *n = &nodes[i];
        if (n->interactive && pointer_x >= n->x && pointer_x < n->x + n->w && pointer_y + scroll >= n->y &&
            pointer_y + scroll < n->y + n->h)
            return i;
    }
    return -1;
}
enum { ARROW, HAND, I_BEAM };
static int cursor_kind(void) {
    return !can_focus(hover) ? ARROW : nodes[hover].kind == INPUT ? I_BEAM : HAND;
}
static void redraw(void) {
    if (!fault) frame(-1);
#if USE_MEDIA
    int id, kind, limit = 0;
    while (!fault && media_signal(&id, &kind)) {
        if (++limit > 128) {
            check(0, L"Repeated media event");
            break;
        }
        dispatch(id, kind);
        if (!fault) frame(-1);
    }
#endif
    arrange();
    if (!fault) {
        int next = -1;
        for (int i = 0; i < count; ++i) {
            if (!can_focus(i)) continue;
            if (focus >= 0 && nodes[i].key == focus_key) {
                next = i;
                break;
            }
            if (next < 0 && nodes[i].y >= scroll && nodes[i].y < scroll + sys.height) next = i;
        }
        set_focus(next);
    }
    hover = hit_test();
    paint();
}
static void activate(int id) {
    if (!can_focus(id)) return;
    set_focus(id);
#if USE_MEDIA
    if (nodes[id].player)
        media_click(&nodes[id], pointer_x, pointer_y);
    else
#endif
        if (nodes[id].kind != INPUT)
        dispatch(id, EV_CLICK);
    redraw();
}
static void keyboard(int key) {
#if USE_MEDIA
    if (!fault && fullscreen && key == KEY_ESCAPE) {
        media_command(fullscreen, MEDIA_INLINE, 0);
        redraw();
        return;
    }
    Player *active = fullscreen ? fullscreen : can_focus(focus) ? nodes[focus].player : 0;
    if (!fault && active && media_key(active, key)) {
        redraw();
        return;
    }
#endif
    if (key == KEY_ESCAPE) {
        sys.exit_requested = 1;
        return;
    }
    if (fault) return;
    if (can_focus(focus) && nodes[focus].model && (key == KEY_BACKSPACE || (key >= 32 && key <= 65535))) {
        u16 *s = nodes[focus].model;
        int n = length(s);
        if (key == KEY_BACKSPACE) {
            if (n) s[n - 1] = 0;
        } else if (n < TEXT_CAP - 1) {
            s[n] = (u16)key;
            s[n + 1] = 0;
        }
        redraw();
        return;
    }
    // Keep layout and hit boxes intact while moving focus. Handlers with
    // side effects get a fresh frame, plain navigation only needs a repaint.
    next_string = 0;
    if (app_key(key) || fault) {
        redraw();
        return;
    }
    if (key == KEY_TAB || key == KEY_DOWN || key == KEY_RIGHT)
        move_focus(1);
    else if (key == KEY_UP || key == KEY_LEFT)
        move_focus(-1);
    else if (key == KEY_ENTER || key == KEY_SPACE) {
        activate(focus);
        return;
    } else if (key == 65541 || key == 65542)
        scroll = clamp(scroll + (key == 65541 ? -1 : 1) * sys.height * 3 / 4, 0, content_height - sys.height);
    hover = hit_test();
    paint();
}
// When only the cursor shape changes, the small overlay is enough. Avoid
// repainting the full screen on every crossing of a custom-styled control.
static int hover_feedback(int i) {
    return can_focus(i) && nodes[i].s.hover_bg != TRANSPARENT;
}
static int pointer_event(int x, int y, int pressed, int wheel) {
    if (fault) return 0;
    pointer_x = x;
    pointer_y = y;
    int previous = hover, top = scroll;
    scroll = clamp(scroll - clamp(wheel, -16, 16) * 48, 0, content_height - sys.height);
    hover = hit_test();
    if (pressed && hover >= 0)
        activate(hover);
    else if (scroll != top || (hover != previous && (hover_feedback(previous) || hover_feedback(hover))))
        paint();
    else
        return 0;
    return 1;
}
