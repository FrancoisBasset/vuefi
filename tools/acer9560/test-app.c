// SPDX-License-Identifier: MIT
// These helpers are also compiled into the EFI application. No UEFI calls.
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "types.h"
typedef size_t usize;
#include "uefi/session.h"
#include "afterboot/arena.h"
#include "afterboot/time.h"

static void heap(void) {
    u8 storage[8192 + 16];
    AppRegion r;
    assert(!region_init(&r, NULL, 42));
    assert(!region_init(&r, storage, 31));
    for (unsigned offset = 0; offset < 16; ++offset) {
        assert(region_init(&r, storage + offset, 8192));
        assert(!((usize)r.base & 15));
        assert(!region_take(&r, 0));
        assert(!region_take(&r, SIZE_MAX));
        assert(!region_take(&r, r.bytes - 15));
        assert(!region_return(&r, storage));
        assert(!region_return(&r, r.base + r.bytes));
        void *block = region_take(&r, r.bytes - 16);
        assert(block && !r.free && !region_take(&r, 1));
        assert(!region_return(&r, (u8 *)block + 1));
        assert(region_return(&r, block));
        assert(!region_return(&r, block));
        // Fragment, free in both directions, and check every live span.
        u8 *ptr[47] = {0};
        unsigned n[47], x = 1;
        for (int step = 0; step < 10000; ++step) {
            x = x * 1664525u + 1013904223u;
            int k = (x >> 12) % 47;
            if (ptr[k]) {
                for (unsigned i = 0; i < n[k]; i++)
                    assert(ptr[k][i] == k + 1);
                assert(region_return(&r, ptr[k]));
                ptr[k] = NULL;
            } else {
                n[k] = (x & 511) + 1;
                ptr[k] = region_take(&r, n[k]);
                if (!ptr[k]) continue;
                assert(!((usize)ptr[k] & 15));
                assert(ptr[k] >= r.base && ptr[k] + n[k] <= r.base + r.bytes);
                memset(ptr[k], k + 1, n[k]);
            }
        }
        for (int k = 0; k < 47; ++k)
            if (ptr[k]) assert(region_return(&r, ptr[k]));
        assert((u8 *)r.free == r.base && r.free->size == r.bytes && !r.free->next);
    }
}
static void calendar(void) {
    Time next;
    civil_tick = 0;
    civil_time = (Time){2028, 2, 28, 23, 59, 59, .zone = -60};
    assert(session_date(&next, 990) && next.day == 28 && next.second == 59);
    assert(session_date(&next, 1080) && next.month == 2 && next.day == 29 && next.hour == 0);
    assert(session_date(&next, 86401020) && next.month == 3 && next.day == 1 && next.zone == -60);
    civil_time = (Time){2099, 12, 31, 23, 59, 59, .zone = 2047};
    civil_tick = UINT32_MAX - 490;
    assert(session_date(&next, 509) && next.year == 2100 && next.month == 1 && next.day == 1);
    civil_time = (Time){2100, 2, 28, 23, 59, 59};
    assert(session_date(&next, 1509) && next.month == 3 && next.day == 1);
    civil_time = (Time){2000, 2, 29, 0, 0, 0};
    assert(session_date(&next, 1509));
    const Time bad[] = {{0},
                        {2027, 2, 29},
                        {2028, 13, 1},
                        {2028, 4, 31},
                        {2028, 1, 1, 24},
                        {2028, 1, 1, .zone = 1530},
                        {9999, 12, 31, 23, 59, 59}};
    for (unsigned i = 0; i < sizeof bad / sizeof *bad; ++i) {
        civil_time = bad[i];
        assert(!session_date(&next, 2509));
    }
}
int main(void) {
    heap();
    calendar();
    puts("Acer application allocator and civil clock passed");
    return 0;
}
