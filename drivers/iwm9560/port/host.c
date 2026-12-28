/* SPDX-License-Identifier: GPL-2.0-only */
#include "includes.h"
#include "common.h"
#include "eloop.h"
#include "crypto/md5.h"
#include "crypto/aes_wrap.h"
#include "crypto/crypto.h"
#include "driver.h"

int firmware_valid(const u8 *data, size_t size) {
    static const u8 expected[] = {0x9a, 0x0c, 0x5d, 0x93, 0x86, 0x46, 0x94, 0x2f, 0x97, 0x98, 0xe6,
                                  0x21, 0x25, 0x79, 0xc2, 0x57, 0x71, 0xe4, 0xbb, 0x44, 0x30, 0x1c,
                                  0xd4, 0x09, 0xb8, 0x2a, 0xbe, 0x36, 0x1c, 0xa2, 0xc3, 0xe0};
    u8 digest[32];
    return size == FW_SIZE && !sha256_vector(1, &data, &size, digest) &&
           fmemeq(digest, expected, sizeof digest);
}

// hostap owns its allocations. Keep their size so even a plain os_free()
// erases any PMK, key data or handshake buffers before FreePool.
void *os_malloc(size_t n) {
    if (n > 1024 * 1024) return NULL;
    size_t *base = pool(sizeof(size_t) + n);
    if (!base) return NULL;
    *base = n;
    return base + 1;
}
void os_free(void *ptr) {
    if (!ptr) return;
    size_t *base = (size_t *)ptr - 1;
    wipe(ptr, *base);
    discard(base);
}
void *os_zalloc(size_t n) {
    void *p = os_malloc(n);
    if (p) fmemset(p, 0, n);
    return p;
}
void *os_memdup(const void *src, size_t n) {
    void *p = os_malloc(n);
    if (p) fmemcpy(p, src, n);
    return p;
}
void *os_realloc(void *ptr, size_t n) {
    void *out = os_malloc(n);
    if (out && ptr) {
        size_t old = ((size_t *)ptr)[-1];
        fmemcpy(out, ptr, old < n ? old : n);
        os_free(ptr);
    }
    return out;
}
void forced_memzero(void *p, size_t n) {
    wipe(p, n);
}
void *os_memcpy(void *dst, const void *src, size_t n) {
    fmemcpy(dst, src, n);
    return dst;
}
void *os_memset(void *dst, int c, size_t n) {
    fmemset(dst, (u8)c, n);
    return dst;
}
void *os_memmove(void *dst, const void *src, size_t n) {
    u8 *d = dst;
    const u8 *s = src;
    if ((uintptr_t)d <= (uintptr_t)s)
        fmemcpy(d, s, n);
    else
        while (n) {
            --n;
            d[n] = s[n];
        }
    return dst;
}
int os_memcmp(const void *a, const void *b, size_t n) {
    const u8 *x = a, *y = b;
    for (size_t i = 0; i < n; ++i)
        if (x[i] != y[i]) return x[i] - y[i];
    return 0;
}
size_t os_strlen(const char *s) {
    size_t n = 0;
    while (s[n])
        ++n;
    return n;
}
int os_get_random(u8 *out, size_t n) {
    return entropy(out, n) ? 0 : -1;
}
#ifndef IWM_HOST_TEST
void *memcpy(void *d, const void *s, size_t n) {
    return os_memcpy(d, s, n);
}
void *memset(void *d, int v, size_t n) {
    return os_memset(d, v, n);
}
void *memmove(void *d, const void *s, size_t n) {
    return os_memmove(d, s, n);
}
int memcmp(const void *x, const void *y, size_t n) {
    return os_memcmp(x, y, n);
}
#ifdef IWM_STATION
typedef size_t usize;
#include "net/libc.h"
#else
size_t strlen(const char *s) {
    return os_strlen(s);
}
#endif
#endif

// PSK only. No preauthentication, PMKSA roaming or scheduled PTK refresh.
// The deadline belongs to the polled association task.
int eloop_register_timeout(unsigned sec, unsigned us, eloop_timeout_handler handler, void *owner, void *arg) {
    return -1;
}
int eloop_cancel_timeout(eloop_timeout_handler handler, void *owner, void *arg) {
    return 0;
}

// The accepted PSK/CCMP descriptor uses HMAC-SHA1. Reject other suites even
// if requested by a peer claiming a different EAPOL-Key descriptor version.
int hmac_md5(const u8 *key, size_t k, const u8 *data, size_t n, u8 *mac) {
    return -1;
}
int omac1_aes_128(const u8 *key, const u8 *data, size_t n, u8 *mac) {
    return -1;
}

#include "wpabuf.h"
void *wpabuf_put(struct wpabuf *b, size_t n) {
    if (b->used > b->size || n > b->size - b->used) return NULL;
    u8 *out = b->buf + b->used;
    b->used += n;
    return out;
}
char *os_strdup(const char *s) {
    return os_memdup(s, os_strlen(s) + 1);
}
int os_strcmp(const char *s, const char *t) {
    while (*s && *s == *t) {
        ++s;
        ++t;
    }
    return (u8)*s - (u8)*t;
}
// This build exposes no status dump, PMKSA listing, or debug logging.
int os_snprintf(char *dst, size_t n, const char *format, ...) {
    if (n) *dst = 0;
    return -1;
}
