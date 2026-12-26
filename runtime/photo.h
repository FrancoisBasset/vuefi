#pragma once
// Only the two decoders and pixel conversions used below are enabled.
// The upstream C file is kept intact. See runtime/vendor/README.md.
#define WUFFS_IMPLEMENTATION
#define WUFFS_CONFIG__STATIC_FUNCTIONS
#define WUFFS_CONFIG__AVOID_CPU_ARCH
#define WUFFS_CONFIG__MODULES
#define WUFFS_CONFIG__MODULE__BASE__CORE
#define WUFFS_CONFIG__MODULE__BASE__INTERFACES
#define WUFFS_CONFIG__MODULE__BASE__PIXCONV
#define WUFFS_CONFIG__MODULE__ADLER32
#define WUFFS_CONFIG__MODULE__CRC32
#define WUFFS_CONFIG__MODULE__DEFLATE
#define WUFFS_CONFIG__MODULE__ZLIB
#define WUFFS_CONFIG__MODULE__JPEG
#define WUFFS_CONFIG__MODULE__PNG
#define WUFFS_CONFIG__DST_PIXEL_FORMAT__ENABLE_ALLOWLIST
#define WUFFS_CONFIG__DST_PIXEL_FORMAT__ALLOW_RGBA_NONPREMUL
// This version leaves six optional constructors externally linked even
// in static mode. Give them internal linkage so unused heap APIs drop
// out completely. VueFI initializes caller-owned decoder storage below.
#define PRIVATE_CONSTRUCTOR(type) static struct type##__struct *type##__alloc(void)
PRIVATE_CONSTRUCTOR(wuffs_adler32__hasher);
PRIVATE_CONSTRUCTOR(wuffs_crc32__ieee_hasher);
PRIVATE_CONSTRUCTOR(wuffs_deflate__decoder);
PRIVATE_CONSTRUCTOR(wuffs_zlib__decoder);
PRIVATE_CONSTRUCTOR(wuffs_png__decoder);
PRIVATE_CONSTRUCTOR(wuffs_jpeg__decoder);
#undef PRIVATE_CONSTRUCTOR
#include "vendor/wuffs-v0.4.c"

#define PHOTO_WORK_MAX (16u * 1024 * 1024)
void *memmove(void *dst, const void *src, usize length) {
    u8 *d = dst;
    const u8 *s = src;
    if ((usize)d < (usize)s) {
        for (usize i = 0; i < length; i++)
            d[i] = s[i];
    } else if (d != s) {
        while (length) {
            --length;
            d[length] = s[length];
        }
    }
    return dst;
}
static int photo_more(Reader *r, wuffs_base__io_buffer *src) {
    if (src->meta.closed) return 0;
    wuffs_base__io_buffer__compact(src);
    u64 offset = src->meta.pos + src->meta.wi;
    if (offset >= r->size) return 0;
    u32 count = min_i((int)(r->size - offset), (int)(src->data.len - src->meta.wi));
    if (!count || !reader_read(r, offset, count, src->data.ptr + src->meta.wi)) return 0;
    src->meta.wi += count;
    src->meta.closed = offset + count == r->size;
    return 1;
}
static Text read_photo(Reader *r, Image *target, int id, int jpeg) {
    if (r->size > 16u * 1024 * 1024) return L"Image exceeds 16 MiB";
    // Decoding is synchronous. The decoder and input window are shared,
    // the RGBA result belongs to one slot and the scratch space is transient.
    static union {
        wuffs_png__decoder png;
        wuffs_jpeg__decoder jpeg;
    } codec;
    static u8 window[65536];
    wuffs_base__image_decoder *decoder;
    wuffs_base__status status;
    if (jpeg) {
        status = wuffs_jpeg__decoder__initialize(&codec.jpeg, sizeof(codec.jpeg), WUFFS_VERSION, 0);
        decoder = wuffs_jpeg__decoder__upcast_as__wuffs_base__image_decoder(&codec.jpeg);
    } else {
        status = wuffs_png__decoder__initialize(&codec.png, sizeof(codec.png), WUFFS_VERSION, 0);
        decoder = wuffs_png__decoder__upcast_as__wuffs_base__image_decoder(&codec.png);
    }
    if (status.repr) return L"Image decoder unavailable";
    Text invalid = jpeg ? L"Invalid or unsupported JPEG" : L"Invalid or unsupported PNG";
    wuffs_base__image_config config = wuffs_base__null_image_config();
    wuffs_base__io_buffer input = wuffs_base__ptr_u8__writer(window, sizeof(window));
    if (!photo_more(r, &input)) return invalid;
    for (;;) {
        status = wuffs_base__image_decoder__decode_image_config(decoder, &config, &input);
        if (!status.repr) break;
        if (status.repr != wuffs_base__suspension__short_read || !photo_more(r, &input)) return invalid;
    }
    u32 w = wuffs_base__pixel_config__width(&config.pixcfg);
    u32 h = wuffs_base__pixel_config__height(&config.pixcfg);
    if (!w || !h || w > 4096 || h > 4096 || w * h > BITMAP_PIXELS) return L"Image dimensions too large";
    wuffs_base__range_ii_u64 range = wuffs_base__image_decoder__workbuf_len(decoder);
    if (range.min_incl > range.max_incl || range.min_incl > PHOTO_WORK_MAX)
        return L"Image workspace exceeds 16 MiB";
    u32 work_bytes = range.max_incl < PHOTO_WORK_MAX ? (u32)range.max_incl : PHOTO_WORK_MAX;
    u8 *data = bitmap_alloc(id, 4 * w * h);
    if (!data) return L"Image buffer unavailable";
    u8 *work = bitmap_alloc(-1, work_bytes ? work_bytes : 1);
    if (!work) {
        bitmap_free(data);
        return L"Image workspace unavailable";
    }
    memset(data, 0, 4 * w * h);
    wuffs_base__pixel_config dest = wuffs_base__null_pixel_config();
    wuffs_base__pixel_config__set(&dest, WUFFS_BASE__PIXEL_FORMAT__RGBA_NONPREMUL,
                                  WUFFS_BASE__PIXEL_SUBSAMPLING__NONE, w, h);
    wuffs_base__pixel_buffer buffer = wuffs_base__null_pixel_buffer();
    // Pass the checked dimensions and stride explicitly. This also keeps
    // the generic 128-bit allocation arithmetic out of wasm32.
    status = wuffs_base__pixel_buffer__set_interleaved(
        &buffer, &dest, wuffs_base__make_table_u8(data, 4 * w, h, 4 * w), wuffs_base__empty_slice_u8());
    if (!status.repr) {
        wuffs_base__slice_u8 temp = wuffs_base__make_slice_u8(work, work_bytes);
        do {
            status = wuffs_base__image_decoder__decode_frame(decoder, &buffer, &input,
                                                             WUFFS_BASE__PIXEL_BLEND__SRC, temp, 0);
        } while (status.repr == wuffs_base__suspension__short_read && photo_more(r, &input));
    }
    bitmap_free(work);
    if (status.repr) {
        bitmap_free(data);
        return invalid;
    }
    *target = (Image){w, h, data};
    return 0;
}
