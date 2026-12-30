#pragma once
#include "../buffers.h"
#include "tls/link.h"
// Limit concurrent TLS allocations and wipe live data before returning it.
#define TLS_MEMORY (24u * 1024u * 1024u)
typedef struct TlsBlock {
    usize bytes;
    struct TlsBlock *prev, *next;
    usize spare;
} TlsBlock;
static TlsBlock *tls_blocks;
static usize tls_bytes;
void *vf_calloc(usize count, usize width) {
    if (!width || !count || count > (TLS_MEMORY - sizeof(TlsBlock)) / width) return 0;
    usize n = sizeof(TlsBlock) + count * width;
    TlsBlock *block = 0;
    if (n > TLS_MEMORY - tls_bytes || buffer_alloc(n, (void **)&block)) return 0;
    memset(block, 0, n);
    block->bytes = n;
    if (tls_blocks) tls_blocks->prev = block;
    block->next = tls_blocks;
    tls_blocks = block;
    tls_bytes += n;
    return block + 1;
}
void vf_free(void *ptr) {
    if (!ptr) return;
    TlsBlock *b = (TlsBlock *)ptr - 1;
    if (b->prev)
        b->prev->next = b->next;
    else
        tls_blocks = b->next;
    if (b->next) b->next->prev = b->prev;
    tls_bytes -= b->bytes;
    net_clear(b, b->bytes);
    buffer_free(b);
}
int strcmp(const char *a, const char *b) {
    while (*a && *a == *b) {
        a++;
        b++;
    }
    return (u8)*a - (u8)*b;
}
char *strchr(const char *s, int c) {
    do {
        if ((u8)*s == (u8)c) return (char *)s;
    } while (*s++);
    return 0;
}
int vf_calendar(int *year, int *month, int *day, int *hour, int *minute, int *second, int *zone) {
    Time t = {0};
#if NET_ACER_APP
    if (!session_time(&t)) return 0;
#else
    if (!st->runtime || !st->runtime->time || st->runtime->time(&t, 0)) return 0;
#endif
    *year = t.year;
    *month = t.month;
    *day = t.day;
    *hour = t.hour;
    *minute = t.minute;
    *second = t.second;
    // With no zone information the RTC is assumed to be set to UTC.
    *zone = t.zone == 2047 ? 0 : t.zone;
    return 1;
}
unsigned vf_clock(void) {
    return net.now;
}
static void secure_drivers(void) {
#if !NET_ACER_APP
    static int tried;
    if (tried) return;
    tried = 1;
    if (!bs->connect || protocol(0, &random_id) || cpu_random()) return;
    // On the USB fast path OVMF may not have attached the Virtio RNG yet.
    Handle *list = 0;
    u64 count = 0;
    if (bs->handles(2, &pci_io_id, 0, &count, &list)) return;
    for (u64 i = 0; i < count; i++) {
        PciIo *io = protocol(list[i], &pci_io_id);
        u32 id;
        if (io && io->config && !io->config(io, 2, 0, 1, &id) && (id == 0x10051af4 || id == 0x10441af4))
            bs->connect(list[i], 0, 0, 1);
    }
    bs->free(list);
#endif
}
static int secure_connect(WebRequest *r) {
    secure_drivers();
    int status = vf_tls_connect(r->channel, r->url.host);
    Text error;
    switch (status) {
    case TLS_AGAIN:
        return 0;
    case TLS_READY:
        return 1;
    case TLS_NO_ENTROPY:
        error = L"HTTPS needs a firmware RNG or CPU random generator";
        break;
    case TLS_NO_CLOCK:
        error = L"Cannot read the firmware clock for HTTPS";
        break;
    case TLS_NO_ROOTS:
        error = L"No usable trusted certificate authority";
        break;
    case TLS_UNKNOWN_ISSUER:
        error = L"Untrusted HTTPS certificate issuer";
        break;
    case TLS_WRONG_HOST:
        error = L"HTTPS certificate hostname mismatch";
        break;
    case TLS_TIME_INVALID:
        error = L"HTTPS certificate date invalid. Check the firmware clock";
        break;
    case TLS_CERTIFICATE_REJECTED:
        error = L"HTTPS certificate rejected";
        break;
    case TLS_NO_MEMORY:
        error = L"Cannot initialize HTTPS session";
        break;
    default:
        error = L"TLS handshake or certificate verification failed";
        break;
    }
    int detail = vf_tls_error();
    if (detail < 0) {
        static u16 reasons[VF_CHANNELS][144];
        u16 *dst = reasons[r->channel];
        copy(dst, error, 120);
        int n = length(dst);
        dst[n++] = ' ';
        dst[n++] = '(';
        dst[n++] = '0';
        dst[n++] = 'x';
        for (int shift = 12; shift >= 0; shift -= 4)
            dst[n++] = L"0123456789ABCDEF"[(-(unsigned)detail >> shift) & 15];
        dst[n++] = ')';
        dst[n] = 0;
        error = dst;
    }
    web_fail(r, error);
    return 0;
}
static void secure_stop(int id) {
    vf_tls_stop(id);
}
static void secure_shutdown(void) {
    vf_tls_free();
    while (tls_blocks)
        vf_free(tls_blocks + 1);
}
static int secure_read(WebRequest *r, u8 *dst, int size) {
    int n = vf_tls_read(r->channel, dst, size);
    if (n < -1) web_fail(r, L"HTTPS transfer interrupted");
    return n;
}
static int secure_write(WebRequest *r, const u8 *ptr, int size) {
    int n = vf_tls_write(r->channel, ptr, size);
    if (n < 0) web_fail(r, L"HTTPS write failed");
    return n;
}
