/* SPDX-License-Identifier: GPL-2.0-only */
// The firmware blob, scan results and hostap data live in the EFI image's
// private, non-DMA storage. Keep allocation metadata outside the payload.
// At most 256 live allocations. First fit, sorted by start address.
#include "native.h"

static _Alignas(16) u8 arena[2 * 1024 * 1024];
typedef struct {
    u32 start, end;
} Region;
static Region used[256];
static unsigned count;
static int fault;

void *pool(size_t n) {
    if (!n || n > sizeof arena || count == COUNT(used) || fault) return NULL;
    n = (n + 15u) & ~(size_t)15u;
    u32 offset = 0;
    unsigned i = 0;
    while (i < count && used[i].start - offset < n)
        offset = used[i++].end;
    if (sizeof arena - offset < n) return NULL;
    for (unsigned j = count; j > i; --j)
        used[j] = used[j - 1];
    used[i] = (Region){offset, offset + (u32)n};
    count++;
    return arena + offset;
}
void discard(void *ptr) {
    if (!ptr) return;
    for (unsigned i = 0; i < count; ++i) {
        if (arena + used[i].start != ptr) continue;
        wipe(ptr, used[i].end - used[i].start);
        --count;
        for (; i < count; ++i)
            used[i] = used[i + 1];
        return;
    }
    fault = 1;
}
int pool_fault(void) {
    return fault;
}
void pool_clear(void) {
    wipe(arena, sizeof arena);
    wipe(used, sizeof used);
    count = 0;
}
