#pragma once
#if NET_SPINNER && !defined(PREVIEW) && (NET_WIFI || NET_ACER_APP)
#define WIFI_SPINNER 1
#include "net/spinner.h"
#endif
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
static int ancestor(int i, int role) {
    for (; i >= 0; i = nodes[i].parent)
        if (nodes[i].role == role) return i;
    return -1;
}
// IDs inside a frame belong to the loaded document. An outer label or
// fragment can point to the frame itself but never one of its descendants.
static int by_id(int origin, Text id) {
    if (!id) return -1;
    int frame = ancestor(nodes[origin].parent, ROLE_FRAME);
    int end = frame >= 0 ? nodes[frame].end : count;
    for (int i = frame + 1; i < end;) {
        if (equal(id, nodes[i].id)) return i;
        i = nodes[i].role == ROLE_FRAME ? nodes[i].end : i + 1;
    }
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
    if (i < 0 || nodes[i].key != report_key || !nodes[i].state || !nodes[i].state->invalid) report_key = 0;
    focus = i;
    focus_key = i >= 0 ? nodes[i].key : 0;
}
#if USE_SCROLLING
// Keep keyboard targets clear of sticky headers and leading columns.
static int visible_start(int viewport, int id, int axis) {
    Node *port = nodes + viewport;
    Node *target = nodes + id;
    int start = axis ? port->y : port->x;
    for (int k = viewport + 1; k < port->end; k++) {
        Node *a = nodes + k;
        if (a->viewport != viewport || a->s.position != POS_STICKY || a->s.invisible || a->hidden ||
            (k <= id && id < a->end))
            continue;
        if (axis && a->s.top != INSET_AUTO && a->y <= start && target->x + target->w > a->x &&
            target->x < a->x + a->w)
            start = max_i(start, a->y + a->h);
        if (!axis && a->s.left != INSET_AUTO && a->x <= start && target->y + target->h > a->y &&
            target->y < a->y + a->h)
            start = max_i(start, a->x + a->w);
    }
    return start;
}
#endif
static void reveal(int i) {
    if (i < 0 || i >= count) return;
    Node *n = nodes + i;
    int y = n->y;
#if USE_SCROLLING
    int x = n->x;
    for (int k = n->viewport; k >= 0; k = nodes[k].viewport) {
        Node *port = nodes + k;
        int left = visible_start(k, i, 0), top = visible_start(k, i, 1);
        int dx = x < left ? x - left : max_i(0, x + n->w - port->x - port->w);
        int dy = y < top ? y - top : max_i(0, y + n->h - port->y - port->h);
        // A focus change and a reveal request may share one layout.
        // Base the target on drawn coordinates, not on a pending delta.
        scroll_axis(port, 0, port->inner_x + dx, 0, 0);
        x -= element_metric(port->key, 0) - port->inner_x;
        if (!page_port(port)) {
            scroll_axis(port, 1, port->inner_scroll + dy, 0, 0);
            y -= element_metric(port->key, 1) - port->inner_scroll;
        }
    }
    if (n->fixed) return;
#endif
    if (y < scroll + 6) scroll = max_i(0, y - 6);
    if (y + n->h > scroll + sys.height - 6) scroll = y + n->h + 6 - sys.height;
    scroll = clamp(scroll, 0, content_height - sys.height);
}
#if USE_ROUTER
#include "routing/history.h"
#endif
// Commands from handlers run after the next stable tree. A click can
// replace its own subtree, so queue identities, never transient indices.
typedef struct {
    u64 key;
    int kind, from, to;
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
static void request_position(u64 key, int kind, int from, int to) {
    int i = requested;
    request_action(key, kind);
    if (requested > i) {
        requests[i].from = from;
        requests[i].to = to;
    }
}
static int element_selection(u64 key, int end) {
    if (!key) return 0;
    Control *s = state_for(key);
    return end ? selection_end(s) : selection_start(s);
}
static void frame(int action) {
    used = count = next_string = choice_count = 0;
    root_modal = -1;
    if (action < 0) {
        generation++;
#if USE_DATASET
        data_begin();
#endif
#if PICTURE_COUNT
        picture_begin();
#endif
#if USE_MOTION
        motion_dirty = 0;
#endif
#if USE_MEDIA
        media_begin();
#if REPEATED_PLAYERS
        row_media_count = 0;
#endif
#endif
    }
    app_view(action);
#if REPEATED_PLAYERS
    if (action < 0 && !fault) commit_row_media();
#endif
#if PICTURE_COUNT
    if (action < 0) picture_end();
#endif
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
           y + scroll >= n->y && y + scroll < n->y + n->h &&
#if USE_PARAGRAPHS
           (!n->first_piece || inside_pieces(n, x - n->x, y + scroll - n->y)) &&
#endif
           inside_region(n, x, y + scroll);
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
        if (!n->interactive && !n->listeners && !n->title && !n->draggable) continue;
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
enum { ARROW, HAND, I_BEAM, CROSSHAIR, MOVE, GRAB, GRABBING, RESIZE_H, RESIZE_V, NO_CURSOR, NOT_ALLOWED };
#if USE_CURSOR_IMAGES
static Style *cursor_style(void) {
    int id = pointed();
    return id >= 0 && nodes[id].s.cursor_image ? &nodes[id].s : 0;
}
#endif
#if USE_SELECTION
static int over_selectable_text(void);
#endif
static int cursor_kind(void) {
    int id = pointed();
    if (id >= 0 && nodes[id].s.cursor) return nodes[id].s.cursor - 1;
#if USE_SELECTION
    if (!can_focus(hover) && over_selectable_text()) return I_BEAM;
#endif
    return !can_focus(hover)                                              ? ARROW
           : nodes[hover].model && nodes[hover].field.type != FIELD_COLOR ? I_BEAM
                                                                          : HAND;
}
static void render_tree(void) {
#if USE_ROUTER || HAS_DYNAMIC || USE_MEDIA || USE_VALIDITY || REMOTE_PICTURES || REMOTE_WALLS
    int rounds = 0;
    int dirty;
    do {
#if USE_ROUTER
        route_pump();
        check(++rounds <= 48, L"Dynamic component cycle");
#else
        check(++rounds <= 16, L"Dynamic component cycle");
#endif
        dirty = 0;
#endif
        if (fault) return;
#if HAS_WATCHERS
        for (int pass = 0; !fault && app_watch(); ++pass)
            check(pass < 15, L"Reactive update cycle");
        if (fault) return;
#endif
        // A label can read a player reference before that player binds its
        // source. Revisit those reads only when binding changed the player.
#if USE_MEDIA
        int revision = audio_revision;
#if USE_CAPTIONS
        u32 language = caption_revision;
#endif
#endif
#if REMOTE_PICTURES || REMOTE_WALLS
        picture_changed = 0;
#endif
        frame(-1);
#if REMOTE_PICTURES || REMOTE_WALLS
        dirty |= picture_changed;
#endif
#if USE_VALIDITY
        if (!fault) dirty |= capture_validity();
#endif
#if USE_MEDIA
        if (!fault) media_detach();
        dirty |= revision != audio_revision;
#if USE_CAPTIONS
        dirty |= language != caption_revision;
#endif
#endif
#if HAS_DYNAMIC
        if (!fault) dirty |= app_sync();
#endif
#if USE_ROUTER
        dirty |= route_ready();
#endif
#if USE_ROUTER || HAS_DYNAMIC || USE_MEDIA || USE_VALIDITY || REMOTE_PICTURES || REMOTE_WALLS
    } while (!fault && dirty);
#endif
#if USE_ROUTER
    route_idle();
#endif
}
#if USE_SELECTION
static int fire(int id, int kind);
static void change_focus(int id);
#include "selection.h"
#endif
static void describe_event(Node *target);
static void refresh_contents(void) {
    render_tree();
#if PICTURE_COUNT
    for (int round = 0; !fault; round++) {
        int i = 0;
        while (i < PICTURE_COUNT && !pictures[i].signal)
            i++;
        if (i == PICTURE_COUNT) break;
        if (round >= PICTURE_COUNT + 32) {
            check(0, L"Repeated image event");
            break;
        }
        int id = lookup(pictures[i].key);
        int signal = pictures[i].signal;
        pictures[i].signal = 0;
        if (id >= 0) {
            describe_event(nodes + id);
            copy(ev.receiver_id, ev.id, TEXT_CAP);
            dispatch(id, signal);
            if (!fault) render_tree();
        }
    }
#endif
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
#if USE_ROUTER
    route_restore_scroll();
#endif
    if (root_modal >= 0) {
        Node *n = nodes + root_modal;
#if USE_SPACING
        apply_edges(n, sys.width, 1);
#endif
        measure(root_modal);
        n->w = min_i(sys.width, width_of(n, sys.width, max_i(288, n->w)));
        n->h = min_i(sys.height, height_of(n, sys.height, n->h));
        size_branch(root_modal, 0);
#if USE_SCROLLING
        scroll_bounds(root_modal);
#endif
        place(root_modal, max_i(0, (sys.width - n->w) / 2), scroll + max_i(0, (sys.height - n->h) / 2));
    } else if (modal_key)
        modal_key = 0;
    for (int i = 0; i < count; i++) {
        Node *n = nodes + i;
        if (n->field.type && n->state->invalid && field_valid(n)) n->state->invalid = 0;
    }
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
#if USE_SELECTION
    sync_selection();
#endif
    if (popup.type) {
        int owner = lookup(popup.key);
        if (!can_focus(owner))
            popup.type = POP_NONE;
        else if (popup.type == POP_OPTIONS)
            sync_choices(nodes + owner);
    }
    hover = hit_test();
}
static void refresh_tree(void) {
#if USE_SELECTION
    // A branch or a new string may have changed the selection. Update
    // bindings once more after restoring its endpoints in the new tree.
    if (document_range.anchor.key) {
        static u16 before[TEXT_CAP];
        copy(before, selection_text, TEXT_CAP);
        int truncated = selection_truncated;
        refresh_contents();
        if (fault || (truncated == selection_truncated && equal(before, selection_text))) return;
    }
#endif
    refresh_contents();
}
static void describe_event(Node *target) {
    Field *f = &target->field;
    ev.target = target->key;
    ev.checked = f->checked;
    ev.number = f->number ? *f->number : f->amount;
    ev.index = f->selected;
    ev.selection_start = target->model ? selection_start(target->state) : 0;
    ev.selection_end = target->model ? selection_end(target->state) : 0;
#if USE_SELECTION
    if (!target->model) {
        ev.selection_start = target->selected_from;
        ev.selection_end = target->selected_to;
    }
#endif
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
#if USE_SELECTION
    if (id >= 0 && id < count && nodes[id].model) clear_document_range();
#endif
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
// The invalid handler may replace or remove other controls. Save identities
// and rebuild between events, then reveal only the first unhandled control.
static int validate_controls(int id, int report) {
    u64 invalid[MAX_NODES], first = 0;
    int total = 0;
    int is_form = nodes[id].role == ROLE_FORM;
    int end = is_form ? nodes[id].end : id + 1;
    for (int i = id + is_form; i < end; i++) {
        Node *n = nodes + i;
        if (!n->field.type || (is_form && form_owner(n) != id)) continue;
        if (!field_valid(n)) invalid[total++] = n->key;
    }
    for (int i = 0; i < total && !fault; i++) {
        int at = lookup(invalid[i]);
        if (at < 0 || field_valid(nodes + at)) continue;
        fire(at, EV_INVALID);
        if (!report || ev.prevent) continue;
        at = lookup(invalid[i]);
        if (at < 0 || field_valid(nodes + at)) continue;
        nodes[at].state->invalid = 1;
        if (!first && can_focus(at)) first = invalid[i];
    }
    if (first && can_focus(lookup(first))) {
        change_focus(lookup(first));
        if (focus_key == first) {
            reveal(focus);
            report_key = first;
        }
    }
    return total == 0;
}
static void form_action(int id, int reset) {
    if (id < 0 || id >= count) return;
    int skip = nodes[id].role == ROLE_SUBMIT && nodes[id].skip_validation;
    int form = nodes[id].role == ROLE_FORM ? id : form_owner(nodes + id);
    if (form < 0 || nodes[form].role != ROLE_FORM || fault) return;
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
            if (nodes[i].field.type && form_owner(nodes + i) == form) reset_field(nodes + i);
        refresh_tree();
        return;
    }
    if (!skip && !nodes[form].skip_validation && !validate_controls(form, 1)) return;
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
    } else if (numeric_popup())
        return channel_key(k);
    else if (popup.type == POP_COLORS && k == KEY_PAGE_DOWN) {
        open_mixer(n);
        adjust_popup(n);
    } else if ((popup.type == POP_DATE || popup.type == POP_WEEK) &&
               (k == KEY_PAGE_UP || k == KEY_PAGE_DOWN)) {
        calendar_page(k == KEY_PAGE_UP ? -1 : 1);
    } else if (k == KEY_UP || k == KEY_DOWN)
        popup_next(n, k == KEY_UP ? -popup.cols : popup.cols);
    else if (k == KEY_LEFT || k == KEY_RIGHT)
        popup_next(n, k == KEY_LEFT ? -1 : 1);
    else if (k == KEY_HOME || k == KEY_END) {
        popup.at = k == KEY_HOME ? 0 : popup.total - 1;
        if (popup.total && popup_disabled(n, popup.at)) popup_next(n, k == KEY_HOME ? 1 : -1);
    } else if (popup.type == POP_FILES && (k == 8 || k == KEY_PAGE_UP || k == KEY_PAGE_DOWN)) {
        if (k == 8)
            parent_dir();
        else
            page_files(k == KEY_PAGE_UP ? -1 : 1);
        file_list(n);
    } else if (k >= 32 && k <= 255 && popup.type == POP_FILES) {
        for (int j = 1; j <= popup.total; j++) {
            int index = (popup.at + j) % popup.total;
            int id = popup.file_index[index];
            if (id >= 0 && id < sys.file_count && (sys.files[id].name[0] | 32) == (k | 32)) {
                popup.at = index;
                break;
            }
        }
    } else if (k >= 32 && k <= 255 && popup.type == POP_OPTIONS) {
        for (int j = 1; j <= popup.total; j++) {
            int index = (popup.at + j) % popup.total;
            if (!popup_disabled(n, index) && (choices[n->field.first + index].label[0] | 32) == (k | 32)) {
                popup.at = index;
                break;
            }
        }
    }
    if (popup.type == POP_OPTIONS) popup.choice = choice_key(n, popup.at);
    return 1;
}
static void position_caret(Node *n, int extend) {
    if (!n->model) return;
    int x, y;
    if (relative_pointer(n, &x, &y)) position_text(n, x, y + scroll, extend);
}
static void set_slider(Node *n, int x) {
    Field *f = &n->field;
    int w = max_i(1, n->w - 14);
    int position = clamp(x - n->x - 7, 0, w);
    int value = (int)(f->lo + (((long long)f->hi - f->lo) * position + w / 2) / w);
    if (set_amount(n, value)) changed_field(n->key, 1);
}
static int click_target(int id, int mouse) {
    if (!mouse || id < 0) return id;
    int hit = pointed();
    return hit > id && hit < nodes[id].end && !nodes[hit].disabled ? hit : id;
}
static void activate(int id, int mouse) {
    if (!can_focus(id)) return;
    Node *n = nodes + id;
    u64 key = n->key;
    if (n->role == ROLE_LABEL) {
        int selected = by_id(id, n->target);
        if (selected < 0)
            for (int j = id + 1; j < n->end; j++)
                if (nodes[j].kind == INPUT) {
                    selected = j;
                    break;
                }
        if (can_focus(selected) && nodes[selected].kind == INPUT)
            request_action(nodes[selected].key, ACT_CLICK);
        fire(click_target(id, mouse), EV_CLICK);
        return;
    }
    change_focus(id);
    id = lookup(key);
    if (!can_focus(id)) return;
    n = nodes + id;
    int type = n->field.type, role = n->role;
    fire(click_target(id, mouse), EV_CLICK);
    if (ev.prevent) return;
    id = lookup(key);
    if (!can_focus(id)) return;
    n = nodes + id;
#if USE_MEDIA
    if (n->player) {
        media_pointer(n, pointer_x, pointer_y, 0);
        return;
    }
#endif
    if (role == ROLE_LINK) {
#if USE_NAVIGATION
        if (n->link_choice) {
            if (n->link_choice->page == n->link_page) return;
            *n->link_choice = (FrameSource){n->link_page, n->value};
#if USE_SCROLLING
            // A new document starts at its own origin. Never move the
            // page or an enclosing list to follow a link activation.
            for (int j = 0; j < count; ++j)
                if (nodes[j].role == ROLE_FRAME && nodes[j].link_choice == n->link_choice) {
                    scroll_axis(nodes + j, 0, 0, 0, 0);
                    scroll_axis(nodes + j, 1, 0, 0, 0);
                    break;
                }
#endif
            return;
        }
#endif
#if USE_STORAGE
        if (n->value) {
            launch(n->value);
            return;
        }
#endif
        int dest = n->target && *n->target ? by_id(id, n->target) : max_i(0, ancestor(id, ROLE_FRAME));
        if (dest >= 0 && !nodes[dest].hidden) {
            int selected = -1;
            for (int j = dest; j < nodes[dest].end; j++)
                if (can_focus(j)) {
                    selected = j;
                    break;
                }
            // A pointer click doesn't imply keyboard navigation. Explicitly
            // uncover nested targets even if they already have focus.
            int target = selected >= 0 ? selected : dest;
            if (nodes[target].viewport >= 0)
                reveal(target);
            else if (!nodes[dest].fixed)
                scroll = clamp(nodes[dest].y, 0, content_height - sys.height);
            if (selected >= 0) change_focus(selected);
#if !USE_SCROLLING
            fire(0, EV_SCROLL);
#endif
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
    if (!type) return;
    if (n->field.readonly) {
        if (mouse) position_caret(n, ev.modifiers & MOD_SHIFT);
        return;
    }
    int right = mouse && pointer_x >= n->x + n->w - 22;
#if USE_LISTBOX
    if (n->field.rows > 1) {
        int x, y;
        if (mouse && relative_pointer(n, &x, &y) && list_pointer(n, x, y, ev.modifiers & MOD_SHIFT))
            changed_field(key, 1);
        return;
    }
#endif
    if (type == FIELD_CHECKBOX || type == FIELD_RADIO) {
        toggle_choice(n);
        changed_field(key, 1);
    } else if (type == FIELD_SELECT || type == FIELD_FILE || type == FIELD_COLOR ||
               ((n->field.choices || type == FIELD_WEEK || type == FIELD_TIME || type == FIELD_DATE ||
                 type == FIELD_MONTH || type == FIELD_DATETIME_LOCAL) &&
                right))
        show_popup(n);
    else if (type == FIELD_RANGE && mouse)
        set_slider(n, pointer_x);
    else if (type == FIELD_NUMBER && right) {
        if (change_digit(n, pointer_y + scroll < n->y + n->h / 2 ? 1 : -1)) changed_field(key, 1);
    } else if (type == FIELD_SEARCH && right) {
        n->field.text[0] = 0;
        n->state->anchor = n->state->caret = 0;
        changed_field(key, 1);
    } else if (mouse)
        position_caret(n, ev.modifiers & MOD_SHIFT);
}
static void apply_request(Request action) {
    int id = lookup(action.key);
    if (id < 0) return;
    Node *n = nodes + id;
    switch (action.kind) {
    case ACT_SCROLL:
        reveal(id);
        break;
#if USE_SCROLLING
    case ACT_SCROLL_TO:
    case ACT_SCROLL_BY:
    case ACT_SCROLL_LEFT:
    case ACT_SCROLL_TOP: {
        int relative = action.kind == ACT_SCROLL_BY;
        if (action.kind != ACT_SCROLL_TOP) scroll_axis(n, 0, action.from, relative, 0);
        if (action.kind != ACT_SCROLL_LEFT)
            scroll_axis(n, 1, action.kind == ACT_SCROLL_TOP ? action.from : action.to, relative, 0);
        break;
    }
#endif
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
    case ACT_CHECK:
    case ACT_REPORT:
        validate_controls(id, action.kind == ACT_REPORT);
        break;
    case ACT_SUBMIT:
    case ACT_RESET:
        form_action(id, action.kind == ACT_RESET);
        break;
    case ACT_SELECT:
    case ACT_RANGE:
    case ACT_COPY:
    case ACT_CUT:
    case ACT_PASTE:
#if USE_SELECTION
        if (!n->model && (action.kind == ACT_SELECT || action.kind == ACT_COPY)) {
            if (document_select_all(id)) {
                if (focus >= 0 && nodes[focus].model) change_focus(-1);
                if (action.kind == ACT_COPY)
                    copy_document();
                else
                    fire(lookup(action.key), EV_SELECT);
            }
            break;
        }
#endif
        if (n->model && can_focus(id)) {
            change_focus(id);
            id = lookup(action.key);
            if (!can_focus(id) || !nodes[id].model) break;
            n = nodes + id;
            if (action.kind == ACT_SELECT || action.kind == ACT_RANGE) {
                select_text(n, action.kind == ACT_SELECT ? 0 : action.from,
                            action.kind == ACT_SELECT ? length(n->model) : action.to);
                fire(id, EV_SELECT);
            } else {
                int cmd = action.kind == ACT_COPY ? EV_COPY : action.kind == ACT_CUT ? EV_CUT : EV_PASTE;
                fire(id, cmd);
                id = lookup(action.key);
                if (!ev.prevent && id >= 0 && nodes[id].model && clipboard_edit(nodes + id, cmd) == 2)
                    changed_field(action.key, 0);
            }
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
#if USE_FRAME_LOAD
// A load event observes the committed subtree and the completed layout.
// Deliver it outside refresh_tree(), never halfway through a click handler.
static int loaded_frame(void) {
    for (int i = 0; i < count; ++i) {
        Node *n = nodes + i;
        if (n->role == ROLE_FRAME && (n->listeners & LISTEN(EV_LOAD)) && n->state &&
            n->state->frame_page != n->link_page) {
            n->state->frame_page = n->link_page;
            if (n->link_page) return i;
        }
    }
    return -1;
}
#endif
static void redraw(void) {
    refresh_tree();
    int next = 0;
#if USE_FRAME_LOAD
    int loads = 0;
#endif
#if USE_SCROLLING
    int signals = 0;
#endif
    while (!fault) {
        if (next < requested) {
            apply_request(requests[next++]);
            refresh_tree();
            continue;
        }
#if USE_FRAME_LOAD
        int frame_id = loaded_frame();
        if (frame_id >= 0) {
            check(++loads <= MAX_NODES + 32, L"Repeated frame load");
            fire(frame_id, EV_LOAD);
            continue;
        }
#endif
#if USE_SCROLLING
        // Coalesce both axes and read the dimensions of the completed
        // layout. A handler can itself request a bounded follow-up scroll.
        u64 key = changed_port();
        if (key) {
            check(++signals <= MAX_NODES + 32, L"Repeated scroll event");
            fire(lookup(key), EV_SCROLL);
            continue;
        }
#endif
        break;
    }
    requested = 0;
#if USE_PSEUDO
    // A hover rule can move its own target. Bound restyling even then.
    if (css_capture()) refresh_tree();
#if USE_RELATIONS
    if (css_relations()) refresh_tree();
#endif
#endif
    hover = hit_test();
#if REMOTE_PICTURES
    if (!fault) schedule_pictures();
#endif
    paint();
#if WIFI_SPINNER
    draw_spinner(spinner_frame(), 1);
#endif
}
static void start_app(void) {
#if USE_NETWORK
    network_init();
#if NET_ACER_APP
    // Manual selection can already have a lease. Automatic boots mount
    // with net.connecting set, before the first radio operation.
    network_update(0);
#endif
#endif
#if USE_ROUTER
    route_reset();
#endif
    app_init();
#if USE_ROUTER
    route_boot();
#endif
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
#if ROUTE_TRANSITION
    changed |= route_animate(ms);
#endif
#if USE_GAUGES
    for (int j = 0; !changed && j < count; j++)
        changed = nodes[j].field.indeterminate && !nodes[j].hidden;
#endif
#if USE_MOTION
    changed |= motion_dirty;
#endif
#endif
#if USE_MEDIA
    changed |= media_step(ms);
#endif
#if USE_NETWORK
    changed |= network_step(ms);
#endif
#if BITMAP_COUNT
    changed |= picture_step(ms);
#endif
#if WIFI_SPINNER
    // Let the usual paint restore the application on dismissal. Between
    // frames, animate only the badge without re-running the component tree.
    int phase = spinner_frame();
    if (!changed && !fault && phase != spinner_phase) {
        if (phase >= 0 && spinner_phase >= 0) {
            draw_spinner(phase, 0);
            return 1;
        }
        changed = 1;
    }
#endif
    if (changed || fault) redraw();
    return changed || fault;
}
#include "keyboard.h"
#include "interaction.h"
