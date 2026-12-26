#pragma once
// Capture a thumb by stable identity. Scrolling can change siblings and
// pointer targets, so never remember an array index between mouse reports.
static u64 grab_port;
static int grab_axis, grab_offset;
static int bar_pointer(int x, int y, int pressed) {
    if (grab_port && pressed != 1 && pressed != 2) {
        grab_port = 0;
        return 1;
    }
    if (!grab_port && pressed == 1) {
        int target = pointed();
        for (int i = target; i >= 0 && !grab_port; i = nodes[i].parent) {
            Node *n = nodes + i;
            if (!in_dialog(i) || n->s.inert) continue;
            for (int axis = 0; axis < 2; axis++) {
                ScrollBar b = scroll_bar(n, axis);
                if (!b.length) continue;
                int edge = axis ? n->x + n->w - x : n->y + n->h - y - scroll;
                int pos = axis ? y + scroll - n->y : x - n->x;
                if (edge < 1 || edge > 7 || pos < 0 || pos >= b.length + b.travel) continue;
                grab_port = n->key;
                grab_axis = axis;
                grab_offset = pos >= b.start && pos < b.start + b.length ? pos - b.start : b.length / 2;
                break;
            }
        }
    }
    if (!grab_port) return 0;
    int index = lookup(grab_port);
    if (index < 0 || !in_dialog(index)) {
        grab_port = 0;
        return 1;
    }
    Node *n = nodes + index;
    ScrollBar b = scroll_bar(n, grab_axis);
    if (!b.length) {
        grab_port = 0;
        return 1;
    }
    int pos = (grab_axis ? y + scroll - n->y : x - n->x) - grab_offset;
    int value = (int)(((long long)clamp(pos, 0, b.travel) * b.max + b.travel / 2) / b.travel);
    if (pos != b.start) scroll_axis(n, grab_axis, value, 0, 1);
    return 1;
}
static int wheel_port(int delta, int horizontal) {
    for (int k = pointed(); k >= 0; k = nodes[k].parent) {
        Node *n = nodes + k;
        int axis = !horizontal;
        if (axis && n->s.overflow_x == 2 && n->extent_x > n->w && (n->s.overflow != 2 || n->extent <= n->h))
            axis = 0;
        if (axis && page_port(n)) continue;
        if (scroll_axis(n, axis, delta, 1, 1)) {
            return 1;
        }
    }
    return 0;
}
