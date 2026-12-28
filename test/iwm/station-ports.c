/* SPDX-License-Identifier: GPL-2.0-only */
// QEMU-only test for the production CF8/CFC primitives from acer/io.c.
// This image is separate from both the station and the simulated radio.
#include "native.h"

static u64 memory_map[32768];
typedef Status (*EndBoot)(Handle, u64);

static _Noreturn void finish(unsigned error_line) {
    // All checks are below line 128, so isa-debug-exit preserves the line.
    __asm__ volatile("outl %0, $0xf4" : : "a"(error_line));
    for (;;)
        __asm__ volatile("hlt");
}
#define CHECK(expr)                                                                                          \
    do {                                                                                                     \
        if (!(expr)) finish(__LINE__);                                                                       \
    } while (0)
static u32 selector(void) {
    u32 value;
    __asm__ volatile("inl %%dx, %%eax" : "=a"(value) : "d"((u16)0xcf8) : "memory");
    return value;
}

Status efi_main(Handle handle, System *st) {
    u32 a, b, c, d;
    u8 marker;
    __asm__ volatile("cpuid" : "=a"(a), "=b"(b), "=c"(c), "=d"(d) : "a"(0x40000000u), "c"(0));
    if (b != 0x54474354 || c != 0x43544743 || d != 0x47435447) return UNSUPPORTED;
    __asm__ volatile("inb $0xe9, %0" : "=a"(marker));
    if (marker != 0xb6) return UNSUPPORTED;
    Boot *fw = st->boot;
    EndBoot exit_boot = (EndBoot)fw->exit_services;
    Status s = INVALID;
    for (int i = 0; i < 3 && s == INVALID; ++i) {
        u64 size = sizeof memory_map, key, stride;
        u32 version;
        CHECK(!fw->map(&size, memory_map, &key, &stride, &version));
        s = exit_boot(handle, key);
    }
    __asm__ volatile("cli; cld" ::: "memory");
    CHECK(!s);

    u32 saved = selector();
    CHECK(config_word(0) == 0x10d38086 && config_word(8) >> 16 == 0x0200); // QEMU e1000e
    u32 original = config_word(4);
    CHECK((original & 0x100000) && selector() == saved);
    u32 headers[48];
    u8 offsets[48];
    int count = 0, linked = 0;
    for (u8 at = (u8)config_word(0x34); at;) {
        CHECK(at >= 0x40 && !(at & 3) && count < 48);
        offsets[count] = at;
        u32 value = config_word(at);
        headers[count++] = value;
        at = (u8)(value >> 8);
        if ((u8)value == 0x10 && at) linked = 1;
    }
    CHECK(linked && selector() == saved);

    // Check both command readbacks, then disable bus mastering and restore
    // the initial command. No BAR writes, queue setup or DMA descriptors.
    u16 masked = ((u16)original | 0x402) & ~4;
    u16 sequence[] = {masked, masked | 4, masked, (u16)original};
    for (unsigned i = 0; i < COUNT(sequence); i++) {
        write_command(sequence[i]);
        CHECK(selector() == saved);
        CHECK(config_word(4) == ((original & 0xffff0000u) | sequence[i]));
        for (int n = 0; n < count; ++n)
            CHECK(config_word(offsets[n]) == headers[n]);
    }
    for (const char *p = "PCI"; *p; ++p)
        __asm__ volatile("outb %0, $0xe9" : : "a"((u8)*p));
    finish(0);
}
_Static_assert(__LINE__ < 128, "isa-debug-exit carries only seven bits");
