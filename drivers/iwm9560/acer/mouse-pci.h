/* SPDX-License-Identifier: GPL-2.0-only */
// Optional, direct-attached boot mouse. Keep only scalar values across
// ExitBootServices. Never retain a USB protocol, firmware ring or mapping.
#pragma once
#include "usbio.h"

typedef struct {
    u64 base, dma;
    u32 bytes, device;
    u8 port, ep0, mapped;
} MouseHost;
static MouseHost mouse_host;
// Preserve numeric evidence across mouse_stop(). No firmware addresses,
// user text, Wi-Fi credentials or USB serial numbers enter the diagnostic.
static struct {
    u32 stage, detail, port, legacy, event, reports, last, grips, ports, scratch, usb2;
} mouse_diag;
static void mouse_stage(u32 stage, Text status) {
    mouse_diag.stage = stage;
    mouse_diag.detail = 0;
#if !IWM_HEADLESS
    mouse_status = status;
#endif
}
// Reserve before ExitBootServices. Only inspect HCSPARAMS2 after handoff.
enum { MOUSE_SCRATCH_PAGES = 64, MOUSE_PAGES = 8 + MOUSE_SCRATCH_PAGES };

#ifdef IWM_TEST_ENTROPY
// OVMF may place the emulated 64-bit BAR above 4 GiB.
#define MOUSE_PCI_ID 0x000d1b36u
#define MOUSE_USB_ID 0x00010627u
#define MOUSE_USB_SPEED 1
#define MOUSE_BAR_SIZE 0x4000u
#define MOUSE_LIMIT (1ull << 47)
#else
#define MOUSE_PCI_ID 0xa36d8086u
#define MOUSE_USB_ID 0xc062046du
#define MOUSE_USB_SPEED 2
#define MOUSE_BAR_SIZE 0x10000u
#define MOUSE_LIMIT (1ull << 32)
#endif

// Configuration mechanism 1, 0000:00:14.0 only, on the BSP after handoff.
// Only write the command halfword. Leave W1C status bits and routing alone.
static u32 mouse_config(PciIo *io, u8 offset, int command) {
    u32 value;
    if (io) return gp_config(io, offset, &value) ? value : 0xffffffffu;
    u32 old, address = 0x8000a000u | (offset & 0xfc);
    __asm__ volatile("inl %%dx, %%eax" : "=a"(old) : "d"((u16)0xcf8) : "memory");
    __asm__ volatile("outl %%eax, %%dx" : : "a"(address), "d"((u16)0xcf8) : "memory");
    if (offset == 4 && command >= 0)
        __asm__ volatile("outw %%ax, %%dx" : : "a"((u16)command), "d"((u16)0xcfc) : "memory");
    __asm__ volatile("inl %%dx, %%eax" : "=a"(value) : "d"((u16)0xcfc) : "memory");
    __asm__ volatile("outl %%eax, %%dx" : : "a"(old), "d"((u16)0xcf8) : "memory");
    return value;
}

static int mouse_identity(PciIo *io, u16 *command) {
    if (mouse_config(io, 0, -1) != MOUSE_PCI_ID || mouse_config(io, 8, -1) >> 8 != 0x0c0330 ||
        mouse_config(io, 0x10, -1) != ((u32)mouse_host.base | 4) ||
        mouse_config(io, 0x14, -1) != mouse_host.base >> 32)
        return 0;
    u32 status = mouse_config(io, 4, -1);
    if (status == 0xffffffffu || !(status & 0x100000)) return 0;
    *command = (u16)status;
    int power = 0;
    u8 at = (u8)mouse_config(io, 0x34, -1);
    for (unsigned n = 0; at; ++n) {
        if (at < 0x40 || (at & 3) || n == 48) return 0;
        u32 v = mouse_config(io, at, -1);
        u8 id = (u8)v;
        if (v == 0xffffffffu || (id == 5 && (v & 0x10000)) || (id == 0x11 && (v & 0x80000000u))) return 0;
        if (id == 1) {
            if (power || at > 0xf8 || (mouse_config(io, at + 4, -1) & 3)) return 0;
            power = 1;
        }
        at = (u8)(v >> 8);
    }
#ifdef IWM_TEST_ENTROPY
    return 1; // qemu-xhci has no PM capability.
#else
    return power;
#endif
}

