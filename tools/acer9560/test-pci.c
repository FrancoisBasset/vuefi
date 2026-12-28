// SPDX-License-Identifier: MIT
// Host-only mocks. Link non-PIE so the fake BAR lives below 4 GiB.
#include <assert.h>
#include <stddef.h>
#include <stdio.h>
#include <string.h>
typedef unsigned char u8;
typedef unsigned short u16;
typedef unsigned int u32;
typedef unsigned long long u64;
typedef const u16 *Text;
#include "efi.h"
static inline int valid_gp(u32 v) {
    return v && v != 0xffffffffu && (v & ~15u) != 0xa5a5a5a0u && (v & ~15u) != 0x5a5a5a50u;
}
#include "pci.h"

_Alignas(16384) static u32 bar[4096];
static GpPciIo mock;
static Handle list[] = {&mock, &mock};
static u32 cfg[64];
static u8 resource[48];
static GpClient clients[2];
static MemoryRange map[2];
static int occupied, maps, reads, allocations, released, tests;
static u32 reply;
static unsigned bad_offset, dev, fn, handles;
static int change_owner, change_bar, mem_failure, resource_failure, alloc_failure;
static int map_failure, grow, misaligned, bad_version;

static Status locate_pci(u32 kind, const Guid *guid, void *registration, u64 *n, Handle **result) {
    assert(kind == 2 && guid == &pci_io_id && !registration);
    *n = handles;
    *result = list;
    ++allocations;
    return 0;
}
static Status interface(Handle h, const Guid *guid, void **out) {
    assert(h == &mock && guid == &pci_io_id);
    *out = &mock.io;
    return 0;
}
static Status inspect(Handle h, const Guid *guid, GpClient **result, u64 *count) {
    assert(h == &mock && guid == &pci_io_id);
    if (occupied < 0) return 7;
    *count = 2;
    *result = clients;
    clients[1].attributes = occupied;
    if (change_owner && maps) clients[1].attributes = 0x10;
    ++allocations;
    return 0;
}
static Status location(PciIo *io, u64 *segment, u64 *bus, u64 *slot, u64 *function) {
    assert(io == &mock.io);
    *segment = *bus = 0;
    *slot = dev;
    *function = fn;
    return 0;
}
static Status config(PciIo *io, u32 width, u32 offset, u64 count, void *out) {
    assert(io == &mock.io && width == 2 && count == 1 && offset < 256 && !(offset & 3));
    if (offset == bad_offset) return 7;
    *(u32 *)out = cfg[offset / 4];
    if (change_bar && maps && offset == 0x10) *(u32 *)out ^= 0x4000;
    return 0;
}
static Status resources(PciIo *io, u8 index, u64 *supports, void **out) {
    assert(io == &mock.io && !index && !supports);
    if (resource_failure) return 7;
    *out = resource;
    ++allocations;
    return 0;
}
static Status read_bar(PciIo *io, u32 width, u8 index, u64 offset, u64 count, void *out) {
    assert(io == &mock.io && width == 2 && !index && offset == 0x24 && count == 1);
    ++reads;
    *(u32 *)out = reply;
    return mem_failure;
}
static Status release(void *object) {
    assert(object == list || object == clients || object == resource || object == map);
    ++released;
    return 0;
}
static Status allocate(u32 type, u64 size, void **out) {
    assert(type == 2 && size >= sizeof map);
    if (alloc_failure) return 9;
    *out = map;
    ++allocations;
    return 0;
}
static Status memory_map(u64 *size, void *out, u64 *key, u64 *stride, u32 *version) {
    *key = 12;
    *stride = sizeof(MemoryRange) - misaligned;
    *version = bad_version ? 2 : 1;
    *size = sizeof map;
    if (!out || ++maps <= grow) return (1ull << 63) | 5;
    assert(out == map);
    return map_failure;
}
static Boot boot = {.handles = locate_pci,
                    .protocol = interface,
                    .free = release,
                    .alloc = allocate,
                    .map = memory_map,
                    .protocol_information = inspect};
