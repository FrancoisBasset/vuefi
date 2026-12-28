/* SPDX-License-Identifier: GPL-2.0-only */
// Preflight for the measured PH317-52. Check the DMA remapping hardware
// the firmware describes; do not program it. Never take new I/O destinations
// from ACPI. This Acer has a separate graphics unit and an include-all unit.
#pragma once
#include "native.h"

static int dmar_compatible(const u8 *table, u32 size, u64 dma) {
    if (!table || size < 48 || size > 4096 || table[36] < 31 || table[36] > 51 ||
        dma > 0x100000000ull - DMA_BYTES)
        return 0;
    unsigned units = 0;
    for (u32 i = 48; i < size;) {
        const u8 *e = table + i;
        if (size - i < 4) return 0;
        unsigned type = e[0] | e[1] << 8, length = e[2] | e[3] << 8;
        if (length < 4 || length > size - i) return 0;
        unsigned pos;
        if (type == 0) {
            if (length < 16 || units > 1 || e[6] || e[7] || e[4] != units || e[5] ||
                qual64(e + 8) != VTD_BASE - 4096 + 4096 * units)
                return 0;
            pos = 16;
            units++;
        } else if (type == 1) {
            if (length < 24 || e[6] || e[7]) return 0;
            u64 start = qual64(e + 8), end = qual64(e + 16);
            if (end < start || (dma && start < dma + DMA_BYTES && end >= dma)) return 0;
            pos = 24;
        } else {
            // No other remapping structures on this BIOS revision.
            return 0;
        }
        while (pos < length) {
            const u8 *scope = e + pos;
            if (length - pos < 8 || scope[1] < 8 || scope[1] > length - pos || (scope[1] & 1)) return 0;
            // Do not assume include-all if the 9560 is explicitly assigned
            // to a different unit or requires a reserved memory region.
            if (scope[5] == 0 && scope[6] == 20 && scope[7] == 3) return 0;
            if (type == 0 && units == 1 &&
                (scope[0] != 1 || scope[1] != 8 || scope[5] || scope[6] != 2 || scope[7]))
                return 0;
            pos += scope[1];
        }
        i += length;
    }
    return units == 2;
}

static int check_dmar(const u8 *xsdt, u64 dma) {
    if (!xsdt) return 0;
    const u8 *table = NULL;
    for (u32 i = 36; i < qual32(xsdt + 4); i += 8) {
        u64 address = qual64(xsdt + i);
        const u8 *sig = qual_span(address, 4, 1);
        if (!sig) return 0;
        if (!qual_equal(sig, "DMAR", 4)) continue;
        if (table) return 0;
        table = qual_sdt(address, "DMAR", 1, 48, 4096);
        if (!table) return 0;
    }
    return table && dmar_compatible(table, qual32(table + 4), dma);
}

// Require all DMA pages in our own EfiLoaderData reservation, no read or
// write protection, and no MMIO or framebuffer overlap. Check again on
// every ExitBootServices retry using only the final memory map.
static int dma_map_ok(const void *map, u64 size, u64 stride, Hardware hw, u64 pixels, u64 bytes) {
    if (hw.bar < 0x100000 || hw.bar >= 0xfffc0000 || (hw.bar & 0x3fff) || hw.dma < 0x100000 ||
        hw.dma > 0x100000000ull - DMA_BYTES || (hw.dma & 4095) || !pixels || !bytes ||
        pixels + bytes < pixels || (pixels < hw.bar + 0x4000 && pixels + bytes > hw.bar) ||
        (pixels < VTD_BASE + 4096 && pixels + bytes > VTD_BASE - 4096) ||
        (hw.bar < VTD_BASE + 4096 && hw.bar + 0x4000 > VTD_BASE - 4096) ||
        (hw.dma < VTD_BASE + 4096 && hw.dma + DMA_BYTES > VTD_BASE - 4096) ||
        (pixels < hw.dma + DMA_BYTES && pixels + bytes > hw.dma) ||
        (hw.bar < hw.dma + DMA_BYTES && hw.bar + 0x4000 > hw.dma) || !gp_map_ok(map, size, stride, hw.bar))
        return 0;
    int reservation = 0;
    for (u64 pos = 0; pos < size; pos += stride) {
        const MemoryRange *d = (const MemoryRange *)((const u8 *)map + pos);
        u64 first = d->physical >> 12, end = first + d->pages;
        u64 page = hw.dma >> 12;
        if (first < page + DMA_PAGES && end > page) {
            if (reservation || first > page || end < page + DMA_PAGES || d->type != 2 ||
                !(d->attributes & 8) || (d->attributes & 0x8000000000023000ull))
                return 0;
            reservation = 1;
        }
        if (first <= (VTD_BASE >> 12) && end > (VTD_BASE >> 12) &&
            ((d->type != 0 && d->type != 11) || (d->attributes & 0x2000)))
            return 0;
    }
    return reservation;
}
