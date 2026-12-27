/* SPDX-License-Identifier: GPL-2.0-only */
// Freestanding replacement for hostap's OS-specific utils/includes.h.
#pragma once
#include <stddef.h>
#include <stdint.h>
#include <stdbool.h>
#include <stdarg.h>
#include <limits.h>
#define CONFIG_NO_STDOUT_DEBUG
#define CONFIG_NO_WPA_MSG
#define CONFIG_NO_RANDOM_POOL
#define CONFIG_NO_RC4
#define CONFIG_NO_TKIP
#define CONFIG_NO_ACCOUNTING
#define OS_NO_C_LIB_DEFINES
#define CONFIG_SHA256
#define CONFIG_SHA1
#define CONFIG_AES
#define CONFIG_AES_WRAP
#ifndef __linux__
#define __BYTE_ORDER 1234
#define __LITTLE_ENDIAN 1234
#define __BIG_ENDIAN 4321
#define bswap_16 __builtin_bswap16
#define bswap_32 __builtin_bswap32
#define bswap_64 __builtin_bswap64
#endif
#ifdef _MSC_VER
#undef _MSC_VER
#endif
typedef ptrdiff_t ssize_t;
void *memcpy(void *, const void *, size_t);
void *memmove(void *, const void *, size_t);
void *memset(void *, int, size_t);
int memcmp(const void *, const void *, size_t);
size_t strlen(const char *);
typedef struct IwmFile FILE;
void free(void *);
#define CONFIG_CRYPTO_INTERNAL
