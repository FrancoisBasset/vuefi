#pragma once
// Decoded stills are immutable. Each visible binding pins its surface;
// otherwise it can be reclaimed even if the corresponding row still exists.
// GIF decoders and disposal buffers are private but share the byte budget.
typedef struct PictureEntry {
    u16 url[TEXT_CAP];
    Image image;
    int pins;
    u64 age, expires;
} PictureEntry;
#define PICTURE_HISTORY 32
static PictureEntry stills[REMOTE_PICTURES + REMOTE_WALLS + PICTURE_HISTORY];
static u64 picture_time, picture_age;
static int picture_wake;
static int remote_lifetime(NetSource *source);

// Track only live remote allocations. Local pickers and transient codec
// workspace retain their existing lifetimes on both host and firmware.
static struct {
    const u8 *ptr;
    u32 bytes;
} image_blocks[3 * (REMOTE_PICTURES + REMOTE_WALLS) + PICTURE_HISTORY];
static int image_block_count;
static u32 image_bytes;

static void bitmap_free(const u8 *ptr) {
    for (int i = 0; i < image_block_count; ++i) {
        if (image_blocks[i].ptr != ptr) continue;
        image_bytes -= image_blocks[i].bytes;
        image_blocks[i] = image_blocks[--image_block_count];
        break;
    }
    bitmap_storage_free(ptr);
}
static void picture_discard(PictureEntry *e) {
    bitmap_free(e->image.rgba);
    memset(e, 0, sizeof *e);
}
static void picture_expire(int ms) {
    // Reclaim expired stills even when there are no more network requests.
    static u64 sweep;
    picture_time += ms;
    if (picture_time < sweep) return;
    sweep = picture_time + 1000;
    for (int i = 0; i < COUNT(stills); ++i) {
        PictureEntry *e = stills + i;
        if (!e->pins && e->image.rgba && picture_time >= e->expires) picture_discard(e);
    }
}
static int picture_evict(void) {
    PictureEntry *old = 0;
    for (int i = 0; i < COUNT(stills); ++i) {
        PictureEntry *e = stills + i;
        if (!e->pins && e->image.rgba && (!old || e->age < old->age)) old = e;
    }
    if (!old) return 0;
    picture_discard(old);
    return 1;
}
static u8 *picture_allocate(int id, u32 bytes, int decoder) {
    if (!bytes || bytes > REMOTE_BITMAP_BYTES) return 0;
    do {
        if (image_bytes > REMOTE_BITMAP_BYTES - bytes || image_block_count == COUNT(image_blocks)) continue;
        u8 *ptr = decoder ? (u8 *)gif_storage_alloc(id) : bitmap_storage_alloc(id, bytes);
        if (!ptr) continue; // An idle surface may be preventing a contiguous allocation.
        image_blocks[image_block_count].ptr = ptr;
        image_blocks[image_block_count++].bytes = bytes;
        image_bytes += bytes;
        return ptr;
    } while (picture_evict());
    return 0;
}
static u8 *bitmap_alloc(int id, u32 bytes) {
    if (id < 0 || id % BITMAP_COUNT < REMOTE_BITMAP_FIRST) return bitmap_storage_alloc(id, bytes);
    return picture_allocate(id, bytes, 0);
}
static Gif *gif_alloc(int id) {
    return id < REMOTE_BITMAP_FIRST ? gif_storage_alloc(id) : (Gif *)picture_allocate(id, sizeof(Gif), 1);
}
static void picture_unpin(PictureEntry *e) {
    if (--e->pins) return;
    if (picture_time >= e->expires)
        picture_discard(e);
    else
        e->age = ++picture_age;
}
static int picture_reuse(PictureSlot *p) {
    for (int i = 0; i < COUNT(stills); ++i) {
        PictureEntry *e = stills + i;
        if (!e->image.rgba || !equal(e->url, p->path)) continue;
        if (!e->pins && picture_time >= e->expires) {
            picture_discard(e);
            return 0;
        }
        e->age = ++picture_age;
        ++e->pins;
        p->shared = e;
        p->bitmap = e->image;
        return 1;
    }
    return 0;
}
static void picture_store(PictureSlot *p) {
    for (;;) {
        for (int i = 0; i < COUNT(stills); ++i) {
            PictureEntry *e = stills + i;
            if (e->image.rgba) continue;
            e->image = p->bitmap;
            copy(e->url, p->path, TEXT_CAP);
            e->pins = 1;
            e->age = ++picture_age;
            e->expires = picture_time + remote_lifetime(p->remote);
            p->shared = e;
            return;
        }
        if (!picture_evict()) return; // Leave the binding as sole owner.
    }
}
