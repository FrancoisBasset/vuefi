/* SPDX-License-Identifier: GPL-2.0-only */
// Host-only checks. No direct MMIO, ACPI commands or keyboard I/O.
#include <assert.h>
#include <string.h>
#include "station.h"
#include "efi.h"
#include "qualify.h"
static int valid_gp(u32 gp) {
    return gp != 0;
} // prepare_gp is tested separately
#include "pci.h"
#include "board.h"
#define net_clear wipe
#include "net/profile-reader.h"
#undef net_clear

static void set64(u8 *p, u64 n) {
    memcpy(p, &n, sizeof n);
}
static void set32(u8 *p, u32 n) {
    memcpy(p, &n, sizeof n);
}

static void check_units(void) {
    // The layout is synthetic, including the reserved pages. Two DRHDs,
    // a graphics unit followed by the include-all unit, two RMRRs.
    static _Alignas(4096) u8 table[4096];
    u8 *first = table + 48, *second = first + 24, *rmrr = second + 32;
    u8 xsdt[52] = {0};
    memcpy(table, "DMAR", 4);
    set32(table + 4, 168);
    table[8] = 1;
    memcpy(table + 10, "ACRSYSACRPRDCT", 14);
    table[36] = 38;
    first[2] = 24;
    set64(first + 8, VTD_BASE - 4096);
    first[16] = 1;
    first[17] = 8;
    first[22] = 2;
    second[2] = 32;
    second[4] = 1;
    set64(second + 8, VTD_BASE);
    second[16] = 3;
    second[17] = 8;
    second[24] = 4;
    second[25] = 8;
    for (int i = 0; i < 2; ++i) {
        u8 *r = rmrr + 32 * i;
        r[0] = 1;
        r[2] = 32;
        set64(r + 8, 0x31000000 + i * 4096);
        set64(r + 16, 0x31000fff + i * 4096);
        r[24] = 1;
        r[25] = 8;
        r[30] = 20;
    }
    for (int i = 0; i < 168; ++i)
        if (i != 9) table[9] -= table[i];
    MemoryRange range = {.type = 9, .physical = (u64)table, .pages = 1};
    qual_map.stride = qual_map.size = sizeof range;
    memcpy(qual_map.data, &range, sizeof range);
    set32(xsdt + 4, 44);
    set64(xsdt + 36, (u64)table);
    assert(check_dmar(xsdt, 0));
    assert(check_dmar(xsdt, 0x10000000));
    assert(!check_dmar(xsdt, 0x31000000) && !check_dmar(xsdt, 0x31001000));
    assert(!check_dmar(xsdt, 0x31000000 - DMA_BYTES + 4096));
    assert(check_dmar(xsdt, 0x31000000 - DMA_BYTES));
    assert(!check_dmar(NULL, 0) && !check_dmar(xsdt, UINT64_MAX));
    set64(xsdt + 44, (u64)table);
    set32(xsdt + 4, 52);
    assert(!check_dmar(xsdt, 0));
    set32(xsdt + 4, 44);
    ++table[9];
    assert(!check_dmar(xsdt, 0));
    --table[9];
    for (unsigned n = 0; n < 168; n++)
        if (n != 104 && n != 136) assert(!dmar_compatible(table, n, 0));
    const unsigned malformed[] = {36,     48 + 2, 48 + 8,  48 + 16, 48 + 17, 48 + 22,      72 + 2,  72 + 4,
                                  72 + 6, 72 + 8, 72 + 17, 104,     104 + 2, 104 + 16 + 3, 104 + 25};
    for (unsigned i = 0; i < COUNT(malformed); ++i) {
        u8 *p = table + malformed[i];
        u8 initial = *p;
        *p = i == 13 ? 0 : 255;
        assert(!dmar_compatible(table, 168, 0));
        *p = initial;
    }
    rmrr[31] = 3;
    assert(!dmar_compatible(table, 168, 0));
    rmrr[31] = 0;
    assert(dmar_compatible(table, 168, 0));
    u32 regs[26] = {0x10, 0, 0x60};
    assert(remapping_idle(regs));
    regs[7] = 0x80000000u;
    assert(!remapping_idle(regs));
    regs[7] = 0;
    regs[25] = 1;
    assert(!remapping_idle(regs));
    regs[25] = 0x80000000u;
    assert(!remapping_idle(regs));
    regs[2] = 1;
    assert(remapping_idle(regs)); // PMEN absent
    regs[2] = UINT32_MAX;
    assert(!remapping_idle(regs));
    regs[2] = 1;
    regs[0] = 0;
    assert(!remapping_idle(regs));
}
static void check_memory(void) {
    Hardware hw = {0xb0000000, 0x40000000};
    MemoryRange map[] = {{.type = 2, .physical = hw.dma, .pages = DMA_PAGES, .attributes = 8},
                         {.type = 11, .physical = hw.bar, .pages = 4},
                         {.type = 0, .physical = VTD_BASE, .pages = 1}};
#define map_ok() dma_map_ok(map, sizeof map, sizeof *map, hw, 0xc0000000, 4096)
    assert(map_ok());
    assert(!dma_map_ok(map, sizeof map, 0, hw, 0xc0000000, 4096));
    assert(!dma_map_ok(map, sizeof map, sizeof *map, hw, hw.bar - 1, 2));
    assert(!dma_map_ok(map, sizeof map, sizeof *map, hw, hw.dma - 1, 2));
    assert(!dma_map_ok(map, sizeof map, sizeof *map, hw, VTD_BASE, 4096));
    assert(!dma_map_ok(map, sizeof map, sizeof *map, hw, UINT64_MAX, 2));
    map[0].attributes = 0;
    assert(!map_ok());
    const u64 protected[] = {0x1000, 0x2000, 0x20000, 1ull << 63};
    for (unsigned i = 0; i < COUNT(protected); i++) {
        map[0].attributes = 8 | protected[i];
        assert(!map_ok());
    }
    map[0].attributes = 8;
    for (unsigned i = 0; i < 3; i++) {
        MemoryRange saved = map[i];
        map[i].type = 7;
        assert(!map_ok());
        map[i] = map[0];
        if (i) assert(!map_ok());
        map[i] = saved;
    }
    map[0].pages--;
    assert(!map_ok());
    map[0].pages++;
    map[0].physical -= 4096;
    assert(!map_ok());
    map[0].pages++;
    assert(map_ok());
    hw.bar = VTD_BASE - 4096;
    assert(!map_ok());
#undef map_ok
}

