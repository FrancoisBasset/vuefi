// SPDX-License-Identifier: MIT
// VM-only integration fixture. No PCI passthrough. Compile separately from
// acer.c. The radio input is constant, while SCI_EN comes from QEMU's ICH9.
#include "../platform.h"
#include "../qualify.h"
#include "uefi/pci-io.h"

static int q35_tcg(void) {
    u32 a, b, c, d;
    __asm__ volatile("cpuid" : "=a"(a), "=b"(b), "=c"(c), "=d"(d) : "a"(1u), "c"(0));
    if (!(c & 0x80000000u)) return 0;
    __asm__ volatile("cpuid" : "=a"(a), "=b"(b), "=c"(c), "=d"(d) : "a"(0x40000000u), "c"(0));
    u32 hypervisor[3] = {b, c, d};
    if (!qual_equal((const u8 *)hypervisor, "TCGTCGTCGTCG", 12)) return 0;
    Handle *list = NULL;
    u64 count = 0;
    if (bs->handles(2, &pci_io_id, NULL, &count, &list)) return 0;
    int found = 0;
    for (u64 i = 0; i < count; ++i) {
        PciIo *io = protocol(list[i], &pci_io_id);
        u64 segment, bus, slot, func;
        u32 id;
        if (io && io->location && io->config && !io->location(io, &segment, &bus, &slot, &func) && !segment &&
            !bus && !slot && !func && !io->config(io, 2, 0, 1, &id) && id == 0x29c08086u)
            found = 1;
    }
    if (list) bs->free(list);
    return found;
}

static const u8 *vm_sdt(u64 address, const char *sig, u8 rev, u32 min, u32 max) {
    const u8 *s = qual_span(address, 36, 1);
    if (!s || !qual_equal(s, sig, 4) || s[8] != rev || !qual_equal(s + 10, "BOCHS BXPC    ", 14)) return NULL;
    u32 n = qual32(s + 4);
    if (n < min || n > max || !qual_span(address, n, 1) || !qual_checksum(s, n)) return NULL;
    return s;
}

static Text check_target(void) {
    (void)qualify; // Only the bounds and checksum helpers are shared.
    if (!st || st->header.size < sizeof(QualSystem) || !bs || !q35_tcg()) return L"QEMU q35 TCG requis";
    if (!qual_snapshot()) return L"Carte memoire UEFI invalide";
    const u8 *base = (const u8 *)st;
    u64 count = qual64(base + offsetof(QualSystem, count));
    if (!count || count > 1024) return L"Configuration UEFI absente";
    const u8 *entries = qual_span(qual64(base + offsetof(QualSystem, entries)), (u32)count * 24, 0);
    if (!entries) return L"Configuration UEFI invalide";
    const u8 *rsdp = NULL;
    for (u64 i = 0; i < count; i++) {
        const u8 *e = entries + i * 24;
        if (!qual_equal(e, &qual_acpi2, sizeof(Guid))) continue;
        if (rsdp) return L"ACPI 2 en double";
        rsdp = qual_span(qual64(e + 16), 36, 1);
        if (!rsdp || !qual_equal(rsdp, "RSD PTR ", 8) || !qual_equal(rsdp + 9, "BOCHS ", 6) ||
            rsdp[15] != 2 || qual32(rsdp + 20) != 36 || !qual_checksum(rsdp, 20) || !qual_checksum(rsdp, 36))
            return L"RSDP QEMU invalide";
    }
    if (!rsdp) return L"ACPI 2 absent";
    const u8 *xsdt = vm_sdt(qual64(rsdp + 24), "XSDT", 1, 44, 36 + 512 * 8);
    if (!xsdt || (qual32(xsdt + 4) - 36) % 8) return L"XSDT QEMU invalide";
    const u8 *f = NULL;
    for (u32 i = 36; i < qual32(xsdt + 4); i += 8) {
        u64 address = qual64(xsdt + i);
        const u8 *signature = qual_span(address, 4, 1);
        if (!signature) return L"Entree XSDT invalide";
        if (!qual_equal(signature, "FACP", 4)) continue;
        if (f) return L"FADT en double";
        f = vm_sdt(address, "FACP", 3, 244, 244);
        if (!f) return L"FADT QEMU absente";
    }
    if (!f || (qual32(f + 112) & (1u << 20)) || qual32(f + 48) != 0xb2 || f[52] != 2 || f[53] != 3 ||
        qual32(f + 64) != 0x604 || qual32(f + 68) || f[89] != 2 || !qual_gas(f + 172, 0x604, 16, 0) ||
        qual64(f + 188))
        return L"Mode ACPI QEMU non reconnu";
    trace.pre_gp = read_gp();
    return NULL;
}
static u32 read_gp(void) {
    return 0x40000;
}
static u16 read_pm(void) {
    u16 value;
    __asm__ volatile("inw %%dx, %%ax" : "=a"(value) : "d"((u16)0x604) : "memory");
    return value;
}
static void enable_acpi(void) {
    __asm__ volatile("outb %%al, %%dx" : : "a"((u8)2), "d"((u16)0xb2) : "memory");
}
#define TARGET_TITLE L"QEMU q35   /   Radio simulee"
#include "../session.h"
