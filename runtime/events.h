#pragma once
static int can_focus(int i) {
    return !fault && i >= 0 && i < count && nodes[i].interactive;
}
static void move_focus(int direction) {
    for (int k = 0; k < count; ++k) {
        focus = (focus + count + direction) % count;
        if (can_focus(focus)) {
            Node *n = &nodes[focus];
            if (n->y < scroll + 6) scroll = max_i(0, n->y - 6);
            if (n->y + n->h > scroll + sys.height - 6) scroll = n->y + n->h + 6 - sys.height;
            scroll = clamp(scroll, 0, content_height - sys.height);
            return;
        }
    }
    focus = -1;
}
static void frame(int action) {
    used = count = next_string = 0;
    app_view(action);
}
static void redraw(void) {
    if (!fault) frame(-1);
    arrange();
    if (!fault && !can_focus(focus)) {
        focus = -1;
        move_focus(1);
    }
    paint();
}
static void activate(int id) {
    if (!can_focus(id)) return;
    focus = id;
    if (nodes[id].kind != INPUT) frame(id);
    redraw();
}
static void keyboard(int key) {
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
    paint();
}
static void pointer_event(int x, int y, int pressed) {
    if (fault) return;
    hover = -1;
    for (int i = count - 1; i >= 0; --i) {
        Node *n = &nodes[i];
        if (n->interactive && x >= n->x && x < n->x + n->w && y + scroll >= n->y &&
            y + scroll < n->y + n->h) {
            hover = i;
            break;
        }
    }
    if (pressed && hover >= 0)
        activate(hover);
    else
        paint();
}
