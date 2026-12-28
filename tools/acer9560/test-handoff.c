// SPDX-License-Identifier: MIT
// On a failed ExitBootServices, the firmware can already be partially
// shut down. Specify every allowed operation up to the one-way transfer.
#include <assert.h>
#include <setjmp.h>
#include <stdio.h>
#include <string.h>
#include "types.h"
#include "uefi/services.h"

static Boot *bs;
static Handle image_handle;

static struct {
    u32 pre_gp;
} trace = {0x40000};
static jmp_buf transfer;
static char history[40];
static unsigned used, tests, maps, exits, stale;
static int scenario;
enum {
    NORMAL,
    MAP_FAILED,
    EMPTY_MAP,
    WRONG_VERSION,
    SHORT_STRIDE,
    INVALID_SPAN,
    MEMORY_CHANGED,
    RADIO_CHANGED,
    BAD_EXIT,
    MAP_FAILED_LATE,
    MEMORY_CHANGED_LATE
};

static void record(char event) {
    assert(used + 1 < sizeof history);
    history[used++] = event;
    history[used] = 0;
}
static Status memory_map(u64 *size, void *map, u64 *key, u64 *stride, u32 *version) {
    record('M');
    assert(maps == exits && *size >= sizeof(MemoryRange) && map);
    maps++;
    if (scenario == MAP_FAILED || (scenario == MAP_FAILED_LATE && maps == 2)) return 7;
    *stride = scenario == SHORT_STRIDE ? 8 : sizeof(MemoryRange);
    *size = scenario == EMPTY_MAP ? 0 : *stride + (scenario == INVALID_SPAN);
    *version = scenario == WRONG_VERSION ? 2 : 1;
    *key = 42 + maps;
    *(MemoryRange *)map = (MemoryRange){.type = 2, .physical = maps * 4096, .pages = 1};
    return 0;
}
static Text check_final_map(const void *map, u64 size, u64 stride) {
    record('V');
    assert(size == sizeof(MemoryRange) && stride == size);
    assert(((const MemoryRange *)map)->physical == maps * 4096);
    return scenario == MEMORY_CHANGED || (scenario == MEMORY_CHANGED_LATE && maps > 1)
               ? L"DMA reservation changed"
               : NULL;
}
static u32 read_gp(void) {
    assert(!exits);
    record('G');
    return scenario == RADIO_CHANGED ? 0x8040000 : trace.pre_gp;
}
static int valid_gp(u32 gp) {
    return gp == 0x40000 || gp == 0x8040000;
}
static Status decline(Text why) {
    assert(!exits && why);
    record('D');
    return 7;
}
static Status exit_services(Handle image, u64 key) {
    record('X');
    assert(image == image_handle && key == 42 + maps && maps == exits + 1);
    exits++;
    if (scenario == BAD_EXIT) return 0x8000000000000007ull;
    return exits <= stale ? 0x8000000000000002ull : 0;
}
static _Noreturn void finish_handoff(int success) {
    assert(exits && exits <= 3);
    record(success ? 'H' : 'F');
    longjmp(transfer, 1);
}
#include "handoff.h"

static void expect(int id, unsigned invalid_keys, const char *events) {
    scenario = id;
    stale = invalid_keys;
    used = maps = exits = 0;
    if (!setjmp(transfer)) assert(handoff() == 7);
    assert(strcmp(history, events) == 0);
    tests++;
}
int main(void) {
    Boot firmware = {.map = memory_map, .exit_services = exit_services};
    bs = &firmware;
    image_handle = &firmware;
    expect(NORMAL, 0, "MVGXH");
    expect(NORMAL, 1, "MVGXMVXH");
    expect(NORMAL, 2, "MVGXMVXMVXH");
    expect(NORMAL, 3, "MVGXMVXMVXF");
    expect(MAP_FAILED, 0, "MD");
    expect(EMPTY_MAP, 0, "MD");
    expect(WRONG_VERSION, 0, "MD");
    expect(SHORT_STRIDE, 0, "MD");
    expect(INVALID_SPAN, 0, "MD");
    expect(MEMORY_CHANGED, 0, "MVD");
    expect(RADIO_CHANGED, 0, "MVGD");
    expect(BAD_EXIT, 0, "MVGXF");
    expect(MAP_FAILED_LATE, 1, "MVGXMF");
    expect(MEMORY_CHANGED_LATE, 1, "MVGXMVF");
    printf("%u memory map and ExitBootServices sequences passed\n", tests);
    return 0;
}
