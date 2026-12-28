// SPDX-License-Identifier: MIT
// No I/O instructions. By default use synthetic tables, or pass Acer's raw
// FADT and DSDT to verify the actual fixed fields after header population.
#include <assert.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
typedef uint8_t u8;
typedef uint16_t u16;
typedef uint32_t u32;
typedef uint64_t u64;
typedef const u16 *Text;
#include "efi.h"
#include "qualify.h"

enum { PAGE = 4096, DSDT_LEN = 226251, N = (DSDT_LEN + PAGE - 1) / PAGE };
typedef struct {
    u32 type, pad;
    u64 address, unused, pages, attributes, extension;
} Descriptor;

static QualSystem table;
static Boot boot;
static _Alignas(PAGE) u8 pool[PAGE], acpi[PAGE], dsdt[N * PAGE];
static u8 *const entries = pool, *const rt = pool + 128;
static u8 *const rsdp = acpi + 20, *const root = acpi + 128, *const fadt = acpi + 512;
static u8 *const records[] = {pool + 512, pool + 1024, pool + 1536};
static u8 ref_fadt[268], ref_dsdt[DSDT_LEN];
static Descriptor map[4];
static int missing, map_failure, no_smbios;
static u32 version;
static u64 stride;
static unsigned checks;
static void w32(u8 *p, u32 x) {
    memcpy(p, &x, 4);
}
static void w64(u8 *p, u64 x) {
    memcpy(p, &x, 8);
}
static void balance(u8 *s, u32 n, u32 index) {
    u8 sum = 0;
    for (u32 i = 0; i < n; i++)
        sum += s[i];
    s[index] -= sum;
}
static void load_table(const char *path, u8 *bytes, size_t n) {
    FILE *f = fopen(path, "rb");
    assert(f && fread(bytes, 1, n, f) == n && fgetc(f) == EOF);
    assert(!fclose(f));
}
static Status get_map(u64 *n, void *out, u64 *key, u64 *step, u32 *revision) {
    if (map_failure) return 7;
    assert(*n >= sizeof map);
    memcpy(out, map, sizeof map);
    *n = sizeof map;
    *revision = version;
    *step = stride;
    *key = 42;
    return 0;
}
static Status get_record(const QualBios *self, u16 *handle, u8 *type, u8 **record, Handle *owner) {
    assert(self && *handle == 0xfffe && *type < 3 && !owner);
    if (*type == missing) return 14;
    *handle = 1 + *type;
    *record = records[*type];
    return 0;
}
static Status locate(const Guid *id, void *registration, void **out) {
    static QualBios bios = {.next = get_record};
    static const Guid expected = {
        0x03583ff6, 0xcb36, 0x4940, {0x94, 0x7e, 0xb9, 0xb3, 0x9f, 0x4a, 0xfa, 0xf7}};
    assert(!registration && !memcmp(id, &expected, sizeof expected));
    if (no_smbios) return 14;
    *out = &bios;
    return 0;
}
static void record(u8 type, const char *maker, const char *name) {
    u8 *s = records[type];
    s[0] = type;
    s[1] = 27;
    s[4] = 1;
    s[5] = 2;
    strcpy((char *)s + 27, maker);
    strcpy((char *)s + 28 + strlen(maker), name);
}
static void create(void) {
    st = &table.prefix;
    bs = &boot;
    *bs = (Boot){.map = get_map, .locate = locate};
    st->header.signature = 0x5453595320494249ULL;
    st->header.size = sizeof table;
    st->boot = bs;
    version = 1;
    stride = sizeof map[0];
    map_failure = no_smbios = 0;
    missing = -1;
    map[0] = (Descriptor){.type = 4, .address = (u64)pool, .pages = 1};
    map[1] = (Descriptor){.type = 9, .address = (u64)acpi, .pages = 1};
    map[2] = (Descriptor){.type = 9, .address = (u64)dsdt, .pages = 1};
    map[3] = (Descriptor){.type = 10, .address = (u64)dsdt + PAGE, .pages = N - 1};
    memset(pool, 0, sizeof pool);
    memset(acpi, 0, sizeof acpi);
    record(0, "Insyde Corp.", "V1.26");
    record(1, "Acer", "Predator PH317-52");
    record(2, "CFL", "Sienna_CFS");
    static const Guid acpi20 = {0x8868e871, 0xe4f1, 0x11d3, {0xbc, 0x22, 0, 0x80, 0xc7, 0x3c, 0x88, 0x81}};
    static const Guid props = {0xeb66918a, 0x7eef, 0x402a, {0x84, 0x2e, 0x93, 0x1d, 0x21, 0xc3, 0x8a, 0xe9}};
    table.count = 2;
    table.entries = (u64)entries;
    memcpy(entries, &acpi20, 16);
    w64(entries + 16, (u64)rsdp);
    memcpy(entries + 24, &props, 16);
    w64(entries + 40, (u64)rt);
    w32(rt, 0x00080001);
    w32(rt + 4, 0x0400);
    memcpy(rsdp, "RSD PTR ", 8);
    memcpy(rsdp + 9, "ACRSYS", 6);
    rsdp[15] = 2;
    w32(rsdp + 20, 36);
    w64(rsdp + 24, (u64)root);
    balance(rsdp, 20, 8);
    balance(rsdp, 36, 32);
    memcpy(root, "XSDT", 4);
    root[8] = 1;
    w32(root + 4, 44);
    w64(root + 36, (u64)fadt);
    memcpy(root + 10, "ACRSYSACRPRDCT", 14);
    balance(root, 44, 9);
    memcpy(fadt, ref_fadt, sizeof ref_fadt);
    memcpy(dsdt, ref_dsdt, sizeof ref_dsdt);
    memcpy(fadt + 10, "ACRSYSACRPRDCT", 14);
    memcpy(dsdt + 10, "ACRSYSACRPRDCT", 14);
    w64(fadt + 140, (u64)dsdt);
    balance(fadt, 268, 9);
    balance(dsdt, DSDT_LEN, 9);
}
static void check(int good, int line) {
    Text reason = qualify();
    if (good != !reason) {
        fprintf(stderr, "unexpected verdict, test line %d: ", line);
        if (reason)
            while (*reason)
                fputc(*reason++, stderr);
        fputc('\n', stderr);
        assert(0);
    }
    if (reason) assert(*reason);
    checks++;
}
#define TRY(ok, ...)                                                                                         \
    do {                                                                                                     \
        create();                                                                                            \
        __VA_ARGS__;                                                                                         \
        check(ok, __LINE__);                                                                                 \
    } while (0)