static void reset(void) {
    bs = &boot;
    memset(cfg, 0, sizeof cfg);
    memset(resource, 0, sizeof resource);
    mock =
        (GpPciIo){.io = {.config = config, .location = location, .mem_read = read_bar}, .get_bar = resources};
    u64 address = (u64)bar;
    assert(address >= 0x100000 && address < 0xfffc0000 && !(address & 0x3fff));
    dev = 20;
    fn = 3;
    handles = 1;
    occupied = 2; // GET_PROTOCOL
    reads = maps = allocations = released = 0;
    change_owner = change_bar = mem_failure = resource_failure = alloc_failure = 0;
    map_failure = grow = misaligned = bad_version = 0;
    bad_offset = 256;
    cfg[0] = 0xa3708086;
    cfg[1] = 0x00100002;
    cfg[2] = 0x02800010;
    cfg[4] = (u32)address | 4;
    cfg[0x2c / 4] = 0x00348086;
    cfg[0x34 / 4] = 0x50;
    cfg[0x50 / 4] = 0x6010;
    cfg[0x60 / 4] = 1;
    resource[0] = 0x8a;
    resource[1] = 0x2b;
    memcpy(resource + 14, &address, 8);
    resource[22] = 0xff;
    resource[23] = 0x3f;
    resource[39] = 0x40;
    resource[46] = 0x79;
    map[0] = (MemoryRange){.type = 7, .physical = address - 4096, .pages = 1};
    map[1] = (MemoryRange){.type = 4, .physical = address + 16384, .pages = 2};
    reply = bar[9] = 0x00040000;
}
static void check(int success, int expected_reads) {
    u32 pre = 123;
    volatile u32 *reg = bar;
    Text error = prepare_gp(&reg, &pre);
    assert(allocations == released && reads == expected_reads);
    if (success) {
        assert(!error && reg == &bar[9] && pre == reply && *reg == reply);
    } else {
        assert(error && *error && !reg && !pre);
    }
    tests++;
}
#define FAIL_BEFORE_READ(action)                                                                             \
    do {                                                                                                     \
        reset();                                                                                             \
        action;                                                                                              \
        check(0, 0);                                                                                         \
    } while (0)
int main(void) {
    reset();
    check(1, 1);
    reset();
    grow = 1;
    map[0].type = 11;
    map[0].pages = 5;
    reply = bar[9] = 0x08040000;
    check(1, 1);
    assert(maps == 2);
    reset();
    map[0].type = 0;
    map[0].pages = 2;
    check(1, 1);

    FAIL_BEFORE_READ(handles = 0);
    FAIL_BEFORE_READ(handles = 2);
    FAIL_BEFORE_READ(dev = 19);
    FAIL_BEFORE_READ(fn = 2);
    FAIL_BEFORE_READ(occupied = -1);
    FAIL_BEFORE_READ(occupied = 8);
    FAIL_BEFORE_READ(occupied = 16);
    FAIL_BEFORE_READ(occupied = 32);
    FAIL_BEFORE_READ(change_owner = 1);
    FAIL_BEFORE_READ(change_bar = 1);
    FAIL_BEFORE_READ(cfg[0]++);
    FAIL_BEFORE_READ(cfg[1] &= ~2u);
    FAIL_BEFORE_READ(cfg[1] &= ~0x100000u);
    FAIL_BEFORE_READ(cfg[2]++);
    FAIL_BEFORE_READ(cfg[4] ^= 4);
    FAIL_BEFORE_READ(cfg[4] |= 8);
    FAIL_BEFORE_READ(cfg[4] |= 0x1000);
    FAIL_BEFORE_READ(cfg[4] = 4);
    FAIL_BEFORE_READ(cfg[5] = 1);
    FAIL_BEFORE_READ(cfg[0x2c / 4]++);
    FAIL_BEFORE_READ(cfg[0x50 / 4] = 0x5010);
    FAIL_BEFORE_READ(cfg[0x50 / 4] = 0x6310);
    FAIL_BEFORE_READ(cfg[0x64 / 4] = 3);
    FAIL_BEFORE_READ(bad_offset = 0x60);

    FAIL_BEFORE_READ(mock.get_bar = NULL);
    FAIL_BEFORE_READ(resource_failure = 1);
    FAIL_BEFORE_READ(resource[0]++);
    FAIL_BEFORE_READ(resource[1]--);
    FAIL_BEFORE_READ(resource[3] = 1);
    FAIL_BEFORE_READ(resource[14]++);
    FAIL_BEFORE_READ(resource[30]++);
    FAIL_BEFORE_READ(resource[39]++);
    FAIL_BEFORE_READ(alloc_failure = 1);
    FAIL_BEFORE_READ(grow = 3);
    FAIL_BEFORE_READ(map_failure = 1);
    FAIL_BEFORE_READ(bad_version = 1);
    FAIL_BEFORE_READ(misaligned = 1);
    FAIL_BEFORE_READ(map[0].pages++);
    FAIL_BEFORE_READ(map[1].physical -= 4096);
    FAIL_BEFORE_READ(map[0].pages = ~0ull);
    FAIL_BEFORE_READ(map[0].physical++);
    reset();
    map[0].pages = 2;
    map[0].attributes = 0x2000;
    map[0].type = 11;
    check(0, 0);

    reset();
    mem_failure = 1;
    check(0, 1);
    reset();
    bar[9] ^= 0x08000000;
    check(0, 1);
    const u32 bad[] = {0, 0xffffffffu, 0xa5a5a5a5u, 0x5a5a5a5fu};
    for (unsigned i = 0; i < sizeof bad / sizeof *bad; ++i) {
        reset();
        reply = bar[9] = bad[i];
        check(0, 1);
    }
    printf("%d PCI / memory / GP mock cases passed\n", tests);
}
