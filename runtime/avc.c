#include "avc.h"
#include <stddef.h>
// One arena holds the entire decoder graph. A single fixed SPS/PPS
// stays in force until a seek resets the graph or the file closes.
static void *pool_get(size_t n);
static void pool_release(void *p);
#include <stdlib.h>
#define malloc pool_get
#define free pool_release
#include "vendor/avc/h264bsd_byte_stream.c"
#include "vendor/avc/h264bsd_cavlc.c"
#include "vendor/avc/h264bsd_conceal.c"
#include "vendor/avc/h264bsd_deblocking.c"
#include "vendor/avc/h264bsd_decoder.c"
#include "vendor/avc/h264bsd_dpb.c"
#include "vendor/avc/h264bsd_image.c"
#include "vendor/avc/h264bsd_inter_prediction.c"
#include "vendor/avc/h264bsd_intra_prediction.c"
#include "vendor/avc/h264bsd_macroblock_layer.c"
#include "vendor/avc/h264bsd_nal_unit.c"
#include "vendor/avc/h264bsd_neighbour.c"
#include "vendor/avc/h264bsd_pic_order_cnt.c"
#include "vendor/avc/h264bsd_pic_param_set.c"
#include "vendor/avc/h264bsd_reconstruct.c"
#include "vendor/avc/h264bsd_seq_param_set.c"
#include "vendor/avc/h264bsd_slice_data.c"
#include "vendor/avc/h264bsd_slice_group_map.c"
#include "vendor/avc/h264bsd_slice_header.c"
#include "vendor/avc/h264bsd_storage.c"
#include "vendor/avc/h264bsd_stream.c"
#include "vendor/avc/h264bsd_transform.c"
#include "vendor/avc/h264bsd_util.c"
#include "vendor/avc/h264bsd_vlc.c"
#include "vendor/avc/h264bsd_vui.c"
#undef malloc
#undef free
typedef struct {
    storage_t d;
    unsigned used, size, width, height, prefix;
} AvcState;
_Static_assert(sizeof(mbStorage_t) <= 256, "Revisit the macroblock budget");
// Decode runs synchronously on the display thread. The sound service
// never calls this codec. The pointer is cleared after every operation.
static AvcState *current;
static void *pool_get(size_t n) {
    if (!current || !n || current->used > current->size || n > current->size - current->used) return NULL;
    unsigned start = current->used;
    current->used = (start + (unsigned)n + 15u) & ~15u;
    return (u8 *)current + start;
}
static void pool_release(void *ptr) {
    (void)ptr;
}

static int avc_config_unit(AvcState *a, unsigned char *data, unsigned n, int type) {
    if (n < 2 || (data[0] & 0x9f) != type) return 0;
    u32 count = 0;
    return h264bsdDecode(&a->d, data, n, 0, &count) == H264BSD_RDY && count == n;
}

