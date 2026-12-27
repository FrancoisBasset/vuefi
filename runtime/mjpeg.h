#pragma once
#include "wuffs.h"

// VFM3 stores independent baseline JPEGs in its directory. Decode straight
// to the same RGB565 buffer as VFM1 and VFM2. The lower-quality option uses
// nearest-neighbor chroma upsampling and no full-frame work buffer.
static int jpeg_frame(u16 *out, u32 width, u32 height, const u8 *ptr, u32 length) {
    static wuffs_jpeg__decoder decoder;
    if (length < 4 || (length & 1) || ptr[0] != 255 || ptr[1] != 216) return 0;
    u32 end = length - (ptr[length - 1] == 0);
    if (ptr[end - 2] != 255 || ptr[end - 1] != 217) return 0;
    wuffs_base__status status = wuffs_jpeg__decoder__initialize(
        &decoder, sizeof(decoder), WUFFS_VERSION, WUFFS_INITIALIZE__LEAVE_INTERNAL_BUFFERS_UNINITIALIZED);
    if (status.repr) return 0;
    status = wuffs_jpeg__decoder__set_quirk_u64(&decoder, WUFFS_JPEG__QUIRK_REJECT_PROGRESSIVE_JPEGS, 1);
    if (status.repr) return 0;
    status = wuffs_jpeg__decoder__set_quirk_u64(&decoder, WUFFS_BASE__QUIRK_QUALITY,
                                                WUFFS_BASE__QUIRK_QUALITY__VALUE__LOWER_QUALITY);
    if (status.repr) return 0;
    wuffs_base__io_buffer input = wuffs_base__ptr_u8__reader((u8 *)ptr, end, 1);
    wuffs_base__image_config config = wuffs_base__null_image_config();
    status = wuffs_jpeg__decoder__decode_image_config(&decoder, &config, &input);
    if (status.repr || wuffs_base__pixel_config__width(&config.pixcfg) != width ||
        wuffs_base__pixel_config__height(&config.pixcfg) != height ||
        wuffs_jpeg__decoder__workbuf_len(&decoder).min_incl)
        return 0;
    wuffs_base__pixel_config dest = wuffs_base__null_pixel_config();
    wuffs_base__pixel_config__set(&dest, WUFFS_BASE__PIXEL_FORMAT__BGR_565,
                                  WUFFS_BASE__PIXEL_SUBSAMPLING__NONE, width, height);
    wuffs_base__pixel_buffer buffer = wuffs_base__null_pixel_buffer();
    status = wuffs_base__pixel_buffer__set_interleaved(
        &buffer, &dest, wuffs_base__make_table_u8((u8 *)out, 2 * width, height, 2 * width),
        wuffs_base__empty_slice_u8());
    if (status.repr) return 0;
    status = wuffs_jpeg__decoder__decode_frame(&decoder, &buffer, &input, WUFFS_BASE__PIXEL_BLEND__SRC,
                                               wuffs_base__empty_slice_u8(), 0);
    return !status.repr && input.meta.ri == end;
}
