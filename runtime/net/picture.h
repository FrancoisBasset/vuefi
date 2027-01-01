#pragma once
#define REMOTE_PICTURE_SIZE (4u * 1024 * 1024)
static int picture_changed;
static Text decode_picture(PictureSlot *p, Reader *r, int id) {
    u8 prefix[8];
    if (!reader_read(r, 0, sizeof prefix, prefix)) return L"Incomplete image header";
    if (prefix[0] == 0xff && prefix[1] == 0xd8) return read_photo(r, &p->bitmap, id, 1);
    if (read32(prefix) == 0x474e5089) return read_photo(r, &p->bitmap, id, 0);
    if (prefix[0] == 'B' && prefix[1] == 'M') return read_bitmap(r, &p->bitmap, id);
    if (read32(prefix) == 0x38464947) return open_gif(p->path, p, id, r);
    return L"Use a remote PNG, JPEG, BMP or GIF";
}
static void picture_complete(PictureSlot *p, Node *node) {
    picture_changed = 1;
    p->loading = 0;
    if (p->error)
        sys.status = p->error;
    else
        p->current = &p->bitmap;
    int event = p->error ? EV_ERROR : EV_LOAD;
    // A scroll can restore pixels more than once for the same binding.
    if (node && (p->error || !p->announced) && (node->listeners & LISTEN(event))) p->signal = event;
    p->announced = 1;
    // A looping GIF can rewind. Other formats own their decoded pixels.
    if (!p->motion) {
        remote_release(p->remote);
        p->remote = 0;
    }
}
static void online_picture(int slot, u64 key, Text url, const Image *fallback, Node *node) {
    PictureSlot *p = pictures + slot;
    if (!url) url = L"";
    if (length(url) >= TEXT_CAP) url = L"?";
    if (p->key != key || !equal(p->path, url)) {
        picture_changed = 1;
        release_picture(p);
        p->key = key;
        copy(p->path, url, TEXT_CAP);
        p->loading = !!*url;
        p->report = node && (node->listeners & LISTEN(EV_ERROR));
    }
    p->active = 1;
    p->source = fallback;
    if (!p->bitmap.rgba) p->current = fallback;
    if (!p->loading) return;
    if (!p->remote) {
        // Image elements need layout before we can tell which rows to fetch.
        // CSS backgrounds are shared by rule, independently of image rows.
        if (node) return;
        if (picture_reuse(p)) return picture_complete(p, node);
        p->remote = remote_acquire(p->path);
    } else if (picture_reuse(p)) {
        return picture_complete(p, node);
    }
    Reader r;
    if (remote_prepare(p->remote, &r, REMOTE_PICTURE_SIZE)) {
        p->error = decode_picture(p, &r, BITMAP_COUNT - PICTURE_COUNT + slot);
        if (!p->error && !p->motion) picture_store(p);
    } else {
        if (remote_waiting(p->remote)) return;
        p->error = remote_error(p->remote);
        if (!p->error) p->error = L"Remote image exceeds 4 MiB";
    }
    picture_complete(p, node);
}
#if REMOTE_WALLS
static const Image *picture_wall(int index, Text url, int action) {
    int slot = PICTURE_COUNT - REMOTE_WALLS + index;
    if (action < 0 && !pictures[slot].active) online_picture(slot, ~((u64)index), url, 0, 0);
    return pictures[slot].current;
}
#endif
#if REMOTE_PICTURES
// Mark survivors first to keep repeated images and their pending events
// attached to the same keys across insertion, deletion and reordering.
typedef struct {
    Node *node;
    const Image *fallback;
    int slot, referenced, needed;
    u16 url[TEXT_CAP];
} QueuedPicture;
static QueuedPicture picture_queue_items[REMOTE_PICTURES];
static int picture_queued;
#define ONLINE_FIRST (PICTURE_COUNT - REMOTE_WALLS - REMOTE_PICTURES)
static void picture_queue(Node *n, Text url, const Image *fallback, int referenced) {
    if (picture_queued == REMOTE_PICTURES) {
        check(0, L"Image bindings exceed the compiled view capacity");
        return;
    }
    QueuedPicture *q = picture_queue_items + picture_queued++;
    q->node = n;
    q->referenced = referenced;
    q->fallback = fallback;
    q->slot = -1;
    if (!url) url = L"";
    copy(q->url, length(url) >= TEXT_CAP ? L"?" : url, TEXT_CAP);
    for (int i = ONLINE_FIRST; i < ONLINE_FIRST + REMOTE_PICTURES; i++) {
        if (pictures[i].key == n->key && !pictures[i].active) {
            q->slot = i;
            pictures[i].active = 1;
            break;
        }
    }
}
static void commit_pictures(void) {
    static const u8 blank[4];
    static const Image empty = {1, 1, blank};
    for (int i = 0; i < picture_queued; i++) {
        QueuedPicture *q = picture_queue_items + i;
        int slot = q->slot;
        if (slot < 0) {
            slot = ONLINE_FIRST;
            while (slot < ONLINE_FIRST + REMOTE_PICTURES && pictures[slot].active)
                slot++;
            if (slot == ONLINE_FIRST + REMOTE_PICTURES) {
                check(0, L"No free image binding");
                return;
            }
        }
        q->slot = slot;
        online_picture(slot, q->node->key, q->url, q->fallback, q->node);
        PictureSlot *p = pictures + slot;
        const Image *image = p->loading && p->bitmap.width ? &p->bitmap : p->current;
        q->node->image = image ? image : &empty;
    }
}