static int avc_config(AvcState *a, u8 *p, u32 n) {
    if (n < 12 || p[0] != 1 || p[1] != 66 || (p[4] & 0xfc) != 0xfc || p[5] != 0xe1) return 0;
    a->prefix = (p[4] & 3) + 1;
    if (a->prefix == 3 || h264bsdInit(&a->d, 1) != HANTRO_OK) return 0;
    u32 sn = (p[6] << 8) | p[7];
    if (sn < 4 || sn > n - 11 || p[9] != 66 || !avc_config_unit(a, p + 8, sn, 7)) return 0;
    n -= sn + 8;
    p += sn + 8;
    if (p[0] != 1 || ((u32)p[1] << 8 | p[2]) != n - 3 || !avc_config_unit(a, p + 3, n - 3, 8)) return 0;
    const picParamSet_t *pic = NULL;
    for (int i = 0; i < MAX_NUM_PIC_PARAM_SETS; i++)
        if (a->d.pps[i]) pic = a->d.pps[i];
    if (!pic || pic->numSliceGroups != 1) return 0;
    const seqParamSet_t *s = a->d.sps[pic->seqParameterSetId];
    if (!s || s->profileIdc != 66 || s->numRefFrames > 4 || !s->picWidthInMbs || !s->picHeightInMbs ||
        s->picWidthInMbs != (a->width + 15) / 16 || s->picHeightInMbs != (a->height + 15) / 16)
        return 0;
    u32 left = s->frameCropLeftOffset, right = s->frameCropRightOffset;
    u32 top = s->frameCropTopOffset, bottom = s->frameCropBottomOffset;
    if (left > 7 || right > 7 || top > 7 || bottom > 7 ||
        s->picWidthInMbs * 16 != a->width + 2 * (left + right) ||
        s->picHeightInMbs * 16 != a->height + 2 * (top + bottom))
        return 0;
    return h264bsdCheckValidParamSets(&a->d) != 0;
}
int avc_start(void *space, unsigned capacity, unsigned width, unsigned height, u8 *config, unsigned length) {
    if (!space || !width || !height || width > 1920 || height > 1920 || ((width | height) & 1)) return 0;
    unsigned blocks = ((width + 15) / 16) * ((height + 15) / 16);
    if (blocks > AVC_MAX_BLOCKS || capacity < AVC_RESERVE(blocks)) return 0;
    AvcState *a = space;
    a->used = (sizeof(*a) + 15u) & ~15u;
    a->size = AVC_RESERVE(blocks);
    a->width = width;
    a->height = height;
    current = a;
    int success = avc_config(a, config, length);
    current = NULL;
    return success;
}
static int avc_units(AvcState *a, u8 *p, u32 n, u32 id, int key, AvcSurface *out) {
    u32 ready = 0, count = 0;
    while (n) {
        if (++count > 128 || n < a->prefix) return 0;
        u32 size = 0;
        for (u32 j = 0; j < a->prefix; j++)
            size = (size << 8) | p[j];
        n -= a->prefix;
        p += a->prefix;
        if (!size || size > n || (p[0] & 128)) return 0;
        u32 type = p[0] & 31;
        if (type == 1 || type == 5) {
            if (ready || size < 2 || ((type == 5) != key)) return 0;
            u32 consumed = 0;
            u32 r = h264bsdDecode(&a->d, p, size, id, &consumed);
            if (r == H264BSD_HDRS_RDY && !consumed) r = h264bsdDecode(&a->d, p, size, id, &consumed);
            if (consumed != size || (r != H264BSD_RDY && r != H264BSD_PIC_RDY)) return 0;
            ready = r == H264BSD_PIC_RDY;
        } else if (type != 6 && type != 9 && type != 10 && type != 11 && type != 12)
            return 0;
        n -= size;
        p += size;
    }
    if (!ready) return 0;
    u32 actual = 0, isIdr = 0, errors = 0;
    const u8 *frame = h264bsdNextOutputPicture(&a->d, &actual, &isIdr, &errors);
    if (!frame || errors || actual != id || !!isIdr != key) return 0;
    const seqParamSet_t *s = a->d.activeSps;
    if (!s || s->picWidthInMbs != (a->width + 15) / 16 || s->picHeightInMbs != (a->height + 15) / 16)
        return 0;
    u32 pitch = s->picWidthInMbs * 16, total = pitch * s->picHeightInMbs * 16;
    u32 x = s->frameCropLeftOffset * 2, y = s->frameCropTopOffset * 2;
    out->y = frame + y * pitch + x;
    out->u = frame + total + (y / 2) * (pitch / 2) + x / 2;
    out->v = out->u + total / 4;
    out->pitch = pitch;
    out->width = a->width;
    out->height = a->height;
    out->full = h264bsdVideoRange(&a->d);
    out->matrix = h264bsdMatrixCoefficients(&a->d);
    return 1;
}
int avc_decode(void *space, u8 *packet, unsigned size, unsigned id, int key, AvcSurface *out) {
    AvcState *a = space;
    current = a;
    int success = avc_units(a, packet, size, id, key, out);
    current = NULL;
    return success;
}

// YUV 4:2:0 to the display's RGB565 surface. Reuse the three chroma
// terms for the four corresponding luma samples. Fixed-point BT.601
// and BT.709 paths share the same rounding on both compilation targets.
static inline unsigned avc_color(int value) {
    return value < 0 ? 0u : (value >= 65536 ? 255u : (unsigned)value >> 8);
}
static inline u16 avc_rgb565(int y, int r, int g, int b) {
    // Round to the nearest representable color. Over all byte values these
    // shifts give round(c * 31 / 255) and round(c * 63 / 255) exactly.
    unsigned red = (avc_color(y + r) * 249 + 1024) >> 11;
    unsigned green = (avc_color(y + g) * 253 + 512) >> 10;
    unsigned blue = (avc_color(y + b) * 249 + 1024) >> 11;
    return (u16)((red << 11) | (green << 5) | blue);
}
int avc_rgb(const AvcSurface *f, u16 *pixels, unsigned matrix, unsigned range) {
    if (!matrix) matrix = f->matrix;
    if (matrix != 1 && matrix != 2 && matrix != 5 && matrix != 6) return 0;
    int hd = matrix == 1, full = range ? range == 2 : f->full;
    int ym = full ? 256 : 298, shift = 128 - (full ? 0 : 16 * ym);
    int rv = hd ? (full ? 403 : 459) : (full ? 359 : 409);
    int gu = hd ? (full ? 48 : 55) : (full ? 88 : 100);
    int gv = hd ? (full ? 120 : 136) : (full ? 183 : 208);
    int bu = hd ? (full ? 475 : 541) : (full ? 454 : 516);
    for (u32 row = 0; row < f->height; row += 2) {
        const u8 *y = f->y + row * f->pitch;
        u16 *dst = pixels + row * f->width;
        for (u32 x = 0; x < f->width; x += 2) {
            u32 chroma = row * f->pitch / 4 + x / 2;
            int u = (int)f->u[chroma] - 128, v = (int)f->v[chroma] - 128;
            int r = shift + rv * v, g = shift - gu * u - gv * v, b = shift + bu * u;
            dst[x] = avc_rgb565(ym * y[x], r, g, b);
            dst[x + 1] = avc_rgb565(ym * y[x + 1], r, g, b);
            dst[x + f->width] = avc_rgb565(ym * y[x + f->pitch], r, g, b);
            dst[x + f->width + 1] = avc_rgb565(ym * y[x + f->pitch + 1], r, g, b);
        }
    }
    return 1;
}
