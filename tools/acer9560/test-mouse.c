/* SPDX-License-Identifier: GPL-2.0-only */
// Host-only. Supply PCI configuration and USB descriptors in RAM. Never
// enter the native CF8 path, enable bus mastering or access physical memory.
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "types.h"
#include "efi.h"
#include "qualify.h"
static int valid_gp(u32 value) {
    assert(!"Unexpected radio access");
    return 0;
}
#include "pci.h"
#include "../../drivers/iwm9560/acer/board.h"

static Hardware hardware = {.bar = 0xb0000000, .dma = 0x200000};
static struct {
    u32 height, stride;
    void *base;
} fb = {480, 800, (void *)0x91000000};
static Text mouse_status;
#include "../../drivers/iwm9560/acer/mouse-pci.h"

static u32 cfg[64] = {[0] = 0xa36d8086,  [1] = 0x100006,      [2] = 0x0c033010,    [4] = 0xa0000004,
                      [0x34 / 4] = 0x40, [0x40 / 4] = 0x5001, [0x50 / 4] = 0x6005, [0x60 / 4] = 0x11};
static Status config(PciIo *io, u32 width, u32 offset, u64 count, void *out) {
    assert(io && width == 2 && offset < sizeof cfg && !(offset & 3) && count == 1);
    *(u32 *)out = cfg[offset / 4];
    return 0;
}
static void check_identity(void) {
    PciIo pci = {.config = config};
    u16 command;
    assert(mouse_identity(&pci, &command) && command == 6);
    const struct {
        unsigned offset, value;
    } invalid[] = {
        {0, 0xa3708086}, {0, 0x000d1b36},   {8, 0x02800010}, {0x10, 0xa0010004},
        {0x14, 1},       {0x34, 0x41},      {0x40, 0x4001}, // Misaligned and cyclic capability lists.
        {0x40, 0},       {0x44, 2},                         // Missing power management and D2.
        {0x50, 0x16005}, {0x60, 0x80000011}                 // Active MSI or MSI-X.
    };
    for (unsigned i = 0; i < COUNT(invalid); ++i) {
        u32 *word = &cfg[invalid[i].offset / 4], saved = *word;
        *word = invalid[i].value;
        assert(!mouse_identity(&pci, &command));
        *word = saved;
    }
}

static const u8 parent[] = {2, 1, 12, 0, 0xd0, 0x41, 3, 10, 0, 0, 0, 0, 1, 1, 6, 0, 0, 20, 127, 255, 4, 0};
static u8 path[34];
// Device and configuration descriptors of the low-speed 046d:c062.
static u8 device_desc[18] = {18, 1, 0, 2, 0, 0, 0, 8, 0x6d, 4, 0x62, 0xc0, 0, 0x31, 1, 2, 0, 1};
static u8 config_desc[34] = {9, 2, 34,   0,    1, 1, 0, 0xa0, 0x31, 9, 4, 0, 0,    1, 3, 1, 2,
                             0, 9, 0x21, 0x10, 1, 0, 1, 0x22, 0x47, 0, 7, 5, 0x81, 3, 6, 0, 10};
// HID report descriptor read from the 046d:c062. Eight buttons, packed
// signed 12-bit X/Y, signed vertical wheel and a separate AC Pan byte.
static u8 report_desc[] = {0x05, 0x01, 0x09, 0x02, 0xa1, 0x01, 0x09, 0x01, 0xa1, 0x00, 0x05, 0x09,
                           0x19, 0x01, 0x29, 0x08, 0x15, 0x00, 0x25, 0x01, 0x95, 0x08, 0x75, 0x01,
                           0x81, 0x02, 0x95, 0x00, 0x81, 0x03, 0x05, 0x01, 0x09, 0x30, 0x09, 0x31,
                           0x16, 0x01, 0xf8, 0x26, 0xff, 0x07, 0x75, 0x0c, 0x95, 0x02, 0x81, 0x06,
                           0x09, 0x38, 0x15, 0x81, 0x25, 0x7f, 0x75, 0x08, 0x95, 0x01, 0x81, 0x06,
                           0x05, 0x0c, 0x0a, 0x38, 0x02, 0x95, 0x01, 0x81, 0x06, 0xc0, 0xc0};
