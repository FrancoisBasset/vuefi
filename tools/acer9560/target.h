// SPDX-License-Identifier: MIT
#pragma once
#include "qualify.h"
#include "pci.h"

static Text check_target(void) {
    Text error = qualify();
    if (error) return error;
    return prepare_gp(&gp_register, &trace.pre_gp);
}
static u32 read_gp(void) {
    return *gp_register;
}
static u16 read_pm(void) {
    u16 value;
    __asm__ volatile("inw %%dx, %%ax" : "=a"(value) : "d"((u16)0x1804) : "memory");
    return value;
}
// ACPI 6.5 §16.3.1 and §5.2.9. Only after boot services have ended,
// on the BSP, when both legacy fields and extended GAS were validated.
// Never accept port numbers or commands from arguments or user data.
static void enable_acpi(void) {
    __asm__ volatile("outb %%al, %%dx" : : "a"((u8)0xa0), "d"((u16)0xb2) : "memory");
}
