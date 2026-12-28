/* SPDX-License-Identifier: GPL-2.0-only */
#include "driver.h"

/* Do not read a physical BAR address or assume CPU and PCI addresses coincide.
 * The 9000-series buffer descriptors used here require 32-bit device addresses. */
enum { MEMORY = 0x200, MASTER = 0x400, INTX_OFF = 0x400, PAGES = 64, BYTES = PAGES * 4096 };
typedef struct {
    void *base, *token;
    u64 address;
    u32 used;
    int mapped;
} Arena;
static struct {
    PciIo *io;
    Handle controller;
    u64 original;
    u16 command, link, power;
    u8 retry, link_offset, power_offset, awakened;
    int configured, active, stopped, failed;
    Arena buffers[16];
    unsigned count;
} pci;

static int matches(PciIo *io) {
    u32 id, class, sub;
    if (!io || !io->config || io->config(io, 2, 0, 1, &id) || id != 0xa3708086 ||
        io->config(io, 2, 8, 1, &class) || class != 0x02800010 || io->config(io, 2, 0x2c, 1, &sub))
        return 0;
    return hw_pci_match((u16)id, (u16)(id >> 16), (u16)sub, (u16)(sub >> 16));
}

Status claim_device(void) {
    Handle *list = NULL;
    u64 n = 0;
    Status s = boot->handles(2, &pci_io_id, NULL, &n, &list);
    if (s) return s;
    s = NOT_FOUND;
    for (u64 i = 0; i < n; ++i) {
        PciIo *io = interface(list[i], &pci_io_id);
        if (!matches(io)) continue;
        // BY_DRIVER fails if another driver owns the function. Never disconnect it.
        s = boot->open_protocol(list[i], &pci_io_id, (void **)&io, image, list[i], 0x10);
        if (s) {
            s = DENIED;
            break;
        }
        if (!matches(io) || !io->mem_read || !io->mem_write || !io->set_config || !io->attrs || !io->alloc ||
            !io->free || !io->map || !io->unmap) {
            boot->close_protocol(list[i], &pci_io_id, image, list[i]);
            s = UNSUPPORTED;
            break;
        }
        pci.io = io;
        pci.controller = list[i];
        break;
    }
    discard(list);
    return s;
}

static Status snapshot(void) {
    PciIo *io = pci.io;
    u16 status;
    u8 cap;
    if (io->attrs(io, 0, 0, &pci.original) || io->config(io, 1, 4, 1, &pci.command) ||
        io->config(io, 1, 6, 1, &status) || io->config(io, 0, 0x41, 1, &pci.retry))
        return FAULT;
    if (!(status & 16)) return 0;
    if (io->config(io, 0, 0x34, 1, &cap)) return FAULT;
    for (int i = 0; cap; i++) {
        u32 value;
        if (i >= 48 || cap < 0x40 || (cap & 3) || io->config(io, 2, cap, 1, &value)) return FAULT;
        u8 id = (u8)value;
        // Respect a driver already running with MSI or MSI-X. Inspect all capabilities before writes.
        if ((id == 5 && (value & (1u << 16))) || (id == 0x11 && (value & (1u << 31)))) return DENIED;
        if (id == 1) {
            u16 pm;
            if (cap > 0xf8 || io->config(io, 1, cap + 4, 1, &pm)) return FAULT;
            if (pm & 3) {
                // Only a reversible D3hot transition. Never risk losing BARs
                // to a function reset or take over a wake-enabled function.
                if (pci.power_offset || (pm & 3) != 3 || !(pm & 8) || (pm & 0x100) || (pci.command & 4))
                    return NOT_READY;
                pci.power_offset = cap + 4;
                pci.power = pm & ~0x8000u; // PME_Status is write-one-to-clear.
            }
        }
        if (id == 0x10) {
            if (cap > 0xec || io->config(io, 1, cap + 16, 1, &pci.link)) return FAULT;
            pci.link_offset = cap + 16;
        }
        cap = (u8)(value >> 8);
    }
    return 0;
}

