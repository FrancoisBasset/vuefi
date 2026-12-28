// SPDX-License-Identifier: MIT
// VM-only stimulus for two delay settings and a no-command control.
// Boot services and the subsequent handoff are real. No port I/O at all.
#include "../platform.h"
static u64 trigger;
static int requests;
static Text check_target(void) {
    u32 a, b, c, d;
    __asm__ volatile("cpuid" : "=a"(a), "=b"(b), "=c"(c), "=d"(d) : "a"(0x40000000u), "c"(0));
    if (b != 0x54474354 || c != 0x43544743 || d != 0x47435447) return L"TCG requis";
    trace.pre_gp = 0x40000;
    return NULL;
}
static u32 read_gp(void) {
    if (requests > 1) return 0;
    return requests && now_us() - trigger >= 24000 ? 0x08040000u : 0x40000u;
}
static u16 read_pm(void) {
    return !!requests;
}
static void enable_acpi(void) {
    trigger = now_us();
    ++requests;
}
#define TARGET_TITLE L"Simulation TCG   /   ACPI et radio simulés"
#include "../session.h"
