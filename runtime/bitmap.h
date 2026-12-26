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
    const Image *source, *current;
    Image bitmap;
} PictureSlot;
static PictureSlot pictures[PICTURE_COUNT];
#if BITMAP_COUNT
#define BITMAP_PIXELS 2097152
static u8 *bitmap_alloc(int id, u32 bytes);
static void bitmap_free(const u8 *bytes);
#include "photo.h"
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
static Text open_bitmap(Text path, Image *target, int id) {
    int jpg = valid_file(path, L"jpg") || valid_file(path, L"jpeg"), png = valid_file(path, L"png");
    if (!jpg && !png && !valid_file(path, L"bmp")) return L"Use an absolute BMP, PNG or JPEG path";
    Reader r;
    if (!reader_open(&r, path)) return L"Image file missing";
    Text error = jpg || png ? read_photo(&r, target, id, jpg) : read_bitmap(&r, target, id);
    reader_close(&r);
    return error;
}
#endif
static void release_picture(PictureSlot *p) {
#if BITMAP_COUNT
    if (p->bitmap.rgba) bitmap_free(p->bitmap.rgba);
#endif
    memset(p, 0, sizeof(*p));
}
static void picture_begin(void) {
    for (int i = 0; i < PICTURE_COUNT; i++)
        pictures[i].active = 0;
}
static void picture_end(void) {
    for (int i = 0; i < PICTURE_COUNT; i++)
        if (!pictures[i].active && pictures[i].key) release_picture(pictures + i);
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
            p->error = open_bitmap(file, &p->bitmap, id);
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
    return field == 0 ? p->current->width : field == 1 ? p->current->height : 1;
}
#endif