static Status power_state(int wake) {
    PciIo *io = pci.io;
    u16 value = wake ? pci.power & ~3u : pci.power;
    if (io->set_config(io, 1, pci.power_offset, 1, &value)) return FAULT;
    if (wake) pci.awakened = 1;
    dd_iodelay(10000);
    u16 observed;
    if (io->config(io, 1, pci.power_offset, 1, &observed)) return FAULT;
    return (observed & 3) == (value & 3) ? 0 : NOT_READY;
}

static Status enable_device(void) {
    PciIo *io = pci.io;
    Status s = snapshot();
    if (s) return s;
    if (pci.power_offset && (s = power_state(1))) return s;
    u16 mask = pci.command | INTX_OFF, link = pci.link & ~3u;
    u8 zero = 0;
    pci.configured = 1;
    if (io->set_config(io, 1, 4, 1, &mask) || io->set_config(io, 0, 0x41, 1, &zero) ||
        (pci.link_offset && io->set_config(io, 1, pci.link_offset, 1, &link)) ||
        io->attrs(io, 2, MEMORY | MASTER, NULL))
        return FAULT;
    u16 check;
    if (io->config(io, 1, 4, 1, &check) || (check & 0x406) != 0x406) return FAULT;
    pci.active = 1;
    u32 revision = mmio_rd(CSR_HW_REV);
    if (pci.failed || !revision || revision == 0xffffffffu) return FAULT;
    return 0;
}

int io_fault(void) {
    return pci.failed || pci.stopped;
}
ULONG mmio_rd(ULONG offset) {
    u32 value;
    if (!pci.active || io_fault() || (offset & 3) || offset >= 0x4000 ||
        pci.io->mem_read(pci.io, 2, 0, offset, 1, &value)) {
        pci.failed = 1;
        return 0xffffffffu;
    }
    return value;
}
static void write_bar(u32 offset, u32 width, void *data) {
    if (!pci.active || io_fault() || (width && (offset & 3)) || offset >= 0x4000 ||
        pci.io->mem_write(pci.io, width, 0, offset, 1, data))
        pci.failed = 1;
}
void mmio_wr(ULONG offset, ULONG value) {
    write_bar(offset, 2, &value);
}
void mmio_wr8(ULONG offset, UCHAR value) {
    write_bar(offset, 0, &value);
}

static int new_arena(Arena *a) {
    PciIo *io = pci.io;
    if (io->alloc(io, 0, 4, PAGES, &a->base, 0)) return -1;
    fmemset(a->base, 0, BYTES);
    u64 bytes = BYTES;
    if (!io->map(io, 2, a->base, &bytes, &a->address, &a->token)) {
        a->mapped = 1;
        if (bytes == BYTES && a->address && !(a->address & 4095) && a->address <= 0x100000000ULL - BYTES)
            return 0;
    }
    // Even an unsuitable mapping is tracked until the PCI function is stopped.
    pci.failed = 1;
    return -1;
}
int dma_big_alloc(ULONG size, USHORT alignment, DMA *d) {
    if (!pci.active || io_fault() || !size || size > BYTES || !alignment || alignment > 4096 ||
        (alignment & (alignment - 1)))
        return -1;
    for (unsigned i = 0; i < COUNT(pci.buffers); ++i) {
        Arena *a = &pci.buffers[i];
        if (i == pci.count) {
            if (new_arena(a)) {
                if (a->base) pci.count++;
                return -1;
            }
            pci.count++;
        }
        u32 off = (a->used + alignment - 1) & ~(alignment - 1u);
        if (size > BYTES - off) continue;
        a->used = off + size;
        *d = (DMA){(u8 *)a->base + off, (u32)a->address + off};
        return 0;
    }
    return -1;
}
ULONG dma_free_bytes(void) {
    u32 bytes = BYTES * COUNT(pci.buffers);
    for (unsigned i = 0; i < pci.count; ++i)
        bytes -= pci.buffers[i].used;
    return bytes;
}

