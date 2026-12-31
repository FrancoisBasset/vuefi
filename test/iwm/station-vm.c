/* SPDX-License-Identifier: GPL-2.0-only */
// QEMU only. Boot and exit real OVMF, then exercise the driver, station,
// TSC, PS/2, framebuffer, DHCP and shutdown with a simulated PCI function.
#include "station-model.h"
#include "platform.h"
#include "qualify.h"
#include "pci.h"
#include "board.h"
#include "ps2.h"
#define TARGET_TITLE L"Test TCG   /   Intel 9560 et réseaux simulés   /   PCI 2"

static Hardware hardware;
static int requests;
// The test harness uses the QEMU debug console's readback byte to
// exercise negative paths without control files or production flags.
enum {
    HOLD_RADIO = 0xb1,
    HOLD_DMA = 0xb2,
    ALREADY_ACTIVE = 0xb3,
    SHORT_CALIBRATION = 0xb4,
    NO_MASTER = 0xb5
};
static u8 scenario;
static u64 trigger;
static Text check_board(void) {
    u32 a, b, c, d;
    __asm__ volatile("cpuid" : "=a"(a), "=b"(b), "=c"(c), "=d"(d) : "a"(0x40000000u), "c"(0));
    if (b != 0x54474354 || c != 0x43544743 || d != 0x47435447) return L"TCG requis";
    __asm__ volatile("inb $0xe9, %0" : "=a"(scenario));
#ifdef IWM_APP
    wire_enabled = scenario == 0xb7;
#endif
    hardware.bar = MOCK_BAR;
    model_init(hardware.dma);
    chip.phy_groups = 1;
    chip.bad_calibration = scenario == SHORT_CALIBRATION;
    peer.remapped = scenario == HOLD_DMA;
    peer.deny_master = scenario == NO_MASTER;
    chip.radio_off = scenario != ALREADY_ACTIVE;
    trace.pre_gp = chip.radio_off ? 0x40000 : 0x8040000;
    return NULL;
}
static u32 read_gp(void) {
    if (requests > 1) return 0;
    // Keep the simulated radio closed long enough to type into the real
    // component before its first network operation. Other cases boot fast.
    u64 delay = scenario == 0xb7 ? 2200000 : scenario == 0xb8 ? 1900000 : 10000;
    if (requests && scenario != HOLD_RADIO && now_us() - trigger >= delay) chip.radio_off = 0;
    return chip.radio_off ? 0x40000 : 0x8040000;
}
static u16 read_pm(void) {
    return scenario == ALREADY_ACTIVE || requests > 0;
}
static void enable_acpi(void) {
    HW_CHECK(!boot && !bs && !st && chip.radio_off && !chip.writes && !requests);
    trigger = now_us();
    requests++;
    if (scenario == HOLD_RADIO || scenario == HOLD_DMA) {
        u8 marker = chip.fault ? '!' : scenario == HOLD_RADIO ? 'B' : 'D';
        __asm__ volatile("outb %0, $0xe9" ::"a"(marker));
    }
}
// State markers from a test-only device. Do not write SSIDs, passwords,
// keys or network frames to the console.
int read_keyboard(void) {
    static int last = -1, last_ip;
    // A production app can keep servicing keys after a failed ACPI
    // transition. The controller and DHCP must remain untouched throughout.
    if (!trace.result || scenario == HOLD_RADIO) {
        HW_CHECK(!chip.writes && !chip.images && !chip.scans && !peer.dhcp);
        return ps2_read();
    }
    if (station.phase == FAILURE) {
        HW_CHECK(!mode.present && !g_authorized && !peer.dhcp);
        HW_CHECK(!station.target.ssid.size && !station.length);
        for (size_t i = 0; i < sizeof station.target.password; i++)
            HW_CHECK(!station.target.password[i]);
        if (scenario == NO_MASTER) {
            const PciTrace *pci = pci_trace();
            HW_CHECK(!last_stage() && !station.retry && !chip.scans && !chip.images && !(chip.config[4] & 4));
            HW_CHECK(pci->reads == 3 && pci->master == 0x402 && pci->next == 0x80);
        }
        if (scenario == SHORT_CALIBRATION)
            HW_CHECK(last_stage() == 0x23 && !station.retry && !chip.scans && !(chip.config[4] & 4));
    }
    if (chip.fault || requests != (scenario != ALREADY_ACTIVE) || boot || bs)
        __asm__ volatile("outb %0, $0xe9" ::"a"((u8)'!'));
    if (last != (int)station.phase || last_ip != station.has_ip) {
        u8 marker = station.has_ip ? 'I' : "SLPAJFX"[station.phase];
        __asm__ volatile("outb %0, $0xe9" ::"a"(marker));
        last = station.phase;
        last_ip = station.has_ip;
    }
    return ps2_read();
}
#include "loader.h"