static u8 iface[9] = {9, 4, 0, 0, 1, 3, 1, 2};
static Status descriptor(Usb *usb, u8 *out) {
    memcpy(out, device_desc, sizeof device_desc);
    return 0;
}
static Status usb_interface(Usb *usb, u8 *out) {
    memcpy(out, iface, sizeof iface);
    return 0;
}
static Status lookup(Handle handle, const Guid *guid, void **out) {
    static Usb mouse = {.descriptor = descriptor, .interface = usb_interface};
    assert(handle == path && (guid == &path_id || guid == &usb_id));
    *out = guid == &path_id ? (void *)path : (void *)&mouse;
    return 0;
}
static void check_path(void) {
    Boot services = {.protocol = lookup};
    bs = &services;
    memcpy(path, parent, 18);
    const u8 direct[] = {3, 5, 6, 0, 0, 0, 127, 255, 4, 0};
    memcpy(path + 18, direct, sizeof direct);
    assert(mouse_device(parent, path) && mouse_host.port == 1 && mouse_host.ep0 == 8 &&
           mouse_host.device == 0xc062046d);
    // Both paths include a hardware vendor node before the PCI function.
    // The USB suffix alone must not match an unrelated controller.
    const u8 vendor[20] = {1, 4, 20, 0, 0x72, 0x28};
    u8 extended[sizeof parent + sizeof vendor], child[sizeof extended - 4 + sizeof direct];
    memcpy(extended, parent, 12);
    memcpy(extended + 12, vendor, sizeof vendor);
    memcpy(extended + 12 + sizeof vendor, parent + 12, sizeof parent - 12);
    memcpy(child, extended, sizeof extended - 4);
    memcpy(child + sizeof extended - 4, direct, sizeof direct);
    assert(mouse_child_path(extended, child) == child + sizeof extended - 4);
    child[16] ^= 1;
    assert(!mouse_child_path(extended, child));
    u8 *invalid[] = {path + 16, path + 23, device_desc + 7, device_desc + 10, iface + 5, iface + 7};
    for (unsigned i = 0; i < COUNT(invalid); ++i) {
        ++*invalid[i];
        assert(!mouse_device(parent, path));
        --*invalid[i];
    }
    memcpy(path + 24, direct, sizeof direct); // Downstream of a hub.
    assert(!mouse_device(parent, path));
    bs = NULL;
}

