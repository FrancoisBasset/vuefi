/* SPDX-License-Identifier: GPL-2.0-only */
#pragma once
#include "driver.h"

// Only the loader may supply the Intel BAR and the physical DMA arena.
// No addresses or register numbers are taken from the UI or a profile.
enum { DMA_BYTES = 4 * 1024 * 1024, DMA_PAGES = DMA_BYTES / 4096 };
typedef struct {
    u64 bar, dma;
} Hardware;

#define VTD_BASE 0xfed91000ull

// PH317-52 DRHD. Keep the actual register checks in the host tests.
// VT-d GSTS.TES and PMEN (when PLMR or PHMR is supported) must be clear.
// Do not change the DMA policy established by the platform.
static inline int remapping_idle(const volatile u32 *unit) {
    u32 version = unit[0], cap = unit[2];
    if (version != 0x10 || !cap || cap == 0xffffffffu || (unit[0x1c / 4] & (1u << 31))) return 0;
    return !(cap & 0x60) || !(unit[0x64 / 4] & 0x80000001u);
}
int bus_start(Hardware hw);
u32 last_stage(void);
// Snapshot before shutdown can change PCI_COMMAND again. Only completed
// reads are meaningful. No physical addresses or network data here.
typedef struct {
    u16 initial, masked, master;
    u8 reads, express, next;
} PciTrace;
const PciTrace *pci_trace(void);
void pool_clear(void);
int pool_fault(void);

// The hardware implementation is linked only to the Acer image. Test
// fixtures implement these primitives in memory in a separate executable.
u32 config_word(u8 offset);
void write_command(u16 command);
u32 bar_load(u64 base, u32 offset);
void bar_store(u64 base, u32 offset, u32 value, int byte);
int translation_idle(void);
int read_keyboard(void);
