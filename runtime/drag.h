#pragma once
// No addresses from the view survive a callback. Retain the source key, its
// snapshot of local plain text and the current drop target across rerenders.
#if USE_DRAG
static struct {
    u64 source, over;
    int x, y, active;
} drag;
static int drag_begin(u64 key) {
    for (int id = lookup(key); id >= 0; id = nodes[id].parent) {
        Node *n = nodes + id;
        if (!n->draggable || n->disabled) continue;
        drag.source = n->key;
        drag.x = pointer_x;
        drag.y = pointer_y;
        copy(ev.drag_id, n->id ? n->id : L"", TEXT_CAP);
        Text data = n->drag_value ? n->drag_value : n->value ? n->value : n->id;
        copy(ev.drag_value, data ? data : L"", TEXT_CAP);
        return 1;
    }
    return 0;
}
static void drag_clear(void) {
    memset(&drag, 0, sizeof(drag));
    ev.drag_id[0] = ev.drag_value[0] = 0;
}
static int drag_move(u64 key) {
    if (!drag.source) return 0;
    if (!drag.active) {
        int dx = clamp(pointer_x - drag.x, -8, 8), dy = clamp(pointer_y - drag.y, -8, 8);
        if (dx * dx + dy * dy < 16) return 0;
        fire(lookup(drag.source), EV_DRAGSTART);
        if (ev.prevent || lookup(drag.source) < 0) {
            drag_clear();
            return 1;
        }
        drag.active = 1;
    }
    fire(lookup(drag.source), EV_DRAG);
    if (key != drag.over) {
        fire(lookup(drag.over), EV_DRAGLEAVE);
        drag.over = key;
        fire(lookup(key), EV_DRAGENTER);
    }
    fire(lookup(key), EV_DRAGOVER);
    return 1;
}
static int drag_end(u64 key, int cancelled) {
    if (!drag.source) return 0;
    if (drag.active) {
        if (!cancelled && key && key == drag.over)
            fire(lookup(key), EV_DROP);
        else
            fire(lookup(drag.over), EV_DRAGLEAVE);
        fire(lookup(drag.source), EV_DRAGEND);
    } else if (!cancelled && key == drag_key)
        activate(lookup(key), 1);
    drag_clear();
    return 1;
}
#endif
