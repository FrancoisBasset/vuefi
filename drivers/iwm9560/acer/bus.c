/* SPDX-License-Identifier: GPL-2.0-only */
// One PH317-52 function. All of these calls run after ExitBootServices.
// Reject an unfamiliar PCI configuration before any config or BAR write.
#include "native.h"

enum { DECODE = 2, MASTER = 4, NO_INTX = 0x400 };
static struct {
    Hardware hw;
    u32 used, stopped_at;
    PciTrace pci;
    int accepted, configured, active, stopped, failed;
} bus;

const PciTrace *pci_trace(void) {
    return &bus.pci;
}

static int identity(void) {
    return config_word(0) == 0xa3708086 && config_word(8) == 0x02800010 && config_word(0x2c) == 0x00348086 &&
           config_word(0x10) == (bus.hw.bar | 4) && !config_word(0x14);
}
static int reject(Text reason) {
    report(reason);
    return 0;
}
static int inspect_config(void) {
    if (!identity()) return reject(L"Identité PCI ou adresse de la carte modifiée");
    u32 command = config_word(4);
    if (command == 0xffffffffu || !(command & 0x100000) || !(command & DECODE))
        return reject(L"Registres PCI de la 9560 inaccessibles");
    bus.pci = (PciTrace){.initial = (u16)command, .reads = 1};
    u8 at = (u8)config_word(0x34);
    int power = 0;
    for (unsigned i = 0; at; ++i) {
        if (at < 0x40 || (at & 3) || i >= 48) return reject(L"Liste de capacités PCI invalide");
        u32 v = config_word(at);
        u8 id = (u8)v;
        if (v == 0xffffffffu || (id == 5 && (v & (1u << 16))) || (id == 0x11 && (v & (1u << 31))))
            return reject(L"Interruptions MSI actives ou configuration invalide");
        // On A370 the byte at 0x41 belongs to PCIe's capability header.
        // Follow NEXT read-only. It is not a writable retry timeout.
        if (id == 0x10) {
            bus.pci.express = at;
            bus.pci.next = (u8)(v >> 8);
        }
        if (id == 1) {
            if (power || at > 0xf8 || (config_word(at + 4) & 3))
                return reject(L"Carte hors tension ou état PCI inconnu");
            power = 1;
        }
        at = (u8)(v >> 8);
    }
    return power || reject(L"Gestion de l'alimentation PCI introuvable");
}

int bus_start(Hardware hw) {
    if (boot || bus.accepted || hw.bar < 0x100000 || hw.bar >= 0xfffc0000 || (hw.bar & 0x3fff) ||
        hw.dma < 0x100000 || hw.dma > 0x100000000ull - DMA_BYTES || (hw.dma & 4095) ||
        (hw.bar < hw.dma + DMA_BYTES && hw.bar + 0x4000 > hw.dma))
        return 0;
    bus.hw = hw;
    if (!inspect_config() || !hw_pci_match(0x8086, 0xa370, 0x8086, 0x0034)) return 0;
    bus.accepted = 1;
    return 1;
}

