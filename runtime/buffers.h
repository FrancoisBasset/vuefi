// SPDX-License-Identifier: MIT
#pragma once
// Transient UI and HTTPS storage. Old targets keep using AllocatePool.
// The ACPI application can only claim previously reserved memory.
#if NET_ACER_APP
#include "afterboot/arena.h"
static AppRegion app_regions[4];
static int buffer_alloc(usize bytes, void **out) {
    for (int i = 0; i < COUNT(app_regions); i++) {
        void *ptr = region_take(app_regions + i, bytes);
        if (ptr) {
            *out = ptr;
            return 0;
        }
    }
    return 1;
}
static void buffer_free(void *ptr) {
    if (!ptr) return;
    for (int i = 0; i < COUNT(app_regions); i++)
        if (region_return(app_regions + i, ptr)) return;
    check(0, L"Invalid session buffer");
}
#else
static int buffer_alloc(usize bytes, void **out) {
    return bs->alloc(2, bytes, out) != 0;
}
static void buffer_free(void *ptr) {
    bs->free(ptr);
}
#endif
