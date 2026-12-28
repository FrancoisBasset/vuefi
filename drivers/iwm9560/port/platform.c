/* SPDX-License-Identifier: GPL-2.0-only */
#include "driver.h"

Boot *boot;
Handle image;
BLOB g_fwblob;
UCHAR g_mymac[6];

void wipe(void *data, size_t n) {
    volatile u8 *p = data;
    while (n--)
        *p++ = 0;
}
#ifndef IWM_STATION
void *pool(size_t n) {
    void *p = NULL;
    if (!n || boot->alloc(4, n, &p)) return NULL;
    return p;
}
void discard(void *ptr) {
    if (ptr) boot->free(ptr);
}
#endif
void *interface(Handle handle, const Guid *guid) {
    void *p = NULL;
    if (!boot) return NULL;
    Status s = handle ? boot->protocol(handle, guid, &p) : boot->locate(guid, NULL, &p);
    return s ? NULL : p;
}
ULONG u32_div(ULONG n, ULONG d) {
    return d ? n / d : 0;
}
USHORT get16(const u8 *p) {
    return p[0] | p[1] << 8;
}
ULONG get32(const u8 *p) {
    return get16(p) | (u32)get16(p + 2) << 16;
}
void put16(u8 *p, USHORT value) {
    p[0] = value;
    p[1] = value >> 8;
}
void put32(u8 *p, ULONG value) {
    put16(p, value);
    put16(p + 2, value >> 16);
}
void fmemset(void *dst, u8 v, size_t n) {
    u8 *p = dst;
    while (n--)
        *p++ = v;
}
void fmemcpy(void *dst, const void *src, size_t n) {
    u8 *d = dst;
    const u8 *s = src;
    while (n--)
        *d++ = *s++;
}
int fmemeq(const void *a, const void *b, size_t n) {
    const u8 *x = a, *y = b;
    while (n--)
        if (*x++ != *y++) return 0;
    return 1;
}

#ifndef IWM_TEST_ENTROPY
// No time-based fallback for station nonces.
int entropy(u8 *out, size_t n) {
#ifndef IWM_STATION
    RandomProtocol *rng = interface(NULL, &random_id);
    if (rng && rng->fill && !rng->fill(rng, NULL, n, out)) return 1;
#endif
    u32 a = 1, b, c, d;
    __asm__ volatile("cpuid" : "+a"(a), "=b"(b), "=c"(c), "=d"(d) : "c"(0));
    if (!(c & (1u << 30))) return 0;
    while (n) {
        u64 value;
        u8 ok = 0;
        for (int i = 0; i < 16 && !ok; ++i)
            __asm__ volatile("rdrand %0; setc %1" : "=r"(value), "=qm"(ok)::"cc");
        if (!ok) return 0;
        size_t count = n < sizeof value ? n : sizeof value;
        fmemcpy(out, &value, count);
        out += count;
        n -= count;
    }
    return 1;
}

#endif

#if !defined(IWM_TEST_CLOCK) && !defined(IWM_STATION)
static u64 start, ticks_ms;
int clock_start(void) {
    // Median of three samples guards against an SMI in the calibration window.
    u64 t[3];
    for (int i = 0; i < 3; i++) {
        start = __builtin_ia32_rdtsc();
        if (boot->stall(2000)) return 0;
        t[i] = (__builtin_ia32_rdtsc() - start) / 2;
    }
    if (t[0] > t[1]) {
        u64 swap = t[0];
        t[0] = t[1];
        t[1] = swap;
    }
    ticks_ms = t[2] < t[0] ? t[0] : t[2] > t[1] ? t[1] : t[2];
    return ticks_ms > 10000 && ticks_ms < 20000000;
}
ULONG dd_ms(void) {
    return (ULONG)((__builtin_ia32_rdtsc() - start) / ticks_ms);
}
void dd_iodelay(ULONG us) {
    boot->stall(us);
}
void dd_msleep(USHORT ms) {
    dd_iodelay((ULONG)ms * 1000);
}
#endif

int blob_read(const BLOB *b, ULONG off, u8 *out, USHORT n) {
    if (!b->done || off > b->len || n > b->len - off) return -1;
    fmemcpy(out, b->data + off, n);
    return 0;
}
ULONG blob_rd32(const BLOB *b, ULONG off) {
    if (!b->done || off > b->len || 4 > b->len - off) return 0;
    return get32(b->data + off);
}
Status read_firmware(Handle device) {
    Volume *v = device ? interface(device, &volume_id) : NULL;
    File *root, *file;
    if (!v || v->root(v, &root)) return NOT_FOUND;
    Status s = root->open(root, &file, L"\\EFI\\IWM9.UC", 1, 0);
    root->close(root);
    if (s) return NOT_FOUND;
    u8 *data = pool(FW_SIZE + 1);
    if (data) {
        u64 total = 0;
        while (total <= FW_SIZE) {
            u64 n = FW_SIZE + 1 - total;
            s = file->read(file, &n, data + total);
            if (s || !n) break;
            total += n;
        }
        if (!s && !firmware_valid(data, total)) s = SECURITY;
        if (!s)
            g_fwblob = (BLOB){.len = FW_SIZE, .done = 1, .data = data};
        else
            discard(data);
    } else
        s = NO_MEMORY;
    file->close(file);
    return s;
}
void drop_firmware(void) {
    discard((void *)g_fwblob.data);
    g_fwblob = (BLOB){0};
}