u32 last_stage(void) {
    return g_hw_state ? g_hw_state : bus.stopped_at;
}
int device_available(void) {
    return bus.accepted && !bus.stopped;
}
static int command_matches(u16 expected, u16 *observed, const char *why) {
    write_command(expected);
    *observed = (u16)config_word(4);
    bus.pci.reads++;
    if (*observed == expected) return 1;
    dd_err(why, ((u32)expected << 16) | *observed);
    return 0;
}
Status enable_device(void) {
    if (!device_available() || bus.configured || !inspect_config()) return DENIED;
    if (!translation_idle()) {
        dd_err("VT-d active before PCI setup", 0);
        return UNSUPPORTED;
    }
    u32 gp = bar_load(bus.hw.bar, CSR_GP_CNTRL);
    if (iwl_invalid_read(gp) || !(gp & CSR_GP_CNTRL_REG_FLAG_HW_RF_KILL_SW)) return NO_MEDIA;
    // The previous physical probe reported the low 16 bits. Check the
    // same field while the device is still read-only.
    u32 rev = bar_load(bus.hw.bar, CSR_HW_REV);
    if (iwl_invalid_read(rev) || (rev & 0xffff) != 0x312) {
        dd_err("unexpected MAC revision", rev);
        return FAULT;
    }
    // Mask INTx and stop any previous mastering before exposing buffers.
    u16 masked = (bus.pci.initial | NO_INTX) & ~MASTER;
    bus.configured = 1;
    if (!command_matches(masked, &bus.pci.masked, "PCI mask expected/read")) return FAULT;
    if (!identity()) {
        dd_err("PCI identity or BAR changed", 0);
        return FAULT;
    }
    if (!translation_idle()) {
        dd_err("VT-d active before DMA", 0);
        return UNSUPPORTED;
    }
    fmemset((void *)bus.hw.dma, 0, DMA_BYTES);
    __asm__ volatile("mfence" ::: "memory");
    if (!command_matches(masked | MASTER, &bus.pci.master, "PCI master expected/read")) return FAULT;
    bus.active = 1;
    return 0;
}
int io_fault(void) {
    return bus.failed || bus.stopped;
}
void dd_bus_fault(void) {
    bus.failed = 1;
}

static int accessible(u32 offset, int byte) {
    if (bus.active && !io_fault() && offset < 0x4000 && (byte || !(offset & 3))) return 1;
    dd_bus_fault();
    return 0;
}
ULONG mmio_rd(ULONG offset) {
    if (!accessible(offset, 0)) return 0xffffffffu;
    return bar_load(bus.hw.bar, offset);
}
void mmio_wr(ULONG offset, ULONG value) {
    if (accessible(offset, 0)) bar_store(bus.hw.bar, offset, value, 0);
}
void mmio_wr8(ULONG offset, UCHAR value) {
    if (accessible(offset, 1)) bar_store(bus.hw.bar, offset, value, 1);
}

int dma_big_alloc(ULONG size, USHORT alignment, DMA *d) {
    if (!bus.active || io_fault() || !d || !size || !alignment || alignment > 4096 ||
        (alignment & (alignment - 1)))
        return -1;
    u32 off = (bus.used + alignment - 1u) & ~(alignment - 1u);
    if (size > DMA_BYTES - off) return -1;
    bus.used = off + size;
    u64 address = bus.hw.dma + off;
    *d = (DMA){(u8 *)address, (u32)address};
    return 0;
}
ULONG dma_free_bytes(void) {
    return DMA_BYTES - bus.used;
}

// No further allocations or reinitialization after shutdown. Remain in
// control until ResetSystem. Never restore a previous bus-master enable.
void quiesce(void) {
    if (!bus.configured || bus.stopped) return;
    if (!identity()) {
        dd_bus_fault();
        return;
    }
    if (bus.active && !bus.failed && g_hw_state >= 7) {
        mmio_wr(CSR_INT_MASK, 0);
        mmio_wr(CSR_RESET, CSR_RESET_REG_FLAG_STOP_MASTER);
        (void)mmio_rd(CSR_RESET);
    }
    write_command((bus.pci.initial | NO_INTX) & ~MASTER);
    if ((config_word(4) & (NO_INTX | MASTER | DECODE)) != (NO_INTX | DECODE)) {
        dd_bus_fault();
        return;
    }
    bus.active = 0;
    bus.stopped = 1;
    __asm__ volatile("mfence" ::: "memory");
    wipe((void *)bus.hw.dma, DMA_BYTES);
}
Status release_device(void) {
    if (g_hw_state) bus.stopped_at = g_hw_state;
    if (bus.active && !io_fault() && g_hw_state >= 8) hw_down();
    quiesce();
    return bus.configured && !bus.stopped ? FAULT : 0;
}

Status publish_snp(void) {
    // The local Ethernet adapter consumes the SNP operations directly.
    return bus.active && !io_fault() ? 0 : NOT_READY;
}