int main(int argc, char **argv) {
    if (argc == 3) {
        load_table(argv[1], ref_fadt, sizeof ref_fadt);
        load_table(argv[2], ref_dsdt, sizeof ref_dsdt);
    } else {
        assert(argc == 1);
        memcpy(ref_fadt, "FACP", 4);
        w32(ref_fadt + 4, 268);
        ref_fadt[8] = 5;
        ref_fadt[46] = 9;
        ref_fadt[48] = 0xb2;
        ref_fadt[52] = 0xa0;
        ref_fadt[53] = 0xa1;
        w32(ref_fadt + 64, 0x1804);
        w32(ref_fadt + 76, 0x1808);
        ref_fadt[89] = 2;
        ref_fadt[91] = 4;
        w32(ref_fadt + 172, 0x02001001);
        w64(ref_fadt + 176, 0x1804);
        w32(ref_fadt + 208, 0x03002001);
        w64(ref_fadt + 212, 0x1808);
        memcpy(ref_dsdt, "DSDT", 4);
        w32(ref_dsdt + 4, DSDT_LEN);
        ref_dsdt[8] = 2;
    }
    TRY(1, (void)0);
    TRY(1, table.count = 1);
    TRY(1, map[0].type = 6);
    TRY(0, st->header.size = sizeof(System));
    TRY(0, st->header.signature = 0);
    TRY(0, table.count = 1025);
    TRY(0, table.entries = UINT64_MAX);
    TRY(0, map_failure = 1);
    TRY(0, version = 2);
    TRY(0, stride = 24);
    TRY(0, stride = 0);
    TRY(0, stride = 56);
    TRY(0, map[0].type = 7);
    TRY(0, map[1].type = 4);
    TRY(0, map[2].address++);
    TRY(0, map[2].pages = UINT64_MAX);
    TRY(0, map[3].pages--);
    TRY(0, map[3].attributes = 0x2000);
    TRY(0, no_smbios = 1);
    for (int t = 0; t < 3; t++) {
        TRY(0, missing = t);
        TRY(0, records[t][1] = 5);
        TRY(0, records[t][4] = 0);
        TRY(0, records[t][5] = 17);
        TRY(0, records[t][27] = '?');
        TRY(0, records[t][28 + strlen((char *)records[t] + 27)] = '?');
        TRY(0, memset(records[t] + 27, 'A', 129));
    }
    TRY(0, entries[0] ^= 1);
    TRY(0, table.count = 3; memcpy(entries + 48, entries, 24));
    TRY(0, table.count = 3; memcpy(entries + 48, entries + 24, 24));
    TRY(0, w64(entries + 40, UINT64_MAX));
    TRY(0, rt[0]++);
    TRY(0, rt[2]--);
    TRY(0, w32(rt + 4, ~0x400u));
    TRY(0, w64(entries + 16, UINT64_MAX - 8));
    TRY(0, rsdp[8]++; balance(rsdp, 36, 32));
    TRY(0, rsdp[32]++);
    TRY(0, rsdp[15] = 0; balance(rsdp, 20, 8); balance(rsdp, 36, 32));
    TRY(0, w64(rsdp + 24, 0); balance(rsdp, 36, 32));
    TRY(0, root[9]++);
    TRY(0, w32(root + 4, 45); balance(root, 45, 9));
    TRY(0, w64(root + 36, 0); balance(root, 44, 9));
    TRY(0, w32(root + 4, 52); w64(root + 44, (u64)fadt); balance(root, 52, 9));
    TRY(0, fadt[9]++);
    TRY(0, w32(fadt + 112, 1u << 20); balance(fadt, 268, 9));
    TRY(0, w32(fadt + 40, 0x2000); balance(fadt, 268, 9));
    TRY(0, w64(fadt + 140, UINT64_MAX); balance(fadt, 268, 9));
    TRY(0, dsdt[9]++);
    TRY(0, w32(dsdt + 4, DSDT_LEN - 1); balance(dsdt, DSDT_LEN - 1, 9));
    TRY(0, dsdt[10]++; balance(dsdt, DSDT_LEN, 9));
    static const u8 offsets[] = {0,   4,   8,   10,  16,  46,  47,  48,  49,  50,  51,  52,  53,
                                 64,  65,  66,  67,  68,  71,  76,  79,  89,  91,  172, 173, 174,
                                 175, 176, 179, 183, 188, 195, 208, 209, 210, 211, 212, 219};
    for (size_t i = 0; i < sizeof offsets; i++) {
        TRY(0, fadt[offsets[i]] ^= 1; balance(fadt, 268, 9));
    }
    printf("%u qualification checks passed (%s)\n", checks,
           argc == 3 ? "Acer FADT and DSDT" : "synthetic tables");
    return 0;
}
