// SPDX-License-Identifier: MIT
// Run before the final memory map. No PCI configuration writes, BAR sizing,
// driver binding, power transitions, or retained protocol pointers.
#pragma once
#include "uefi/pci-io.h"

typedef struct {
    PciIo io;
    Status (*get_bar)(PciIo *, u8, u64 *, void **);
} GpPciIo;
_Static_assert(offsetof(GpPciIo, get_bar) == 16 * 8, "EFI_PCI_IO_PROTOCOL.GetBarAttributes");

typedef struct {
    Handle agent, controller;
    u32 attributes, count;
} GpClient;
typedef Status (*GpClients)(Handle, const Guid *, GpClient **, u64 *);

static int gp_available(Handle h) {
    GpClients inspect = (GpClients)bs->protocol_information;
    GpClient *clients = NULL;
    u64 count = 0;
    if (!inspect || inspect(h, &pci_io_id, &clients, &count) || (count && !clients)) return 0;
    int ok = 1;
    for (u64 i = 0; i < count; ++i) {
        // BY_CHILD_CONTROLLER, BY_DRIVER (including enhanced), EXCLUSIVE.
        if (clients[i].attributes & (8 | 16 | 32)) ok = 0;
    }
    if (clients) bs->free(clients);
    return ok;
}

static int gp_config(PciIo *io, u32 offset, u32 *v) {
    return !io->config(io, 2, offset, 1, v);
}

// The integrated 9560 has a 16 KiB, non-prefetchable 64-bit BAR.
// The preceding successful probe on this PC also required it below 4 GiB.
static u64 gp_aperture(PciIo *io) {
    u32 value, lo, hi;
    if (!gp_config(io, 0, &value) || value != 0xa3708086 || !gp_config(io, 8, &value) ||
        value != 0x02800010 || !gp_config(io, 0x2c, &value) || value != 0x00348086 ||
        !gp_config(io, 0x10, &lo) || (lo & 0x3fff) != 4 || !gp_config(io, 0x14, &hi) || hi || lo < 0x100000 ||
        lo >= 0xfffc0000 || !gp_config(io, 4, &value) || !(value & 2) || !(value & 0x100000) ||
        !gp_config(io, 0x34, &value))
        return 0;
    u8 ptr = (u8)value;
    for (int i = 0; i < 48 && ptr >= 0x40 && !(ptr & 3); ++i) {
        if (!gp_config(io, ptr, &value)) break;
        if ((u8)value == 1) {
            if (ptr > 0xf8 || !gp_config(io, ptr + 4, &value) || (value & 3)) break;
            return lo & ~15u; // D0 and memory decoding enabled
        }
        ptr = (u8)(value >> 8);
    }
    return 0;
}

static u64 gp_qword(const u8 *p) {
    u64 v = 0;
    for (int i = 7; i >= 0; --i)
        v = (v << 8) | p[i];
    return v;
}

static int gp_identity(PciIo *io, u64 base) {
    GpPciIo *extended = (GpPciIo *)io;
    void *resources = NULL;
    if (!extended->get_bar || extended->get_bar(io, 0, NULL, &resources) || !resources) return 0;
    // UEFI 2.10 §14.4.18, ACPI QWORD address descriptor. The range maximum
    // can encode alignment. Check start, translation and length directly.
    const u8 *q = resources;
    int ok = q[0] == 0x8a && q[1] == 0x2b && q[2] == 0 && q[3] == 0 && gp_qword(q + 14) == base &&
             gp_qword(q + 30) == 0 && gp_qword(q + 38) == 0x4000;
    bs->free(resources);
    return ok;
}

// PCI windows can be absent from GetMemoryMap. If any descriptor overlaps
// the aperture, accept only reserved or memory-mapped I/O, never RAM.
static int gp_map_ok(const void *map, u64 size, u64 stride, u64 base) {
    if (!map || !size || stride < sizeof(MemoryRange) || (stride & 7) || size % stride) return 0;
    u64 page = base >> 12;
    for (u64 pos = 0; pos < size; pos += stride) {
        const MemoryRange *d = (const MemoryRange *)((const u8 *)map + pos);
        u64 first = d->physical >> 12;
        if ((d->physical & 4095) || !d->pages || d->pages > (1ull << 52) - first) return 0;
        if (first < page + 4 && first + d->pages > page &&
            ((d->type != 0 && d->type != 11) || (d->attributes & 0x2000)))
            return 0;
    }
    return 1;
}

static int gp_mmio(u64 base) {
    u64 size = 0, key, stride;
    u32 version;
    const Status too_small = (1ull << 63) | 5;
    if (!bs->map || !bs->alloc || bs->map(&size, NULL, &key, &stride, &version) != too_small) return 0;
    for (int attempt = 0; attempt < 3 && size && size <= 1024 * 1024; ++attempt) {
        void *map = NULL;
        u64 capacity = size + 4096;
        if (bs->alloc(2, capacity, &map) || !map) return 0;
        size = capacity;
        Status status = bs->map(&size, map, &key, &stride, &version);
        int ok = !status && size <= capacity && version == 1 && gp_map_ok(map, size, stride, base);
        bs->free(map);
        if (status != too_small) return ok;
    }
    return 0;
}

static Text prepare_gp(volatile u32 **reg, u32 *pre) {
    *reg = NULL;
    *pre = 0;
    Handle *list = NULL, match = NULL;
    u64 count = 0;
    if (!bs->handles || !bs->protocol || !bs->free || bs->handles(2, &pci_io_id, NULL, &count, &list) ||
        !list)
        return L"Acces PCI UEFI indisponible";
    for (u64 i = 0; i < count; ++i) {
        PciIo *io = list[i] ? protocol(list[i], &pci_io_id) : NULL;
        u64 segment, bus, slot, function;
        if (!io || !io->location || io->location(io, &segment, &bus, &slot, &function) || segment || bus ||
            slot != 20 || function != 3)
            continue;
        if (match) {
            bs->free(list);
            return L"Plusieurs interfaces PCI 00:14.3";
        }
        match = list[i];
    }
    bs->free(list);
    if (!match) return L"Fonction PCI 00:14.3 absente";
    PciIo *io = protocol(match, &pci_io_id);
    if (!io || !io->config || !io->mem_read || !gp_available(match))
        return L"Acces PCI occupe ou indisponible";
    u64 base = gp_aperture(io);
    if (!base) return L"Identite PCI, alimentation D0 ou BAR0 invalide";
    if (!gp_identity(io, base) || !gp_mmio(base)) return L"Adresse PCI non confirmee";
    u32 value;
    if (!gp_available(match) || gp_aperture(io) != base || io->mem_read(io, 2, 0, 0x24, 1, &value) ||
        !valid_gp(value))
        return L"Lecture radio PCI indisponible";
    // Native x64 firmware, identity mapping checked against PCI_IO above.
    volatile u32 *address = (volatile u32 *)(base + 0x24);
    if (*address != value) return L"Lectures radio discordantes";
    *reg = address;
    *pre = value;
    return NULL;
}
