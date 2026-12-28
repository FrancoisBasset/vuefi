// SPDX-License-Identifier: MIT
#pragma once
#include "types.h"
#include "efi.h"
#include "measure.h"

#ifndef IWM_STATION
void *memcpy(void *dst, const void *src, size_t n) {
    u8 *d = dst;
    for (size_t i = 0; i < n; ++i)
        d[i] = ((const u8 *)src)[i];
    return dst;
}
void *memset(void *dst, int value, size_t n) {
    u8 *d = dst;
    for (size_t i = 0; i < n; ++i)
        d[i] = (u8)value;
    return dst;
}

#endif
static volatile u32 *gp_register;
static Trace trace;
static u64 ticks_ms, epoch;
static u64 stamp(void) {
    __asm__ volatile("lfence" ::: "memory");
    return __builtin_ia32_rdtsc();
}
static int calibrate(void) {
    // At boot a monotonic TSC provides approximate times for the intervals.
    // Reject bad stalls or spread rather than drawing a causal conclusion.
    u64 t[5];
    for (int i = 0; i < 5; ++i) {
        u64 first = stamp();
        if (bs->stall(5000)) return 0;
        u64 value = (stamp() - first) / 5;
        int j = i;
        while (j > 0 && value < t[j - 1]) {
            t[j] = t[j - 1];
            --j;
        }
        t[j] = value;
    }
    ticks_ms = t[2];
    return ticks_ms > 10000 && ticks_ms < 20000000 && t[3] - t[1] < ticks_ms / 8;
}
static u64 now_us(void) {
    u64 elapsed = stamp() - epoch;
    if (elapsed > ticks_ms * 180000) return 180000001;
    return (elapsed * 1000) / ticks_ms;
}
static int wait_until(u64 deadline) {
    for (u32 n = 0; n < 8000000; n++) {
        if (now_us() >= deadline) return 1;
        __asm__ volatile("pause");
    }
    return 0;
}
typedef void (*Reset)(u32, Status, u64, void *);
typedef struct {
    Header header;
    void *first[10];
    Reset reset;
} RuntimeView;
_Static_assert(offsetof(RuntimeView, reset) == 104, "EFI_RUNTIME_SERVICES.ResetSystem");
static Reset shutdown_system;
static int runtime_ready(void) {
    RuntimeView *rt = (RuntimeView *)st->runtime;
    if (!rt || rt->header.signature != 0x56524553544e5552ULL || rt->header.size < sizeof(*rt) || !rt->reset)
        return 0;
    shutdown_system = rt->reset;
    return 1;
}