// Keep the measured dimensions while pixels are evictable. A long table
// must not collapse or move its scroll position as rows leave the viewport.
static void park_picture(PictureSlot *p) {
    if (!*p->path || p->error || (!p->remote && !p->bitmap.rgba)) return;
    release_pixels(p);
    p->current = p->source;
    p->loading = 1;
}
static int picture_needed(QueuedPicture *q, PictureSlot *p) {
    // A ref can supply pixels to canvas.drawImage outside the viewport.
    if (q->referenced) return 1;
    Node *n = q->node;
#if USE_RICH_CHOICES
    // Option fragments are positioned only during paint.
    for (int i = n->parent; i >= 0; i = nodes[i].parent) {
        if (nodes[i].field.type == FIELD_SELECT) {
            n = nodes + i;
            break;
        }
    }
#endif
    // Avoid deadlocking v-show="ready" with @load="ready=true".
    if (n->hidden || n->s.invisible || !n->alpha)
        return !p->announced && (q->node->listeners & (LISTEN(EV_LOAD) | LISTEN(EV_ERROR)));
    int y = n->y - scroll;
    return n->x < n->clip_right && y < n->clip_bottom && n->x + max_i(1, n->w) > n->clip_left &&
           y + max_i(1, n->h) > n->clip_top;
}
// Limit in-flight work, not the number of images in the view. Keep channels
// available for the application, e.g. adding another row during a download.
#define PICTURE_TRANSFERS 4
static void schedule_pictures(void) {
    int active = 0;
    for (int i = 0; i < picture_queued; ++i) {
        QueuedPicture *q = picture_queue_items + i;
        PictureSlot *p = pictures + q->slot;
        q->needed = picture_needed(q, p);
        if (!q->needed)
            park_picture(p);
        else if (p->remote && p->loading)
            active++;
    }
    for (int i = 0; i < picture_queued; ++i) {
        QueuedPicture *q = picture_queue_items + i;
        PictureSlot *p = pictures + q->slot;
        if (!q->needed || !p->loading || p->remote) continue;
        if (picture_reuse(p)) {
            picture_complete(p, q->node);
            picture_wake = 1;
        } else if (active < PICTURE_TRANSFERS) {
            p->remote = remote_acquire(p->path);
            if (p->remote)
                ++active;
            else {
                p->error = remote_error(0);
                picture_complete(p, q->node);
                picture_wake = 1;
            }
        }
    }
}
#endif