// Also used by the ExitBootServices notification. Do not allocate, signal events,
// or start an asynchronous operation in this path.
void quiesce(void) {
    if (!pci.active || pci.stopped) return;
    if (g_hw_state >= 7) {
        mmio_wr(CSR_INT_MASK, 0);
        mmio_wr(CSR_RESET, CSR_RESET_REG_FLAG_STOP_MASTER);
        (void)mmio_rd(CSR_RESET);
    }
    if (!pci.io->attrs(pci.io, 3, MASTER, NULL)) pci.stopped = 1;
}

Status release_device(void) {
    PciIo *io = pci.io;
    if (!io) return 0;
    int failed = 0;
    if (pci.active && !pci.stopped && !pci.failed && g_hw_state >= 8) hw_down();
    quiesce();
    if (pci.active && !pci.stopped) return FAULT;
    if (pci.active && io->flush && io->flush(io)) return FAULT;
    while (pci.count) {
        Arena *a = &pci.buffers[pci.count - 1];
        wipe(a->base, BYTES);
        if (a->mapped && io->unmap(io, a->token)) return FAULT;
        a->mapped = 0;
        if (io->free(io, PAGES, a->base)) return FAULT;
        pci.count--;
    }
    if (pci.configured) {
        // Leave bus mastering off after a device fault, even if the BIOS enabled it.
        u64 attrs = pci.failed ? pci.original & ~((u64)MASTER) : pci.original;
        u16 cmd = pci.failed ? pci.command & ~4u : pci.command;
        if (pci.link_offset && io->set_config(io, 1, pci.link_offset, 1, &pci.link)) failed = 1;
        if (io->set_config(io, 0, 0x41, 1, &pci.retry)) failed = 1;
        if (io->attrs(io, 1, attrs, NULL)) failed = 1;
        if (io->set_config(io, 1, 4, 1, &cmd)) failed = 1;
    }
    if (pci.awakened && power_state(0)) failed = 1;
    if (boot->close_protocol(pci.controller, &pci_io_id, image, pci.controller)) return FAULT;
    pci = (typeof(pci)){0};
    return failed ? FAULT : 0;
}

// A switch event can be missed while the service timer is idle between
// a survey and Join. Check the input again before either operation.
Status check_radio(void) {
    if (!g_hw_ready || io_fault() || g_fw_error || g_hw_err) return FAULT;
    int state = iwl_check_rfkill();
    if (state)
        report(state < 0 ? L"9560 cannot read radio status"
                         : L"9560 radio blocked - check airplane mode, then Scan");
    return state ? FAULT : 0;
}

Status activate(void) {
    if (g_hw_failed || !pci.io || pci.stopped) return NOT_READY;
    if (g_hw_ready) return check_radio();
    if (!g_fwblob.done) return NOT_READY;
    reset_error();
    Status s = enable_device();
    if (!s && !clock_start()) s = TIMEOUT;
    if (s)
        report(s == DENIED      ? L"9560 already in use"
               : s == NOT_READY ? L"9560 PCI power unavailable"
                                : L"9560 PCI setup failed");
    else {
        int rc = hw_up();
        if (pci.failed) {
            report(L"9560 PCI or DMA error");
            s = FAULT;
        } else if (rc == IWL_RADIO_UNREADABLE) {
            // Avoid further BAR writes on an unresponsive device. Quiesce
            // through PCI attributes and leave bus mastering disabled.
            pci.failed = 1;
            s = FAULT;
        } else if (rc == IWL_RADIO_BLOCKED)
            s = NO_MEDIA;
        else if (rc || hw_fw_dead())
            s = FAULT;
    }
    drop_firmware();
    if (s) {
        g_hw_failed = 1;
        if (release_device()) {
            report(L"9560 cannot release PCI device");
            return FAULT;
        }
        return s;
    }
    fmemcpy(mode.mac, g_hw_mac, 6);
    fmemcpy(mode.permanent, g_hw_mac, 6);
    return 0;
}
