/* SPDX-License-Identifier: GPL-2.0-only */
#pragma once
static int ps2_read(void) {
    u8 state, data;
    __asm__ volatile("inb $0x64, %0" : "=a"(state) : : "memory");
    if (!(state & 1) || state == 0xff) return -1;
    __asm__ volatile("inb $0x60, %0" : "=a"(data) : : "memory");
    return state & 0xe0 ? -2 : data; // AUX, parity or timeout
}