static int mouse_aperture(PciIo *io) {
    GpPciIo *pci = (GpPciIo *)io;
    void *resources = NULL;
    mouse_diag.stage = 2;
    if (!io->config || !pci->get_bar || pci->get_bar(io, 0, NULL, &resources) || !resources) return 0;
    const u8 *q = resources;
    mouse_diag.detail = (u32)gp_qword(q + 38);
    int ok = qual32(q) == 0x2b8a && !gp_qword(q + 30) && gp_qword(q + 38) == MOUSE_BAR_SIZE;
    u64 base = ok ? gp_qword(q + 14) : 0;
    bs->free(resources);
    if (base < 0x100000 || base > MOUSE_LIMIT - MOUSE_BAR_SIZE || (base & (MOUSE_BAR_SIZE - 1))) return 0;
    mouse_host.base = base;
    mouse_host.bytes = MOUSE_BAR_SIZE;
    u16 command;
    mouse_diag.stage = 3;
#if !IWM_HEADLESS
    mouse_diag.detail = mouse_config(io, 4, -1);
#endif
    return mouse_identity(io, &command) && (command & 2);
}

// Compare each full node with the device path of the qualified PCI
// controller. Firmware can insert vendor nodes before the PCI function.
// A direct mouse has exactly one more USB node, never a downstream hub.
static const u8 *mouse_child_path(const u8 *parent, const u8 *child) {
    static const u8 pci[] = {1, 1, 6, 0, 0, 20};
    if (!parent || !child) return NULL;
    int at_controller = 0;
    for (unsigned i = 0; i < 12; ++i) {
        u32 h = qual32(parent);
        if (h == 0x4ff7f) return at_controller ? child : NULL;
        unsigned length = h >> 16;
        if (length < 4 || length > 256 || qual32(child) != h || !qual_equal(parent, child, length))
            return NULL;
        if (!i && (parent[0] != 2 || (parent[1] != 1 && parent[1] != 2) || length < 12)) return NULL;
        if (parent[0] == 0x7f || (parent[0] == 3 && parent[1] == 5)) return NULL;
        at_controller = length == sizeof pci && qual_equal(parent, pci, sizeof pci);
        parent += length;
        child += length;
    }
    return NULL;
}
static int mouse_device(const u8 *parent, Handle handle) {
    const u8 *node = mouse_child_path(parent, protocol(handle, &path_id));
    if (!node) return 0;
    if (qual32(node) != 0x60503 || node[4] == 255 || node[5] || qual32(node + 6) != 0x4ff7f) return 0;
    u8 port = node[4] + 1; // EFI_USB_DEVICE_PATH is zero based.
    Usb *usb = protocol(handle, &usb_id);
    u8 dev[18], iface[9];
    if (!usb || !usb->descriptor || !usb->interface || usb->descriptor(usb, dev) || dev[0] != 18 ||
        dev[1] != 1 || qual32(dev + 8) != MOUSE_USB_ID || dev[7] != 8 || usb->interface(usb, iface) ||
        iface[0] != 9 || iface[1] != 4 || iface[2] || iface[3] || iface[4] != 1 || iface[5] != 3 ||
        iface[6] != 1 || iface[7] != 2)
        return 0;
    mouse_diag.port = port;
    mouse_host.port = port;
    mouse_host.ep0 = dev[7];
    mouse_host.device = MOUSE_USB_ID;
    return 1;
}

static Handle mouse_find_controller(void) {
    mouse_stage(1, L"Souris USB / contrôleur PCI non reconnu par le firmware");
    Handle *list = NULL, controller = NULL;
    u64 count = 0;
    if (!bs || !bs->handles || !bs->free || !bs->protocol ||
        bs->handles(2, &pci_io_id, NULL, &count, &list) || !list)
        return 0;
    for (u64 i = 0; i < count; ++i) {
        PciIo *io = list[i] ? protocol(list[i], &pci_io_id) : NULL;
        u64 segment, bus, slot, function;
        if (!io || !io->location || io->location(io, &segment, &bus, &slot, &function) || segment || bus ||
            slot != 20 || function)
            continue;
        if (controller || !mouse_aperture(io)) {
            controller = NULL;
            break;
        }
        controller = list[i];
    }
    bs->free(list);
    return controller;
}
static int mouse_enumerate(Handle controller) {
    Handle *list = NULL;
    u64 count = 0;
    mouse_diag.grips = 0;
    mouse_stage(4, L"Souris USB / interface USB absente du firmware");
    const u8 *parent = protocol(controller, &path_id);
    if (!parent || bs->handles(2, &usb_id, NULL, &count, &list) || !list) return 0;
    mouse_diag.grips = (u32)count;
    mouse_stage(5, L"Souris USB / Logitech non détectée en connexion directe");
    int found = 0;
    for (u64 i = 0; !found && i < count; ++i)
        if (list[i]) found = mouse_device(parent, list[i]);
    bs->free(list);
    return found;
}

