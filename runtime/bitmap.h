#pragma once
#if PICTURE_COUNT
// A slot belongs to a single compiled image element. Static pictures only
// need a slot when observed with a ref or event. Never use a directory row
// as an identity: v-if and v-for can change the node number at each render.
typedef struct {
    int active, signal;
    u64 key;
    u16 path[TEXT_CAP];
    Text error;
#if REMOTE_PICTURES || REMOTE_WALLS
    NetSource *remote;
    struct PictureEntry *shared;
    int loading, announced;
#endif
    const Image *source, *current;
    Image bitmap;
#if BITMAP_COUNT
    struct Gif *motion;
    int report;
#endif
} PictureSlot;
static PictureSlot pictures[PICTURE_COUNT];
#if BITMAP_COUNT
#define BITMAP_PIXELS 2097152
#define REMOTE_BITMAP_FIRST (BITMAP_COUNT - REMOTE_WALLS - REMOTE_PICTURES)
#define REMOTE_BITMAP_BYTES (32u * 1024 * 1024)
static u8 *bitmap_storage_alloc(int id, u32 bytes);
static void bitmap_storage_free(const u8 *bytes);
static u8 *bitmap_alloc(int id, u32 bytes);
static void bitmap_free(const u8 *bytes);
#include "photo.h"
#include "gif.h"
static Gif *gif_storage_alloc(int id);
#if REMOTE_PICTURES || REMOTE_WALLS
#include "net/picture-cache.h"
#else
static u8 *bitmap_alloc(int id, u32 bytes) {
    return bitmap_storage_alloc(id, bytes);
}
static void bitmap_free(const u8 *bytes) {
    bitmap_storage_free(bytes);
}
static Gif *gif_alloc(int id) {
    return gif_storage_alloc(id);
}
#endif
static u16 read16(const u8 *p) {
    return (u16)(p[0] | (p[1] << 8));
}
static u32 read32(const u8 *p) {
    return read16(p) | ((u32)read16(p + 2) << 16);
}
// Windows BI_RGB, uncompressed BGR or BGRX. Read aligned, whole scanlines
// in batches and consume the fourth byte as reserved, not transparency.
static Text read_bitmap(Reader *r, Image *target, int id) {
    u8 head[54];
    if (!reader_read(r, 0, sizeof(head), head) || head[0] != 'B' || head[1] != 'M')
        return L"Invalid BMP header";
    u32 start = read32(head + 10), info = read32(head + 14), bpp = read16(head + 28);
    int w = (int)read32(head + 18), h = (int)read32(head + 22);
    if (start < 54 || start > r->size || info < 40 || info > start - 14 || read16(head + 26) != 1 ||
        read32(head + 30) != 0 || (bpp != 24 && bpp != 32))
        return L"Use 24 or 32 bit uncompressed BMP";
    if (w < 1 || w > 4096 || h == 0 || h > 4096 || h < -4096 || w * (h < 0 ? -h : h) > BITMAP_PIXELS)
        return L"BMP dimensions too large";
    int height = h < 0 ? -h : h;
    u32 bytes = bpp / 8, stride = (w * bytes + 3) & ~3u;
    if (stride * height > r->size - start) return L"Incomplete BMP data";
    u8 *pixels = bitmap_alloc(id, 4 * w * height);
    if (!pixels) return L"Image buffer unavailable";
    static u8 rows[65536];
    for (int y = 0; y < height;) {
        int total = min_i(height - y, sizeof(rows) / stride);
        if (!reader_read(r, start + y * stride, total * stride, rows)) {
            bitmap_free(pixels);
            return L"BMP read failed";
        }
        for (int j = 0; j < total; j++, y++) {
            u8 *dest = pixels + (h < 0 ? y : height - y - 1) * w * 4;
            const u8 *src = rows + j * stride;
            for (int x = 0; x < w; x++, src += bytes, dest += 4) {
                dest[0] = src[2];
                dest[1] = src[1];
                dest[2] = src[0];
                dest[3] = 255;
            }
        }
    }
    *target = (Image){w, height, pixels};
    return 0;
}
static Text open_gif(Text path, PictureSlot *p, int id, Reader *source) {
    Gif *g = gif_alloc(id);
    if (!g) return L"GIF decoder unavailable";
    memset(g, 0, sizeof(*g));
    if (source) g->reader = *source;
    g->id = id;
    Text error = gif_first(g, id, path);
    if (error) {
        if (g->data) bitmap_free(g->data);
        gif_destroy(g);
        return error;
    }
    p->bitmap = (Image){g->width, g->height, g->data};
    if (g->animated)
        p->motion = g;
    else
        gif_destroy(g);
    return 0;
}
static Text open_bitmap(Text path, PictureSlot *p, int id) {
    Image *target = &p->bitmap;
    if (valid_file(path, L"gif")) return open_gif(path, p, id, 0);
    int jpg = valid_file(path, L"jpg") || valid_file(path, L"jpeg"), png = valid_file(path, L"png");
    if (!jpg && !png && !valid_file(path, L"bmp")) return L"Use an absolute BMP, PNG, GIF or JPEG path";
    Reader r;
    if (!reader_open(&r, path)) return L"Image file missing";
    Text error = jpg || png ? read_photo(&r, target, id, jpg) : read_bitmap(&r, target, id);
    reader_close(&r);
    return error;
}
#endif
#if BITMAP_COUNT
// A parked row keeps its dimensions and binding, but no pixel ownership.
static void release_pixels(PictureSlot *p) {
    gif_destroy(p->motion);
    p->motion = 0;
#if REMOTE_PICTURES || REMOTE_WALLS
    remote_release(p->remote);
    p->remote = 0;
    if (p->shared) {
        picture_unpin(p->shared);
        p->shared = 0;
        p->bitmap.rgba = 0;
    }
#endif
    if (p->bitmap.rgba) bitmap_free(p->bitmap.rgba);
    p->bitmap.rgba = 0;
}
#endif
static void release_picture(PictureSlot *p) {
#if BITMAP_COUNT
    release_pixels(p);
#endif
    memset(p, 0, sizeof(*p));
}
#if REMOTE_PICTURES || REMOTE_WALLS
#include "net/picture.h"
#endif
static void picture_begin(void) {
#if REMOTE_PICTURES
    picture_queued = 0;
#endif
    for (int i = 0; i < PICTURE_COUNT; i++)
        pictures[i].active = 0;
}
static void picture_end(void) {
#if REMOTE_PICTURES
    commit_pictures();
#endif
    for (int i = 0; i < PICTURE_COUNT; i++)
        if (!pictures[i].active && pictures[i].key) release_picture(pictures + i);
}
static void picture_shutdown(void) {
    picture_begin();
    picture_end();
#if REMOTE_PICTURES || REMOTE_WALLS
    while (picture_evict()) {
    }
    picture_wake = 0;
#endif
}
static void picture_bind(Node *n, int i, int id, Text file, const Image *fallback) {
    PictureSlot *p = pictures + i;
    static const u8 blank[4];
    static const Image empty = {1, 1, blank};
    if (!file) file = L"";
    // Give all overlong paths a stable, invalid identity. Re-rendering
    // an error handler should never schedule a second error on its own.
    if (length(file) >= TEXT_CAP) file = L"?";
    if (p->key != n->key || p->source != fallback || !equal(file, p->path)) {
        release_picture(p);
        p->key = n->key;
        p->source = fallback;
        p->current = fallback;
#if BITMAP_COUNT
        if (*file) {
            copy(p->path, file, TEXT_CAP);
            p->error = open_bitmap(file, p, id);
            p->report = !!(n->listeners & LISTEN(EV_ERROR));
            if (!p->error)
                p->current = &p->bitmap;
            else
                sys.status = p->error;
        }
#endif
        p->signal = p->error ? EV_ERROR : p->current ? EV_LOAD : 0;
        if (!(n->listeners & LISTEN(p->signal))) p->signal = 0;
    }
    p->active = 1;
    n->image = p->current ? p->current : &empty;
}
static PictureSlot *picture_by_key(u64 key) {
    if (key)
        for (int i = 0; i < PICTURE_COUNT; i++)
            if (pictures[i].key == key) return pictures + i;
    return 0;
}
static Text picture_error(u64 key) {
    PictureSlot *p = picture_by_key(key);
    return p && p->error ? p->error : L"";
}
static const Image *picture_source(u64 key) {
    PictureSlot *p = picture_by_key(key);
    static const Image empty = {0};
    return p && p->current ? p->current : &empty;
}
static int picture_info(u64 key, int field) {
    PictureSlot *p = picture_by_key(key);
    if (!p || !p->current || p->error) return 0;
#if REMOTE_PICTURES
    if (p->loading) return 0;
#endif
    return field == 0 ? p->current->width : field == 1 ? p->current->height : 1;
}
#if BITMAP_COUNT
enum {
    GIF_FRAME,
    GIF_ANIMATED,
    GIF_PLAYING,
    GIF_PAUSED,
    GIF_ENDED,
    GIF_PLAY,
    GIF_PAUSE,
    GIF_TOGGLE,
    GIF_STOP
};
static int picture_motion(u64 key, int query) {
    PictureSlot *p = picture_by_key(key);
    if (!p || !p->motion) return query == GIF_PAUSED;
    Gif *g = p->motion;
    if (query == GIF_FRAME) return (int)wuffs_base__frame_config__index(&g->shown);
    if (query == GIF_ANIMATED) return g->animated;
    if (query == GIF_ENDED) return g->ended;
    int playing = g->animated && !g->ended && !g->paused;
    return query == GIF_PLAYING ? playing : !playing;
}
static void picture_failed(PictureSlot *p, Text error) {
    release_pixels(p);
    p->bitmap = (Image){0};
    p->current = p->source;
    p->error = sys.status = error;
    if (p->report) p->signal = EV_ERROR;
}
static void picture_command(u64 key, int command) {
    PictureSlot *p = picture_by_key(key);
    if (!p || !p->motion) return;
    Gif *g = p->motion;
    if (command == GIF_TOGGLE) command = g->ended || g->paused ? GIF_PLAY : GIF_PAUSE;
    g->paused = command != GIF_PLAY;
    if (command == GIF_STOP || (command == GIF_PLAY && g->ended)) {
        g->ended = g->passes = g->wait = 0;
        Text error = gif_first(g, g->id, p->path);
        if (error) picture_failed(p, error);
    }
}
static int picture_step(int ms) {
    int changed = 0;
#if REMOTE_PICTURES || REMOTE_WALLS
    picture_expire(ms);
    changed = picture_wake;
    picture_wake = 0;
#endif
    for (int i = 0; i < PICTURE_COUNT; i++) {
        PictureSlot *p = pictures + i;
        if (!p->active || !p->motion) continue;
        Gif *g = p->motion;
        if (g->paused || g->ended || !g->animated) continue;
        g->wait -= ms;
        // Keep the remaining delay across calls. Bound catch-up work to
        // allow keyboard and pointer input on a slow volume or CPU.
        for (int k = 0; k < 8 && g->wait <= 0; k++) {
            changed = 1;
            Text error = gif_next(g, g->id, p->path);
            if (error) {
                picture_failed(p, error);
                break;
            }
            if (g->ended || !g->animated) break;
        }
        if (p->motion && g->wait < -1000) g->wait = -1000;
    }
    return changed;
}
#endif
#endif