static _Alignas(4096) u8 dmar[4096];
static void put_dword(u8 *p, u32 value) {
    memcpy(p, &value, sizeof value);
}
static void reserve(u32 first, u32 last) {
    put_dword(dmar + 96, first);
    put_dword(dmar + 104, last);
    u8 sum = 0;
    for (unsigned i = 0; i < 120; ++i)
        sum += dmar[i];
    dmar[9] -= sum;
}
static void prepare_tables(void) {
    static u8 xsdt[44];
    qual_xsdt = xsdt;
    put_dword(xsdt + 4, sizeof xsdt);
    u64 address = (u64)dmar;
    memcpy(xsdt + 36, &address, sizeof address);
    MemoryRange region = {.type = 9, .physical = address, .pages = 1};
    memcpy(qual_map.data, &region, sizeof region);
    qual_map.size = qual_map.stride = sizeof region;
    memcpy(dmar, "DMAR", 4);
    memcpy(dmar + 10, "ACRSYSACRPRDCT", 14);
    put_dword(dmar + 4, 120);
    dmar[8] = 1;
    dmar[36] = 38;
    // Graphics DRHD, include-all DRHD, then an RMRR for 00:14.0.
    put_dword(dmar + 48, 24 << 16);
    put_dword(dmar + 56, VTD_BASE - 4096);
    dmar[64] = 1;
    dmar[65] = 8;
    dmar[70] = 2;
    put_dword(dmar + 72, 16 << 16);
    dmar[76] = 1;
    put_dword(dmar + 80, VTD_BASE);
    put_dword(dmar + 88, (32 << 16) | 1);
    dmar[112] = 1;
    dmar[113] = 8;
    dmar[118] = 20;
    reserve(0x5000000, 0x500ffff);
}
static void check_memory(void) {
    prepare_tables();
    MemoryRange map[] = {{.type = 2, .physical = mouse_host.dma, .pages = MOUSE_PAGES, .attributes = 8},
                         {.type = 11, .physical = mouse_host.base + 0xf000, .pages = 1}};
    assert(mouse_map_ok(map, sizeof map, sizeof *map));
    const MemoryRange bad[] = {
        {.type = 2, .physical = mouse_host.dma, .pages = MOUSE_PAGES - 1, .attributes = 8},
        {.type = 7, .physical = mouse_host.dma, .pages = MOUSE_PAGES, .attributes = 8},
        {.type = 2, .physical = mouse_host.dma, .pages = MOUSE_PAGES, .attributes = 0x2008}};
    for (unsigned i = 0; i < COUNT(bad); ++i)
        assert(!mouse_map_ok(bad + i, sizeof *bad, sizeof *bad));
    map[1].type = 4;
    assert(!mouse_map_ok(map, sizeof map, sizeof *map)); // RAM in last BAR page.
    map[1] = map[0];
    assert(!mouse_map_ok(map, sizeof map, sizeof *map)); // Duplicate reservation.
    map[1].physical = 0x2000000;
    Hardware saved = hardware;
    hardware.bar = mouse_host.base + 0x8000;
    assert(!mouse_map_ok(map, sizeof map, sizeof *map));
    hardware = saved;
    u64 end = mouse_host.dma + MOUSE_PAGES * 4096;
    hardware.dma = end - 4096;
    assert(!mouse_map_ok(map, sizeof map, sizeof *map));
    hardware = saved;
    void *pixels = fb.base;
    fb.base = (void *)(end - 4096);
    assert(!mouse_map_ok(map, sizeof map, sizeof *map));
    fb.base = pixels;
    reserve(end - 4096, end - 1);
    assert(!mouse_map_ok(map, sizeof map, sizeof *map));
    reserve(mouse_host.base, mouse_host.base + 4095);
    assert(!mouse_map_ok(map, sizeof map, sizeof *map));
    reserve(end, end + 4095);
    assert(mouse_map_ok(map, sizeof map, sizeof *map)); // Neighbouring RMRR.
    dmar[9]++;
    assert(!mouse_map_ok(map, sizeof map, sizeof *map));
}
// Use ordinary RAM for both the doorbell/register window and the DMA pages.
// Replace the PCI writes in this translation unit only.
#include "uefi/session.h"
static u32 *controller_regs;
static int bus_master;
static int model_pci(int state) {
    assert(controller_regs && controller_regs[16] == 0 && controller_regs[17] == 1);
    assert((!state && !bus_master) || (state == 1 && bus_master == 1));
    ++bus_master;
    return 1;
}
#define mouse_pci model_pci
#include "../../drivers/iwm9560/acer/mouse-xhci.h"
#undef mouse_pci
Boot *boot;
int translation_idle(void) {
    assert(controller_regs && bus_master == 1);
    return 1;
}
static u32 elapsed_us;
static int controls_pending;
static void answer_control(void) {
    MouseTrb *requests = mouse_page(M_CONTROL), *events = mouse_page(M_EVENT);
    assert(mouse.control >= 2 && mouse.control < M_TRBS && mouse.event_cycle);
    MouseTrb *status = requests + mouse.control - 1;
    if (status->control & (1 << 16)) {
        assert(mouse_diag.stage == 29);
        assert(status[-1].address == 0x0b21 || status[-1].address == 0x10b21); // SET_PROTOCOL
    } else {
        assert(mouse.control >= 3);
        MouseTrb *setup = status - 2;
        static const struct {
            u32 stage, request, size;
            const u8 *bytes;
        } replies[] = {{25, 0x01000680, sizeof device_desc, device_desc},
                       {26, 0x02000680, sizeof config_desc, config_desc},
                       {29, 0x22000681, sizeof report_desc, report_desc}};
        unsigned i = 0;
        while (i < COUNT(replies) && mouse_diag.stage != replies[i].stage)
            ++i;
        assert(i < COUNT(replies));
        assert(setup->address == (replies[i].request | ((u64)replies[i].size << 48)));
        assert(setup[1].address == (u64)mouse_page(M_DATA) && setup[1].status == replies[i].size);
        memcpy(mouse_page(M_DATA), replies[i].bytes, replies[i].size);
    }
    events[mouse.event] = (MouseTrb){(u64)status, 1 << 24, (1 << 24) | (1 << 16) | (32 << 10) | 1};
}
ULONG dd_ms(void) {
    return elapsed_us / 1000;
}
void dd_iodelay(ULONG us) {
    assert(us && us <= 1000 && elapsed_us < 1100000);
    elapsed_us += us;
    if (controls_pending) answer_control();
    if (controller_regs) {
        if (controller_regs[16] == 2 && bus_master == 1)
            controller_regs[16] = 0; // reset completed
        else if (controller_regs[16] == 1 && bus_master == 2)
            controller_regs[17] = 0; // controller now running
    }
}
static void check_controller(void) {
    static u32 regs[MOUSE_BAR_SIZE / 4] = {
        [0] = 0x01000040,        [1] = 0x01000001,        [4] = 0x20 << 16,  [5] = 0x800, [6] = 0x1000,
        [0x80 / 4] = 0x201,      [0x84 / 4] = 0x2000, // USB Legacy Support, ownership notification only
        [0x88 / 4] = 0x02000002, [0x8c / 4] = 0x20425355, [0x90 / 4] = 0x101 // USB 2, port 1
    };
    mouse_host.base = (u64)regs;
    mouse_host.port = 0; // No firmware mouse.
    assert(mouse_caps() && mouse_diag.legacy == 0x2000 && mouse_diag.usb2 == 1);
    assert(regs[0x80 / 4] == 0x01000201 && regs[0x84 / 4] == 0x2000);
    regs[0x84 / 4] = 0x4010; // Operational SMIs remain enabled.
    assert(!mouse_caps() && mouse_diag.stage == 15 && regs[0x84 / 4] == 0x4010);
    regs[0x84 / 4] = 0;
    regs[0x80 / 4] = 0x10201; // BIOS never releases ownership.
    assert(!mouse_caps() && mouse_diag.stage == 14 && dd_ms() == 1000);
    assert(regs[0x80 / 4] == 0x01010201);

    // Two USB 2 ranges with different Slot Types and a SuperSpeed range.
    regs[1] = 0x18000001;
    regs[0x80 / 4] = 0x201;
    regs[0x84 / 4] = 0x40002000; // PH317-52 after transfer
    regs[0x88 / 4] = 0x02000402;
    regs[0x90 / 4] = 0x801;
    regs[0x94 / 4] = 1;
    regs[0x98 / 4] = 0x02000402;
    regs[0x9c / 4] = 0x20425355;
    regs[0xa0 / 4] = 0x809;
    regs[0xa4 / 4] = 2;
    regs[0xa8 / 4] = 0x03000002;
    regs[0xac / 4] = 0x20425355;
    regs[0xb0 / 4] = 0x811;
    assert(mouse_caps() && mouse_diag.usb2 == 0xffff && mouse.slot_type[0] == 1 && mouse.slot_type[15] == 2);
    regs[mouse_port_reg(16) / 4] = 0x20201; // Never acknowledge a SuperSpeed change.
    u32 *port = &regs[mouse_port_reg(0) / 4];
    *port = 0x201;
    assert(!mouse_candidate(0) && !mouse_candidate(39));
    *port = 0x200;
    assert(!mouse_candidate(40));
    *port = 0x201;
    assert(!mouse_candidate(60) && !mouse_candidate(160) && mouse_candidate(161) == 1);
    mouse.checked = 1;
    assert(!mouse_candidate(170));
    *port = 0x20201; // Disconnect and reconnect between frames.
    assert(!mouse_candidate(180) && *port == 0x20200);
    *port = 0x201;
    assert(!mouse_candidate(280) && mouse_candidate(281) == 1);
    mouse_host.port = 4;
    regs[mouse_port_reg(3) / 4] = 0x201;
    assert(mouse_candidate(290) == 1 && mouse_candidate(391) == 4);
    mouse.checked = 9;
    assert(!mouse_candidate(400));
    for (unsigned i = 0; i < 16; ++i) {
        *port = regs[mouse_port_reg(3) / 4] = 0x200;
        assert(!mouse_candidate(0xffffff00u));
        u32 *r = regs + mouse_port_reg(i) / 4;
        *r = 0x201;
        assert(!mouse_candidate(0xfffffffeu) && mouse_candidate(99) == i + 1);
        *r = 0x209; // overcurrent
        assert(!mouse_candidate(220));
        *r = 0x200;
    }
    assert(regs[mouse_port_reg(16) / 4] == 0x20201);
    regs[0xa0 / 4] = 0x808; // overlapping protocol ranges
    assert(!mouse_caps());
    regs[0xa0 / 4] = 0x819; // beyond MaxPorts
    assert(!mouse_caps());
    elapsed_us = 0;
    mouse = (typeof(mouse)){0};
}
static _Alignas(4096) u8 pages[MOUSE_PAGES * 4096];
static void check_scratchpads(void) {
    mouse_host.dma = (u64)pages;
    const struct {
        u32 params, count;
    } cases[] = {{0, 0},           {0x08000000, 1},  {0xf8000000, 31},
                 {0x00200000, 32}, {0x14200054, 34}, // PH317-52 stage 16: Hi = 1, Lo = 2, SPR = 1.
                 {0x00400000, 64}, {0x08400000, 65}, {0xfbe00000, 1023}};
    for (unsigned n = 0; n < COUNT(cases); ++n) {
        unsigned count = mouse_scratch_count(cases[n].params);
        assert(count == cases[n].count);
        memset(pages, 0xa5, sizeof pages);
        MouseTables *t = mouse_dma_tables(count);
        if (count > 64) {
            assert(!t && pages[0] == 0xa5 && pages[sizeof pages - 1] == 0xa5);
            continue;
        }
        assert(t && (u64)t->dcbaa == (u64)pages && !((u64)t->buffers & 63) && !((u64)t->erst & 63));
        assert(t->dcbaa[0] == (count ? (u64)t->buffers : 0));
        assert(t->dcbaa[1] == (u64)mouse_page(M_OUTPUT));
        for (unsigned i = 2; i < COUNT(t->dcbaa); ++i)
            assert(!t->dcbaa[i]);
        assert(t->erst[0] == (u64)mouse_page(M_EVENT) && t->erst[1] == M_TRBS);
        for (unsigned i = 0; i < COUNT(t->buffers); ++i)
            assert(t->buffers[i] == (i < count ? (u64)(pages + 4096 * (M_SCRATCH + i)) : 0));
        for (unsigned i = M_SCRATCH * 4096; i < sizeof pages; ++i)
            assert(!pages[i]);
    }
    // Overflow must be diagnosed before writing USBCMD or touching PCI.
    u32 regs[32] = {[2] = 0x08400000, [16] = 1};
    mouse_host.base = (u64)regs;
    mouse.op = 64;
    mouse_stage(16, L"");
    assert(!mouse_controller() && !mouse.owned && regs[16] == 1);
    assert(mouse_diag.stage == 16 && mouse_diag.detail == regs[2] && mouse_diag.scratch == 65);
    // Replay the reported stage 16 register through the entire host
    // startup, including the actual addresses published to the model.
    u32 acer[128] = {[2] = 0x14200054, [17] = 1, [18] = 1};
    controller_regs = acer;
    mouse_host.base = (u64)acer;
    mouse.intr = 256;
    mouse_diag.usb2 = 0xffff;
    assert(mouse_controller() && mouse.owned && bus_master == 2);
    assert(mouse_diag.stage == 20 && mouse_diag.scratch == 34 && acer[16] == 1);
    MouseTables *tables = (MouseTables *)pages;
    u64 dcbaa, erst;
    memcpy(&dcbaa, &acer[(mouse.op + 48) / 4], sizeof dcbaa);
    memcpy(&erst, &acer[(mouse.intr + 16) / 4], sizeof erst);
    assert(dcbaa == (u64)tables->dcbaa && erst == (u64)tables->erst);
    assert(tables->buffers[33] == (u64)mouse_page(M_SCRATCH + 33) && !tables->buffers[34]);
    controller_regs = NULL;
    mouse = (typeof(mouse)){0};
    memset(pages, 0, sizeof pages);
}
static void check_commands(void) {
    mouse_host.dma = (u64)pages;
    MouseTrb *ring = mouse_page(M_COMMAND);
    mouse.command_cycle = 1;
    mouse.selected = 4;
    mouse.slot_type[3] = 2;
    const unsigned commands[] = {9, 11, 12, 15, 10};
    for (unsigned i = 0; i < 4 * M_TRBS; ++i) {
        u32 type = commands[i % COUNT(commands)], index = i % (M_TRBS - 1);
        MouseTrb *cmd = mouse_post_command(type);
        u32 cycle = 1 ^ ((i / (M_TRBS - 1)) & 1);
        u32 bits = type == 9 ? 2 << 16 : M_SLOT | (type == 15 ? (M_DCI << 16) : 0);
        assert(cmd == ring + index && cmd->control == (bits | (type << M_TYPE) | cycle));
        assert(cmd->address == ((type == 11 || type == 12) ? (u64)mouse_page(M_INPUT) : 0));
        if (index == M_TRBS - 2)
            assert(ring[index + 1].address == (u64)ring &&
                   ring[index + 1].control == ((6 << 10) | 2 | cycle));
    }
    mouse = (typeof(mouse)){0};
    memset(pages, 0, sizeof pages);
}
static void check_release(void) {
    // The device vanished with one report pending. Stop Endpoint can
    // complete after the port change and a final Transfer Event. Neither
    // event belongs to the device that will reuse this slot.
    static u32 registers[128];
    mouse_host.dma = (u64)pages;
    mouse_host.base = (u64)registers;
    mouse.intr = 64;
    mouse.bell = 128;
    mouse.slot = mouse.reporting = mouse.command_cycle = mouse.event_cycle = 1;
    MouseTables *tables = mouse_dma_tables(34);
    MouseTrb *events = mouse_page(M_EVENT), *cmd = mouse_page(M_COMMAND);
    u8 *scratch = mouse_page(M_SCRATCH + 33);
    *scratch = 0x72;
    events[0] = (MouseTrb){4ull << 24, 1 << 24, (34 << 10) | 1};
    events[1] = (MouseTrb){(u64)mouse_page(M_REPORT), 26 << 24, M_SLOT | (M_DCI << 16) | (32 << 10) | 1};
    events[2] = (MouseTrb){(u64)cmd, 1 << 24, M_SLOT | (33 << 10) | 1};
    events[3] = (MouseTrb){(u64)(cmd + 1), 1 << 24, M_SLOT | (33 << 10) | 1};
    assert(mouse_release() && !mouse.slot && !mouse.reporting && !mouse.stopping && !tables->dcbaa[1]);
    assert(mouse.event == 4 && mouse.command == 2 && !mouse.sample.connected);
    assert(*scratch == 0x72 && tables->buffers[33] == (u64)scratch);
    // An unconfirmed Stop Endpoint must not recycle a DMA context.
    mouse.slot = mouse.reporting = 1;
    tables->dcbaa[1] = (u64)mouse_page(M_OUTPUT);
    assert(!mouse_release() && mouse.timed_out && mouse.slot && tables->dcbaa[1]);
    mouse = (typeof(mouse)){0};
    memset(pages, 0, sizeof pages);
}
static void check_protocol(int report) {
    assert(mouse_descriptors() && mouse.packet == 6);
    MouseTrb *requests = mouse_page(M_CONTROL);
    unsigned first = mouse.control;
    assert(mouse_protocol() && mouse.control == first + 5);
    assert(requests[first].address == (0x22000681 | ((u64)sizeof report_desc << 48)));
    assert(requests[first + 3].address == (report ? 0x10b21 : 0x0b21));
    assert(mouse.layout.bytes == (report ? 6 : 3));
}
static SessionMouse send_report(const u8 *bytes, unsigned size) {
    MouseTrb *transfers = mouse_page(M_REPORT), *events = mouse_page(M_EVENT);
    assert(size <= mouse.packet && transfers[mouse.report].address == (u64)mouse_page(M_DATA));
    memcpy(mouse_page(M_DATA), bytes, size);
    u32 status = size == mouse.packet ? 1 << 24 : (13 << 24) | (mouse.packet - size);
    events[mouse.event] = (MouseTrb){(u64)(transfers + mouse.report), status,
                                     M_SLOT | (M_DCI << 16) | (32 << 10) | mouse.event_cycle};
    return mouse_poll();
}
static void check_wheel(void) {
    mouse.report_cycle = 1;
    mouse.sample.connected = 1;
    mouse_queue();
    const u8 motion[] = {3, 0xff, 0x3e, 0x12, 0xfd, 0x40};
    SessionMouse s = send_report(motion, sizeof motion);
    assert(s.connected && s.left && s.right && s.dx == -257 && s.dy == 291 && s.wheel == -3);
    assert(mouse_diag.last == 0xfd3eff03);
    s = mouse_poll();
    assert(s.connected && s.left && s.right && !s.dx && !s.dy && !s.wheel);

    // Keep the old wheel byte in DMA. A partial report cannot replay that
    // wheel, move the cursor or release buttons. The next report still works.
    const u8 partial[] = {0, 1, 0, 0};
    s = send_report(partial, sizeof partial);
    assert(s.connected && s.left && s.right && !s.dx && !s.dy && !s.wheel);
    assert(mouse_diag.last == 0xfd3eff03);
    const u8 wheel[] = {3, 0, 0, 0, 2, 0xfe};
    s = send_report(wheel, sizeof wheel);
    assert(s.connected && s.left && s.right && !s.dx && !s.dy && s.wheel == 2);
    assert(mouse_diag.last == 0x02000003);
    const u8 pan[] = {0, 0, 0, 0, 0, 1};
    s = send_report(pan, sizeof pan);
    assert(s.connected && !s.left && !s.right && !s.dx && !s.dy && !s.wheel);
    const u8 back[] = {8, 0, 0, 0, 0, 0}, forward[] = {16, 0, 0, 0, 0, 0};
    assert(send_report(back, sizeof back).side == 1);
    assert(mouse_poll().side == 1);
    assert(send_report(forward, sizeof forward).side == 2);
    assert(!send_report(pan, sizeof pan).side);
}
static void check_reports(void) {
    static u32 registers[128];
    mouse_host.dma = (u64)pages;
    mouse_host.base = (u64)registers;
    mouse.port = 32;
    mouse.intr = 64;
    mouse.bell = 128;
    // Both paths must verify the attached device again after the reset.
    // A different product or endpoint must fail before SET_CONFIGURATION.
    mouse.event_cycle = 1;
    controls_pending = 1;
    assert(mouse_descriptors() && mouse.packet == 6);
    device_desc[10]++;
    assert(!mouse_descriptors() && mouse_diag.stage == 25);
    device_desc[10]--;
    config_desc[29] = 0x01;
    assert(!mouse_descriptors() && mouse_diag.stage == 26);
    config_desc[29] = 0x81;
    // An oversized report descriptor must never lead to a DMA read.
    config_desc[26] = 3;
    assert(mouse_descriptors());
    unsigned first = mouse.control;
    assert(mouse_protocol() && mouse.control == first + 2 && mouse.layout.bytes == 3);
    config_desc[26] = 0;
    registers[mouse.port / 4] = 0x203 | (2 << 10); // low-speed
    check_protocol(1);
    controls_pending = 0;
    check_wheel();

    // A broken collection on a subsequent attachment selects Boot and
    // discards the old report layout, even on the same six-byte endpoint.
    report_desc[sizeof report_desc - 1] = 0xfe;
    controls_pending = 1;
    check_protocol(0);
    controls_pending = 0;
    report_desc[sizeof report_desc - 1] = 0xc0;
    mouse.report = mouse.event = mouse_diag.reports = 0;
    memset(pages, 0, sizeof pages);
    mouse.event_cycle = mouse.report_cycle = 1;
    mouse.sample.connected = 1;
    MouseTrb *transfers = mouse_page(M_REPORT), *events = mouse_page(M_EVENT);
    u8 *data = mouse_page(M_DATA);
    data[4] = 0xfe; // stale DMA data outside a Boot packet
    mouse_queue();
    // Event and transfer rings wrap at different times due to the Link TRB.
    for (unsigned i = 0; i < 3 * M_TRBS; ++i) {
        unsigned t = i % (M_TRBS - 1), e = i % M_TRBS;
        unsigned cycle = 1 ^ ((i / (M_TRBS - 1)) & 1);
        assert(transfers[t].address == (u64)data && transfers[t].status == 6 &&
               (transfers[t].control & 1) == cycle);
        if (t == M_TRBS - 2)
            assert(transfers[t + 1].address == (u64)transfers &&
                   transfers[t + 1].control == ((6 << 10) | 2 | cycle));
        data[0] = i & 3;
        data[1] = 0xf9;
        data[2] = 8;
        events[e] = (MouseTrb){(u64)(transfers + t), (13 << 24) | 3, // short packet, 3 of 6
                               (1 << 24) | (3 << 16) | (32 << 10) | (1 ^ ((i / M_TRBS) & 1))};
        SessionMouse sample = mouse_poll();
        assert(sample.connected && sample.dx == -7 && sample.dy == 8 && !sample.wheel &&
               sample.left == (int)(i & 1) && sample.right == (int)((i >> 1) & 1));
        assert(registers[(mouse.bell + 4) / 4] == 3);
        sample = mouse_poll();
        assert(sample.connected && !sample.dx && !sample.dy && !sample.wheel && sample.left == (int)(i & 1));
    }
    assert(mouse_diag.reports == 768 && mouse_diag.last == 0x08f903);
    events[mouse.event] = (MouseTrb){(u64)(transfers + mouse.report), (13 << 24) | 4,
                                     (1 << 24) | (3 << 16) | (32 << 10) | mouse.event_cycle};
    SessionMouse invalid = mouse_poll();
    assert(!invalid.connected && !invalid.left && !invalid.right && !invalid.wheel);
    assert(mouse_diag.stage == 41 && mouse_diag.reports == 768 && mouse_diag.last == 0x08f903);
}
int main(void) {
    mouse_host = (MouseHost){.base = 0xa0000000, .dma = 0x1000000, .bytes = 65536};
    check_identity();
    check_path();
    check_memory();
    check_controller();
    check_scratchpads();
    check_commands();
    check_release();
    check_reports();
    puts("Acer xHCI PCI, wheel, boot mouse, memory and DMAR checks passed");
    return 0;
}