static int mouse_probe(void) {
    Handle controller = mouse_find_controller();
    if (!controller) return 0;
    // The firmware path is only a hint. The mouse can be moved or
    // connected for the first time after ExitBootServices.
    mouse_host.ep0 = 8;
    mouse_host.device = MOUSE_USB_ID;
    mouse_enumerate(controller);
    return 1;
}

static int mouse_excludes(u64 first, u64 last) {
    return last >= first && (first >= mouse_host.base + MOUSE_BAR_SIZE || last < mouse_host.base) &&
           (first >= mouse_host.dma + MOUSE_PAGES * 4096 || last < mouse_host.dma);
}

#ifndef IWM_TEST_ENTROPY
// board.h already restricts the first DRHD to graphics and requires the
// second to include all other devices. Unlike the radio, USB may have an
// RMRR. Never use any part of it for the controller BAR or our DMA rings.
static int mouse_dmar(void) {
    if (!qual_xsdt) return 0;
    for (u32 i = 36; i < qual32(qual_xsdt + 4); i += 8) {
        const u8 *t = qual_sdt(qual64(qual_xsdt + i), "DMAR", 1, 48, 4096);
        if (!t) continue;
        u32 size = qual32(t + 4);
        if (!dmar_compatible(t, size, 0)) return 0;
        for (u32 at = 48; at < size; at += qual32(t + at) >> 16)
            if (t[at] == 1 && !mouse_excludes(qual64(t + at + 8), qual64(t + at + 16))) return 0;
        return 1;
    }
    return 0;
}
#endif

static int mouse_map_ok(const void *map, u64 size, u64 stride) {
    u64 base = mouse_host.base, dma = mouse_host.dma, pixels = (u64)fb.base;
    if (mouse_host.bytes != MOUSE_BAR_SIZE || base < 0x100000 || base > MOUSE_LIMIT - MOUSE_BAR_SIZE ||
        (base & (MOUSE_BAR_SIZE - 1)) || dma < 0x100000 || dma > 0x100000000ull - MOUSE_PAGES * 4096 ||
        (dma & 4095) || (dma < base + MOUSE_BAR_SIZE && dma + MOUSE_PAGES * 4096 > base) ||
        !mouse_excludes(hardware.bar, hardware.bar + 0x3fff) ||
        !mouse_excludes(hardware.dma, hardware.dma + DMA_BYTES - 1) ||
        !mouse_excludes(pixels, pixels + 4ull * fb.stride * fb.height - 1) ||
        !mouse_excludes(VTD_BASE - 4096, VTD_BASE + 4095))
        return 0;
    for (unsigned off = 0; off < MOUSE_BAR_SIZE; off += 0x4000)
        if (!gp_map_ok(map, size, stride, base + off)) return 0;
#ifndef IWM_TEST_ENTROPY
    if (!mouse_dmar()) return 0;
#endif
    int reserved = 0;
    u64 page = dma >> 12;
    for (u64 pos = 0; pos < size; pos += stride) {
        const MemoryRange *d = (const MemoryRange *)((const u8 *)map + pos);
        u64 first = d->physical >> 12, end = first + d->pages;
        if (first >= page + MOUSE_PAGES || end <= page) continue;
        if (reserved || first > page || end < page + MOUSE_PAGES || d->type != 2 || !(d->attributes & 8) ||
            (d->attributes & 0x8000000000023000ull))
            return 0;
        reserved = 1;
    }
    return reserved;
}

static int mouse_pci(int state) {
    static int prepared;
    u16 command;
    if (boot || bs || !mouse_host.mapped || !mouse_host.dma || state < -1 || state > 1 ||
        (state && !prepared) || !mouse_identity(NULL, &command))
        return 0;
    if (state >= 0 && !translation_idle()) return 0;
    // Keep INTx masked. Bus mastering is only needed after controller reset.
    u16 want = (command | 0x402) & ~4;
    if (state > 0) want |= 4;
    if ((u16)mouse_config(NULL, 4, want) != want) return 0;
    prepared = state >= 0;
    return 1;
}
