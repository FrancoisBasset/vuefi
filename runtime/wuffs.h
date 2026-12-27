#pragma once
// Select only the decoders and pixel formats used by the linked readers.
// The upstream C file is kept intact. See runtime/vendor/README.md.
#define WUFFS_IMPLEMENTATION
#define WUFFS_CONFIG__STATIC_FUNCTIONS
#define WUFFS_CONFIG__AVOID_CPU_ARCH
#define WUFFS_CONFIG__MODULES
#define WUFFS_CONFIG__MODULE__BASE__CORE
#define WUFFS_CONFIG__MODULE__BASE__INTERFACES
#define WUFFS_CONFIG__MODULE__BASE__PIXCONV
#define WUFFS_CONFIG__MODULE__JPEG
#if BITMAP_COUNT
#define WUFFS_CONFIG__MODULE__ADLER32
#define WUFFS_CONFIG__MODULE__CRC32
#define WUFFS_CONFIG__MODULE__DEFLATE
#define WUFFS_CONFIG__MODULE__ZLIB
#define WUFFS_CONFIG__MODULE__PNG
#define WUFFS_CONFIG__MODULE__GIF
#define WUFFS_CONFIG__MODULE__LZW
#define WUFFS_CONFIG__DST_PIXEL_FORMAT__ALLOW_RGBA_NONPREMUL
#endif
#if USE_MJPEG
#define WUFFS_CONFIG__DST_PIXEL_FORMAT__ALLOW_BGR_565
#endif
#define WUFFS_CONFIG__DST_PIXEL_FORMAT__ENABLE_ALLOWLIST
// This version leaves optional constructors externally linked even
// in static mode. Give them internal linkage so unused heap APIs drop
// out completely. VueFI initializes caller-owned decoder storage below.
#define PRIVATE_CONSTRUCTOR(type) static struct type##__struct *type##__alloc(void)
#if BITMAP_COUNT
PRIVATE_CONSTRUCTOR(wuffs_adler32__hasher);
PRIVATE_CONSTRUCTOR(wuffs_crc32__ieee_hasher);
PRIVATE_CONSTRUCTOR(wuffs_deflate__decoder);
PRIVATE_CONSTRUCTOR(wuffs_zlib__decoder);
PRIVATE_CONSTRUCTOR(wuffs_png__decoder);
PRIVATE_CONSTRUCTOR(wuffs_gif__decoder);
PRIVATE_CONSTRUCTOR(wuffs_lzw__decoder);
#endif
PRIVATE_CONSTRUCTOR(wuffs_jpeg__decoder);
#undef PRIVATE_CONSTRUCTOR
#include "vendor/wuffs-v0.4.c"

#include "codec.h"
