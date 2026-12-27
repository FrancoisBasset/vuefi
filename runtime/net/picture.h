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
static void online_picture(int slot, u64 key, Text url, const Image *fallback, Node *node) {
    PictureSlot *p = pictures + slot;
    if (!url) url = L"";
    if (length(url) >= TEXT_CAP) url = L"?";
    if (p->key != key || !equal(p->path, url)) {
        picture_changed = 1;
        release_picture(p);
        p->key = key;
        copy(p->path, url, TEXT_CAP);
        if (*url) {
            p->remote = remote_acquire(url);
            p->loading = 1;
            p->report = node && (node->listeners & LISTEN(EV_ERROR));
        }
    }
    p->active = 1;
    p->source = fallback;
    if (!p->bitmap.rgba) p->current = fallback;
    if (!p->loading) return;
    Reader r;
    if (remote_prepare(p->remote, &r, REMOTE_PICTURE_SIZE)) {
        p->error = decode_picture(p, &r, BITMAP_COUNT - PICTURE_COUNT + slot);
        if (!p->error) p->current = &p->bitmap;
    } else {
        if (remote_waiting(p->remote)) return;
        p->error = remote_error(p->remote);
        if (!p->error) p->error = L"Remote image exceeds 4 MiB";
    }
    picture_changed = 1;
    p->loading = 0;
    if (p->error) sys.status = p->error;
    int event = p->error ? EV_ERROR : EV_LOAD;
    if (node && (node->listeners & LISTEN(event))) p->signal = event;
    // A looping GIF can rewind. Other formats own their decoded pixels.
    if (!p->motion) {
        remote_release(p->remote);
        p->remote = 0;
    }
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
    int slot;
    u16 url[TEXT_CAP];
} QueuedPicture;
static QueuedPicture picture_queue_items[REMOTE_PICTURES];
static int picture_queued;
#define ONLINE_FIRST (PICTURE_COUNT - REMOTE_WALLS - REMOTE_PICTURES)
static void picture_queue(Node *n, Text url, const Image *fallback) {
    if (picture_queued == REMOTE_PICTURES) {
        check(0, L"Use up to four remote images per view");
        return;
    }
    QueuedPicture *q = picture_queue_items + picture_queued++;
    q->node = n;
    q->fallback = fallback;
    q->slot = -1;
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
            if (slot == ONLINE_FIRST + REMOTE_PICTURES) return;
        }
        online_picture(slot, q->node->key, q->url, q->fallback, q->node);
        const Image *image = pictures[slot].current;
        q->node->image = image ? image : &empty;
    }
}
#endif
