/* SPDX-License-Identifier: GPL-2.0-only */
// PH317-52 only, one CPU with interrupts masked after ExitBootServices.
// Configuration mechanism 1 addresses just 0000:00:14.3. Never size a BAR,
// change MSI routing, program the IOMMU or write to the EC.
#include "native.h"

static u32 select_register(u8 offset) {
    u32 old;
    u32 address = 0x80000000u | (20u << 11) | (3u << 8) | (offset & 0xfc);
    __asm__ volatile("inl %%dx, %%eax" : "=a"(old) : "d"((u16)0xcf8) : "memory");
    __asm__ volatile("outl %%eax, %%dx" : : "a"(address), "d"((u16)0xcf8) : "memory");
    return old;
}
static void restore_register(u32 old) {
    __asm__ volatile("outl %%eax, %%dx" : : "a"(old), "d"((u16)0xcf8) : "memory");
}
u32 config_word(u8 offset) {
    u32 old = select_register(offset), value;
    __asm__ volatile("inl %%dx, %%eax" : "=a"(value) : "d"((u16)0xcfc) : "memory");
    restore_register(old);
    return value;
}
void write_command(u16 command) {
    u32 old = select_register(4);
    // Word access leaves the PCI status W1C bits untouched.
    __asm__ volatile("outw %%ax, %%dx" : : "a"(command), "d"((u16)0xcfc) : "memory");
    restore_register(old);
}

u32 bar_load(u64 base, u32 offset) {
    u32 value = *(volatile u32 *)(base + offset);
    __asm__ volatile("lfence" ::: "memory");
    return value;
}
void bar_store(u64 base, u32 offset, u32 value, int byte) {
    // Publish descriptors before ringing a doorbell on the coherent x64 bus.
    __asm__ volatile("sfence" ::: "memory");
    if (byte)
        *(volatile u8 *)(base + offset) = (u8)value;
    else
        *(volatile u32 *)(base + offset) = value;
}

// Intel VT-d 5.0 §11.4.4.2 (GSTS.TES), §11.4 (PMEN). Only the DRHD
// covering this function, as confirmed by the DMAR qualification step.
// TES, protected-memory regions and invalid reads all fail closed.
int translation_idle(void) {
    return remapping_idle((const volatile u32 *)VTD_BASE);
}

#include "ps2.h"
int read_keyboard(void) {
    return ps2_read();
}