static File root, file;
static Volume volume;
static Loaded loaded;
static const char bytes[] = "VUEFI-WIFI-1\nsecurity=wpa2\nhidden=0\nssid=Unit Test\npassword=12345678\n";
static unsigned offset, block, fault, closes;
static Status read_file(File *f, u64 *size, void *data) {
    assert(f == &file && *size && *size <= 257 && offset < 257);
    if (offset == sizeof bytes - 1 && fault == 1) return FAULT;
    if (fault == 2) {
        (*size)++;
        return 0;
    }
    unsigned n = sizeof bytes - 1 - offset;
    if (fault == 3) n = 257 - offset;
    if (n > block) n = block;
    if (n > *size) n = *size;
    for (unsigned i = 0; i < n; i++, offset++)
        ((u8 *)data)[i] = offset < sizeof bytes - 1 ? bytes[offset] : 'x';
    *size = n;
    return 0;
}
static Status close_file(File *f) {
    assert(f == &root || f == &file);
    ++closes;
    return 0;
}
static Status open_file(File *f, File **out, Text name, u64 mode, u64 flags) {
    assert(f == &root && mode == 1 && !flags);
    assert(!memcmp(name, L"\\EFI\\WIFI.CFG", sizeof L"\\EFI\\WIFI.CFG"));
    *out = &file;
    return 0;
}
static Status get_root(Volume *v, File **out) {
    assert(v == &volume);
    *out = &root;
    return 0;
}
static Status locate(Handle h, const Guid *id, void **out) {
    if (h == image_handle && id == &loaded_id)
        *out = &loaded;
    else if (h == loaded.device && id == &volume_id)
        *out = &volume;
    else
        return NOT_FOUND;
    return 0;
}
static void check_profiles(void) {
    Boot firmware = {.protocol = locate};
    bs = &firmware;
    image_handle = &loaded;
    loaded.device = &volume;
    volume.root = get_root;
    root.open = open_file;
    root.close = file.close = close_file;
    file.read = read_file;
    WirelessProfile p, empty = {0};
    for (block = 1; block <= 128; block *= 2) {
        for (fault = 0; fault <= 3; fault++) {
            offset = closes = 0;
            memset(&p, 0x55, sizeof p);
            assert(wifi_read(&p) == !fault && closes == 2);
            if (fault)
                assert(!memcmp(&p, &empty, sizeof p));
            else
                assert(p.mode == WIFI_PSK && p.ssid.size == 9 && !strcmp((char *)p.password, "12345678"));
        }
    }
    bs = NULL;
}
static void check_keyboard(void) {
    assert(translate_key(28, 1) == 13 && !translate_key(28, 1));
    assert(!translate_key(0x9c, 1) && translate_key(28, 1) == 13 && !translate_key(0x9c, 1));
    assert(translate_key(16, 1) == 'a' && translate_key(16, 0) == 'q');
    assert(translate_key(3, 1) == INVALID_CHAR);
    assert(!translate_key(42, 1) && translate_key(3, 1) == '2');
    assert(!translate_key(54, 1) && !translate_key(170, 1) && translate_key(16, 1) == 'A');
    assert(!translate_key(182, 1) && translate_key(16, 1) == 'a');
    assert(!translate_key(0xe0, 1) && !translate_key(56, 1) && translate_key(11, 1) == '@');
    assert(!translate_key(-2, 1) && translate_key(11, 1) == INVALID_CHAR);
    assert(!translate_key(0xe0, 1) && translate_key(80, 1) == DOWN);
    assert(!translate_key(0xe0, 1) && translate_key(73, 1) == PAGE_UP);
    assert(!translate_key(0xe1, 0));
    for (int i = 0; i < 5; i++)
        assert(!translate_key(1, 0));
    assert(translate_key(1, 0) == 27 && translate_key(60, 1) == LAYOUT);
    assert(translate_key(62, 1) == RESCAN && translate_key(68, 1) == EXIT_KEY);
    for (int n = -4; n < 300; n++)
        for (int fr = 0; fr < 2; fr++) {
            int k = translate_key(n, fr);
            assert(k >= 0 && k <= INVALID_CHAR);
        }
}
static void check_pool(void) {
    assert(!pool(0) && !pool(SIZE_MAX));
    u8 *a = pool(17), *b = pool(42);
    assert(a && b == a + 32 && !((u64)a & 15));
    memset(a, 9, 17);
    discard(a);
    assert(pool(32) == a);
    for (int i = 0; i < 32; ++i)
        assert(!a[i]);
    discard(a);
    discard(b);
    void *p[256];
    for (int i = 0; i < 256; i++)
        assert((p[i] = pool(1)));
    assert(!pool(1));
    for (int i = 255; i >= 0; i--)
        discard(p[i]);
    assert(!pool_fault());
    discard(b);
    assert(pool_fault() && !pool(1));
    pool_clear();
}
void station_board_tests(void) {
    check_units();
    check_memory();
    check_profiles();
    check_keyboard();
    check_pool();
}
