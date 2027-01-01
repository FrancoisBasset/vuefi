// SPDX-License-Identifier: MIT
#pragma once
// Private, single-threaded heap over either a static preview buffer or
// LoaderData reserved before the final memory map. No calls to firmware.
// Keep regions independent even if two allocations happen to be adjacent.
typedef struct PoolSpan PoolSpan;
struct PoolSpan {
    _Alignas(16) usize size;
    PoolSpan *next;
};
typedef struct {
    u8 *base;
    usize bytes;
    PoolSpan *free;
} AppRegion;
_Static_assert(sizeof(PoolSpan) == 16, "allocation alignment on wasm32 and x64");

static int region_init(AppRegion *r, void *memory, usize size) {
    usize skip = (16 - ((usize)memory & 15)) & 15;
    if (!memory || size < skip + 32) return 0;
    r->base = (u8 *)memory + skip;
    r->bytes = (size - skip) & ~(usize)15;
    r->free = (PoolSpan *)r->base;
    *r->free = (PoolSpan){r->bytes, 0};
    return 1;
}
static void *region_take(AppRegion *r, usize bytes) {
    if (!bytes || bytes > r->bytes) return 0;
    usize need = sizeof(PoolSpan) + ((bytes + 15) & ~(usize)15);
    for (PoolSpan **at = &r->free; *at; at = &(*at)->next) {
        PoolSpan *p = *at;
        if (p->size < need) continue;
        if (p->size - need >= 32) {
            PoolSpan *tail = (PoolSpan *)((u8 *)p + need);
            *tail = (PoolSpan){p->size - need, p->next};
            *at = tail;
            p->size = need;
        } else
            *at = p->next;
        p->next = p;
        return p + 1;
    }
    return 0;
}
static int region_return(AppRegion *r, void *ptr) {
    usize offset = (usize)ptr - (usize)r->base;
    if ((offset & 15) || offset < sizeof(PoolSpan) || offset >= r->bytes) return 0;
    PoolSpan *p = (PoolSpan *)ptr - 1;
    if (p->next != p || (p->size & 15) || p->size < 32 || p->size > r->bytes - offset + sizeof *p) return 0;
    PoolSpan *prev = 0, **at = &r->free;
    while (*at && (usize)*at < (usize)p) {
        prev = *at;
        at = &prev->next;
    }
    PoolSpan *next = *at;
    if (next && (u8 *)p + p->size == (u8 *)next) {
        p->size += next->size;
        next = next->next;
    }
    p->next = next;
    if (prev && (u8 *)prev + prev->size == (u8 *)p) {
        prev->size += p->size;
        prev->next = next;
    } else
        *at = p;
    return 1;
}
