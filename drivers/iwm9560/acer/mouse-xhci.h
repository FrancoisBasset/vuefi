/* SPDX-License-Identifier: GPL-2.0-only */
// One hot-pluggable HID mouse on any USB 2 root port of this controller.
// xHCI 1.2 §§4–7. Poll interrupter 0 with CPU interrupts masked. No hubs,
// disks or other peripherals. Only one TD in flight.
#pragma once
#include "hid.h"

typedef struct {
    u64 address;
    u32 status, control;
} MouseTrb;
_Static_assert(sizeof(MouseTrb) == 16, "xHCI TRB");
enum {
    M_INPUT = 1,
    M_OUTPUT,
    M_COMMAND,
    M_CONTROL,
    M_REPORT,
    M_EVENT,
    M_DATA,
    M_SCRATCH,
    M_PORTS = 32, // PH317-52 has 16 USB 2 ports, including internal ones.
    M_TRBS = 4096 / sizeof(MouseTrb),
    M_TYPE = 10,
    M_IOC = 1 << 5,
    M_SLOT = 1 << 24,
    M_DCI = 3 // EP 1 IN
};
static struct {
    u32 op, intr, bell, port, context, speed;
    u32 scan_time, checked, present, since[M_PORTS];
    u8 slot_type[M_PORTS], selected;
    int slot, stopping, reporting, timed_out;
    unsigned command, control, report, event;
    u32 report_cycle, event_cycle, command_cycle;
    u8 packet;
    int owned;
    HidReport layout;
    SessionMouse sample;
} mouse;

static u32 mouse_read(u32 offset) {
    return *(volatile u32 *)(mouse_host.base + offset);
}
static void mouse_write(u32 offset, u32 value) {
    __asm__ volatile("sfence" ::: "memory");
    *(volatile u32 *)(mouse_host.base + offset) = value;
}
static void mouse_address(u32 offset, u64 address) {
    mouse_write(offset, (u32)address);
    mouse_write(offset + 4, (u32)(address >> 32));
}
static int mouse_wait(u32 offset, u32 mask, u32 value, u32 ms) {
    u32 start = dd_ms();
    do {
        u32 reg = mouse_read(offset);
        if (reg == 0xffffffffu) return 0;
        if ((reg & mask) == value) return 1;
        dd_iodelay(50);
    } while ((u32)(dd_ms() - start) < ms);
#if !IWM_HEADLESS
    if (mouse_diag.stage < 40) mouse_diag.detail = mouse_read(offset);
#endif
    return 0;
}
static void *mouse_page(unsigned page) {
    return (void *)(mouse_host.dma + 4096u * page);
}
static void mouse_stop(void) {
    if (mouse.owned) {
        mouse_write(mouse.op, 0);
        mouse_wait(mouse.op + 4, 1, 1, 50);
        mouse_pci(-1);
    }
    mouse = (typeof(mouse)){0};
}

// Require a USB 2 root port and a cooperative ownership transfer. Never
// force-clear BIOS Owned, change SMI configuration or touch a live USB debugger.
static int mouse_caps(void) {
    u32 header = mouse_read(0), cap = mouse_read(16);
    mouse_diag.detail = header;
    mouse.op = header & 255;
    mouse.context = cap & 4 ? 16 : 8; // dwords
    mouse.bell = mouse_read(20) & ~3u;
    mouse.intr = mouse_read(24) & ~31u;
    mouse_diag.usb2 = 0;
    u32 params = mouse_read(4);
    if ((header >> 16) < 0x100 || (header >> 16) > 0x120 || mouse.op < 32 || (mouse.op & 3) ||
        !(params & 255) || mouse.op + 0x400 + 16 * (params >> 24) > mouse_host.bytes ||
        mouse.bell < mouse.op + 0x400 || mouse.bell > mouse_host.bytes - 8 || mouse.intr < mouse.op + 0x400 ||
        mouse.intr > mouse_host.bytes - 64)
        return 0;
    mouse.intr += 32;
    mouse_stage(12, L"Souris USB / capacités xHCI incompatibles");
    u32 legacy = 0, pos = (cap >> 16) * 4;
    u32 assigned = 0;
    for (unsigned n = 0; pos; n++) {
        if (n >= 64 || pos < 32 || pos > mouse_host.bytes - 16) return 0;
        u32 h = mouse_read(pos);
        mouse_diag.detail = h;
        if ((u8)h == 1) legacy = pos;
        if ((u8)h == 10 && (pos > mouse_host.bytes - 36 || (mouse_read(pos + 32) & 0x80000000u))) return 0;
        if ((u8)h == 2 && mouse_read(pos + 4) == 0x20425355u) {
            u32 ports = mouse_read(pos + 8);
            unsigned first = ports & 255, count = (ports >> 8) & 255;
            if (!first || !count || first + count - 1 > (params >> 24) || first + count - 1 > M_PORTS)
                return 0;
            // Keep each protocol range separate. This includes the USB 2
            // companion of a USB 3 socket, never its SuperSpeed register.
            for (unsigned i = first - 1; i < first - 1 + count; ++i) {
                u32 bit = 1u << i;
                if (assigned & bit) return 0;
                assigned |= bit;
                if ((h >> 24) != 2) continue;
                mouse_diag.usb2 |= bit;
                mouse.slot_type[i] = mouse_read(pos + 12) & 31;
            }
        }
        unsigned next = (h >> 8) & 255;
        pos = next ? pos + 4 * next : 0;
    }
    if (!mouse_diag.usb2) {
        mouse_stage(13, L"Souris USB / aucun port USB 2");
        return 0;
    }
    if (legacy) {
        mouse_stage(14, L"Souris USB / le firmware garde le contrôleur");
        *(volatile u8 *)(mouse_host.base + legacy + 3) = 1;
        int granted = mouse_wait(legacy, 0x01010000, 0x01000000, 1000);
        mouse_diag.legacy = mouse_read(legacy + 4);
        if (!granted) return 0;
        // USBLEGCTLSTS bit 13 only requests notification of ownership
        // changes. The BIOS can retain that notification after handoff.
        // Leave all SMI settings intact and reject operational SMI traps.
        if (mouse_diag.legacy & 0xc011) {
            mouse_stage(15, L"Souris USB / gestion USB du firmware encore active");
            return 0;
        }
    }
    return 1;
}
static u32 mouse_port_reg(unsigned i) {
    return mouse.op + 0x400 + 16 * i;
}

// USB 2.0 §7.1.7.3. Debounce in parallel across UI frames. CSC catches
// a quick remove/reinsert even when both samples have CCS set.
static unsigned mouse_candidate(u32 now) {
    u32 ready = 0, present = 0;
    for (unsigned i = 0; i < M_PORTS; ++i) {
        u32 bit = 1u << i;
        if (!(mouse_diag.usb2 & bit)) continue;
        u32 reg = mouse_port_reg(i), value = mouse_read(reg);
        if (value == 0xffffffffu || (value & 0x208) != 0x200) continue;
        if (value & 0x20000) mouse_write(reg, 0x20200); // acknowledge CSC only
        if (!(value & 1)) continue;
        present |= bit;
        if (!(mouse.present & bit) || (value & 0x20000)) {
            mouse.since[i] = now;
            mouse.checked &= ~bit;
        } else if (!(mouse.checked & bit) && now - mouse.since[i] >= 101)
            ready |= bit;
    }
    mouse.present = mouse_diag.ports = present;
    mouse.checked &= present;
    if (!ready) return 0;
    if (mouse_host.port && mouse_host.port <= M_PORTS && (ready & (1u << (mouse_host.port - 1))))
        return mouse_host.port;
    return 1 + __builtin_ctz(ready);
}

// xHCI 1.2b §§4.20, 5.3.4. The high field is below the low field.
// Bit 26 (restore across power events) is not part of the count.
static unsigned mouse_scratch_count(u32 params) {
    return (((params >> 21) & 31) << 5) | (params >> 27);
}

// Keep these three controller-readable tables in independent cache lines
// in page 0. Each scratchpad itself occupies a separate, zeroed 4 KiB page.
typedef struct {
    _Alignas(64) u64 dcbaa[256];
    _Alignas(64) u64 erst[2];
    _Alignas(64) u64 buffers[MOUSE_SCRATCH_PAGES];
} MouseTables;
_Static_assert(sizeof(MouseTables) <= 4096 && offsetof(MouseTables, dcbaa) == 0 &&
                   !(offsetof(MouseTables, erst) & 63) && !(offsetof(MouseTables, buffers) & 63),
               "xHCI table alignment and size");
_Static_assert(M_SCRATCH + MOUSE_SCRATCH_PAGES == MOUSE_PAGES, "xHCI DMA layout");
static MouseTables *mouse_dma_tables(unsigned scratch) {
    if (scratch > MOUSE_SCRATCH_PAGES) return NULL;
    MouseTables *tables = mouse_page(0);
    memset(tables, 0, MOUSE_PAGES * 4096);
    if (scratch) tables->dcbaa[0] = (u64)tables->buffers;
    for (unsigned i = 0; i < scratch; ++i)
        tables->buffers[i] = (u64)mouse_page(M_SCRATCH + i);
    tables->dcbaa[1] = (u64)mouse_page(M_OUTPUT);
    tables->erst[0] = (u64)mouse_page(M_EVENT);
    tables->erst[1] = M_TRBS;
    return tables;
}

static int mouse_controller(void) {
    u32 op = mouse.op, intr = mouse.intr;
    u32 params = mouse_read(8);
    mouse_diag.detail = params;
    if (params == 0xffffffffu) return 0;
    unsigned scratch = mouse_scratch_count(params);
    mouse_diag.scratch = scratch;
    if (scratch > MOUSE_SCRATCH_PAGES) {
#if !IWM_HEADLESS
        mouse_status = L"Souris USB / plus de 64 pages demandées par le contrôleur";
#endif
        return 0;
    }
    if (!mouse_wait(op + 4, 1 << 11, 0, 100)) return 0;
    mouse_stage(17, L"Souris USB / arrêt du contrôleur impossible");
    mouse.owned = 1;
    mouse_write(op, 0);
    // Change PCI_COMMAND only after the BIOS has yielded ownership and
    // all previous transfers have stopped.
    if (!mouse_wait(op + 4, 1, 1, 50) || !mouse_pci(0)) return 0;
    mouse_stage(18, L"Souris USB / réinitialisation xHCI inachevée");
    mouse_write(op, 2); // HCRST
    dd_iodelay(1000);
    if (!mouse_wait(op, 2, 0, 500) || !mouse_wait(op + 4, 1 << 11, 0, 500) || !(mouse_read(op + 8) & 1) ||
        !translation_idle())
        return 0;
    MouseTables *tables = mouse_dma_tables(scratch);
    if (!tables) return 0;
    mouse.command_cycle = mouse.event_cycle = mouse.report_cycle = 1;
    mouse_stage(19, L"Souris USB / démarrage du contrôleur refusé");
    if (!mouse_pci(1)) return 0;
    mouse_write(op + 56, 1); // enable one slot
    mouse_address(op + 48, (u64)tables->dcbaa);
    mouse_address(op + 24, (u64)mouse_page(M_COMMAND) | 1);
    mouse_write(intr + 8, 1);
    mouse_address(intr + 24, tables->erst[0]);
    mouse_address(intr + 16, (u64)tables->erst);
    mouse_write(op, 1);
    if (!mouse_wait(op + 4, 1, 0, 50)) return 0;

    if (mouse_read(16) & 8) {
        for (unsigned i = 0; i < M_PORTS; ++i) {
            if (!(mouse_diag.usb2 & (1u << i))) continue;
            u32 reg = mouse_port_reg(i), value = mouse_read(reg);
            if (!(value & 0x208)) mouse_write(reg, 0x200); // PP, never power an overcurrent port
        }
    }
    mouse_diag.port = 0;
    mouse_stage(20, L"Souris USB / en attente de la Logitech");
    return 1;
}

// PORTSC speed is valid only after USB 2 reset. Never echo PED or
// unrelated W1C bits. Refuse an attachment that changed during reset.
static int mouse_reset_port(void) {
    u32 port = mouse.port;
    if ((mouse_read(port) & 0x20219) != 0x201) return 0;
    mouse_stage(21, L"Souris USB / réinitialisation du port inachevée");
    mouse_write(port, 0x200200); // clear stale PRC first
    if (!mouse_wait(port, 0x200210, 0x200, 30)) return 0;
    mouse_write(port, 0x210); // PR | PP
    if (!mouse_wait(port, 0x22021b, 0x200203, 250)) return 0;
    dd_iodelay(10000);
    u32 status = mouse_read(port);
    mouse_stage(22, L"Souris USB / vitesse ou état de port incompatible");
    mouse_diag.detail = status;
    mouse.speed = (status >> 10) & 15;
    mouse_write(port, 0x200 | (status & 0xfc0000)); // preserve any new CSC
    return (status & 0x203fb) == 0x203 && mouse.speed == MOUSE_USB_SPEED;
}

// Advance the consumer after observing the device's cycle bit. Return 0
// while pending, 1 for the requested completion, -1 on unexpected events.
static int mouse_event(u64 expected, u32 dci, u32 *residue) {
    volatile MouseTrb *ring = mouse_page(M_EVENT);
    for (unsigned n = 0; n < M_TRBS; ++n) {
        volatile MouseTrb *event = ring + mouse.event;
        u32 flags = event->control;
        if ((flags & 1) != mouse.event_cycle) return 0;
        __asm__ volatile("lfence" ::: "memory");
        u32 type = (flags >> M_TYPE) & 63, code = event->status >> 24;
        u32 left = event->status & 0xffffff;
        u64 address = event->address;
        if (++mouse.event == M_TRBS) {
            mouse.event = 0;
            mouse.event_cycle ^= 1;
        }
        mouse_address(mouse.intr + 24, (u64)(ring + mouse.event) | 8);
        if (type == 34 && code == 1) continue; // port status change
        // A final report (including a Stopped completion) may precede
        // Stop Endpoint. Consume it before recycling the ring, without
        // dispatching an input to the component that just lost its mouse.
        if (mouse.stopping && type == 32 && (flags >> 24) == 1 && ((flags >> 16) & 31) == M_DCI &&
            !(flags & 4) && address >= (u64)mouse_page(M_REPORT) && address < (u64)mouse_page(M_REPORT + 1))
            continue;
        mouse_diag.event = (code << 24) | left;
        mouse_diag.detail = flags;
        if (address != expected || (flags >> 24) != 1) return -1;
        if (!dci) {
            if (type != 33) return -1;
            // A transfer error can halt the endpoint before Stop Endpoint.
            if (mouse.stopping && code == 19) {
                volatile u32 *output = mouse_page(M_OUTPUT);
                u32 state = output[M_DCI * mouse.context] & 7;
                if (state == 2 || state == 3) return 1;
            }
            return code == 1 ? 1 : -1;
        }
        if (type != 32 || ((flags >> 16) & 31) != dci || (flags & 4)) return -1;
        if (code != 1 && !(residue && code == 13)) return -1;
        if (residue) *residue = left;
        return 1;
    }
    return -1;
}
static int mouse_complete(MouseTrb *trb, u32 dci) {
    u32 start = dd_ms();
    mouse_write(mouse.bell + (dci ? 4 : 0), dci);
    do {
        int result = mouse_event((u64)trb, dci, NULL);
        if (result) return result == 1;
        dd_iodelay(50);
    } while ((u32)(dd_ms() - start) < 150);
    // A timed-out command or control transfer may still own its buffers.
    // Do not disable the slot or reuse its pages on another port.
    mouse.timed_out = 1;
    return 0;
}
// The command ring outlives every device. Publish cycle last and reserve
// the last TRB for a Link with TC, including across repeated replug cycles.
static MouseTrb *mouse_post_command(u32 type) {
    MouseTrb *ring = mouse_page(M_COMMAND);
    u32 cycle = mouse.command_cycle;
    MouseTrb *cmd = ring + mouse.command++;
    if (mouse.command == M_TRBS - 1) {
        ring[M_TRBS - 1] = (MouseTrb){(u64)ring, 0, (6 << M_TYPE) | 2 | cycle};
        mouse.command = 0;
        mouse.command_cycle ^= 1;
    }
    u32 target = type == 9 ? (u32)mouse.slot_type[mouse.selected - 1] << 16 : M_SLOT;
    if (type == 15) target |= M_DCI << 16; // Stop Endpoint
    cmd->address = type == 11 || type == 12 ? (u64)mouse_page(M_INPUT) : 0;
    cmd->status = 0;
    __asm__ volatile("sfence" ::: "memory");
    cmd->control = (type << M_TYPE) | target | cycle;
    return cmd;
}
static int mouse_command(u32 type) {
    return mouse_complete(mouse_post_command(type), 0);
}
static int mouse_control(u16 request, u16 value, u16 bytes) {
    if (mouse.control > M_TRBS - 3) return 0;
    MouseTrb *ring = mouse_page(M_CONTROL);
    u64 setup = request | (u64)value << 16 | (u64)bytes << 48;
    ring[mouse.control++] = (MouseTrb){setup, 8, (2 << M_TYPE) | (1 << 6) | 1 | (bytes ? 3 << 16 : 0)};
    if (bytes)
        ring[mouse.control++] = (MouseTrb){(u64)mouse_page(M_DATA), bytes, (3 << M_TYPE) | (1 << 16) | 1};
    MouseTrb *status = ring + mouse.control++;
    *status = (MouseTrb){0, 0, (4 << M_TYPE) | M_IOC | 1 | (bytes ? 0 : 1 << 16)};
    return mouse_complete(status, 1);
}

static int mouse_descriptors(void) {
    u8 *d = mouse_page(M_DATA);
    mouse_stage(25, L"Souris USB / identité Logitech non confirmée");
    if (!mouse_control(0x0680, 0x100, 18) || d[0] != 18 || d[1] != 1 || d[7] != mouse_host.ep0 ||
        qual32(d + 8) != mouse_host.device || d[17] != 1)
        return 0;
    // Both supported devices have one configuration, interface 0, one HID
    // descriptor and one interrupt IN endpoint. Reject swaps and composites.
    mouse_stage(26, L"Souris USB / interface HID incompatible");
    memset(d, 0, 34);
    if (!mouse_control(0x0680, 0x200, 34) || d[0] != 9 || d[1] != 2 || d[2] != 34 || d[3] || d[4] != 1 ||
        d[5] != 1 || d[9] != 9 || d[10] != 4 || d[11] || d[12] || d[13] != 1 || d[14] != 3 || d[15] != 1 ||
        d[16] != 2 || d[18] != 9 || d[19] != 0x21 || d[27] != 7 || d[28] != 5 || d[29] != 0x81 ||
        d[30] != 3 || d[31] < 3 || d[31] > 8 || d[32] || !d[33])
        return 0;
    mouse.packet = d[31];
    return 1;
}
// Interface 0 is a boot mouse. Use its report protocol for the wheel:
// the 046d:c062 packs two 12-bit axes before it, unlike QEMU's 8-bit axes.
static int mouse_protocol(void) {
    mouse_stage(29, L"Souris USB / protocole HID refusé");
    u8 *d = mouse_page(M_DATA);
    u16 bytes = d[25] | (d[26] << 8);
    mouse.layout = hid_boot_mouse;
    if (d[23] == 1 && d[24] == 0x22 && bytes && bytes <= 512) {
        memset(d, 0, bytes);
        if (!mouse_control(0x0681, 0x2200, bytes)) return 0;
        HidReport r;
        if (hid_layout(d, bytes, &r) && r.bytes >= 3 && r.bytes <= mouse.packet && r.right.size &&
            r.x.relative && r.x.low < 0 && r.y.low < 0 && r.wheel.size && r.wheel.low < 0 && r.wheel.high > 0)
            mouse.layout = r;
    }
    return mouse_control(0x0b21, !!mouse.layout.wheel.size, 0);
}
static void mouse_queue(void) {
    MouseTrb *ring = mouse_page(M_REPORT);
    if (mouse.report == M_TRBS - 2)
        ring[M_TRBS - 1] = (MouseTrb){(u64)ring, 0, (6 << M_TYPE) | 2 | mouse.report_cycle};
    MouseTrb *trb = ring + mouse.report;
    trb->address = (u64)mouse_page(M_DATA);
    trb->status = mouse.packet;
    __asm__ volatile("sfence" ::: "memory");
    trb->control = (1 << M_TYPE) | M_IOC | 4 | mouse.report_cycle;
    mouse_write(mouse.bell + 4, M_DCI);
}

static int mouse_start(void) {
    mouse_stage(10, L"Souris USB / accès PCI refusé");
    u16 command;
    if (boot || bs || !mouse_host.mapped || !mouse_host.dma || !translation_idle() ||
        !mouse_identity(NULL, &command))
        return 0;
    // OVMF stops the controller and clears both MSE and BME on exit.
    // Restore only MMIO decoding for a quiescent function. Do not mask
    // interrupts or change bus mastering until ownership and halt.
    int decode = !(command & 2);
    if (decode && ((command & 4) || (u16)mouse_config(NULL, 4, command | 2) != (command | 2))) return 0;
    mouse_stage(11, L"Souris USB / registres xHCI incompatibles");
    if (!mouse_caps()) {
        if (decode) mouse_config(NULL, 4, command);
        return 0;
    }
    mouse_stage(16, L"Souris USB / contrôleur xHCI indisponible");
    return mouse_controller();
}

// A port change only retires one device. The host, event ring, command
// ring and controller-owned scratchpads stay live. Do not reuse the output
// context or transfers before the Disable Slot completion (xHCI §4.6.4).
static int mouse_release(void) {
    if (!mouse.slot) return 1;
    u32 detail = mouse_diag.detail, event = mouse_diag.event;
    if (mouse.reporting) {
        mouse.stopping = 1;
        if (!mouse_command(15)) return 0;
        mouse.stopping = mouse.reporting = 0;
    }
    if (!mouse_command(10)) return 0;
    MouseTables *tables = mouse_page(0);
    tables->dcbaa[1] = 0;
    mouse.slot = 0;
    mouse_diag.detail = detail;
    mouse_diag.event = event;
    return 1;
}
static int mouse_attach(void) {
    // All per-device pages are idle here. The other rings belong to xHC.
    memset(mouse_page(M_INPUT), 0, 4096);
    memset(mouse_page(M_OUTPUT), 0, 4096);
    memset(mouse_page(M_CONTROL), 0, 4096);
    memset(mouse_page(M_REPORT), 0, 4096);
    memset(mouse_page(M_DATA), 0, 4096);
    mouse.control = mouse.report = 0;
    mouse.report_cycle = 1;
    mouse_stage(23, L"Souris USB / emplacement xHCI indisponible");
    if (!mouse_command(9)) return 0; // Enable Slot
    mouse.slot = 1;
    MouseTables *tables = mouse_page(0);
    tables->dcbaa[1] = (u64)mouse_page(M_OUTPUT);
    u32 *input = mouse_page(M_INPUT), *slot = input + mouse.context;
    u32 *ep = slot + mouse.context;
    input[1] = 3;
    slot[0] = (mouse.speed << 20) | (1u << 27);
    slot[1] = (u32)mouse.selected << 16;
    ep[1] = ((u32)mouse_host.ep0 << 16) | (4 << 3) | (3 << 1);
    ep[2] = (u32)(u64)mouse_page(M_CONTROL) | 1;
    ep[4] = 8;
    mouse_stage(24, L"Souris USB / attribution de l'adresse impossible");
    if (!mouse_command(11)) return 0; // Address Device
    dd_iodelay(2000);
    if (!mouse_descriptors()) return 0;
    const u8 *d = mouse_page(M_DATA);
    unsigned interval = 3;
    while ((2u << (interval - 3)) <= d[33])
        interval++;
    memset(input, 0, 4096);
    input[1] = 1 | (1 << M_DCI);
    slot[0] = (mouse.speed << 20) | (M_DCI << 27);
    slot[1] = (u32)mouse.selected << 16;
    ep = slot + M_DCI * mouse.context;
    ep[0] = interval << 16;
    ep[1] = ((u32)mouse.packet << 16) | (7 << 3) | (3 << 1);
    ep[2] = (u32)(u64)mouse_page(M_REPORT) | 1;
    ep[4] = mouse.packet * 0x10001u;
    mouse_stage(27, L"Souris USB / point de terminaison refusé");
    if (!mouse_command(12)) return 0; // Configure Endpoint
    mouse_stage(28, L"Souris USB / configuration USB refusée");
    if (!mouse_control(0x0900, 1, 0)) return 0;
    if (!mouse_protocol()) return 0;
    if ((mouse_read(mouse.port) & 0x2021b) != 0x203) return 0;
    mouse_queue();
    mouse.reporting = 1;
    mouse_diag.reports = mouse_diag.last = 0;
    mouse.sample = (SessionMouse){.connected = 1};
    mouse_stage(30, L"Souris USB / prête dans l'application");
    return 1;
}

static SessionMouse mouse_poll(void) {
    SessionMouse *s = &mouse.sample;
    if (!s->connected) return (SessionMouse){0};
    s->dx = s->dy = s->wheel = 0;
    u32 left = 0;
    MouseTrb *ring = mouse_page(M_REPORT);
    u32 port = mouse_read(mouse.port), status = mouse_read(mouse.op + 4);
    if ((port & 0x2021b) != 0x203 || (status & 0x1005)) {
        mouse_stage(40, L"Souris USB / débranchée, en attente de reconnexion");
        mouse_diag.detail = (status & 0x1005) ? status : port;
        goto lost;
    }
    int event = mouse_event((u64)(ring + mouse.report), M_DCI, &left);
    if (!event) return *s;
    if (event < 0 || left > mouse.packet || (!mouse.layout.wheel.size && left > mouse.packet - 3u)) {
        mouse_diag.stage = 41;
#if !IWM_HEADLESS
        mouse_status = L"Souris USB / rapport HID interrompu";
#endif
        goto lost;
    }
    // Discard a short or unrelated report without reading stale DMA bytes
    // or synthesizing a button release. Always rearm the endpoint.
    const HidReport *r = &mouse.layout;
    const u8 *report = mouse_page(M_DATA);
    const u8 *data = hid_payload(r, report, mouse.packet - left);
    if (data) {
        s->left = hid_value(data, r->left);
        s->right = hid_value(data, r->right);
        s->side = hid_side_buttons(data, r);
        s->dx = hid_value(data, r->x);
        s->dy = hid_value(data, r->y);
        s->wheel = hid_value(data, r->wheel);
#if !IWM_HEADLESS
        mouse_diag.reports++;
        mouse_diag.last =
            (u32)report[0] | ((u32)report[1] << 8) | ((u32)report[2] << 16) | ((u32)s->wheel << 24);
#endif
    }
    if (++mouse.report == M_TRBS - 1) {
        mouse.report = 0;
        mouse.report_cycle ^= 1;
    }
    mouse_queue();
    return *s;
lost:
    mouse.sample = (SessionMouse){0};
    return (SessionMouse){0};
}

// Run between application frames, including in the Wi-Fi picker and F8.
// A new connection is probed once. Never reset the host on a port change.
static void mouse_service(void) {
    if (!mouse.owned || mouse.sample.connected) return;
    if (mouse_read(mouse.op + 4) & 0x1005) {
        mouse_stage(40, L"Souris USB / arrêt du contrôleur");
        mouse_stop();
        return;
    }
    if (mouse.slot && !mouse_release()) {
        mouse_stage(42, L"Souris USB / arrêt du périphérique impossible");
        mouse_stop();
        return;
    }
    u32 now = dd_ms();
    if (now - mouse.scan_time < 10) return;
    mouse.scan_time = now;
    if (mouse_event(0, 0, NULL) != 0) {
        mouse_stage(43, L"Souris USB / événement inattendu du contrôleur");
        mouse_stop();
        return;
    }
    unsigned selected = mouse_candidate(now);
    if (!selected) return;
    mouse.selected = selected;
    mouse.port = mouse_port_reg(selected - 1);
    mouse.checked |= 1u << (selected - 1);
#if !IWM_HEADLESS
    // Preserve the last mouse diagnostic when ignoring an unrelated
    // device (e.g. boot storage, camera, Bluetooth) on another port.
    typeof(mouse_diag) saved = mouse_diag;
    Text status = mouse_status;
    mouse_diag.port = selected;
#endif
    if (mouse_reset_port()) {
        if (mouse_attach()) return;
        if (mouse.timed_out) {
            mouse_stop();
            return;
        }
        if (!mouse_release()) {
            mouse_stage(42, L"Souris USB / libération du port impossible");
            mouse_stop();
            return;
        }
    }
    u32 value = mouse_read(mouse.port);
    if ((value & 0x2021b) == 0x203) mouse_write(mouse.port, 0x202); // disable this port only
#if !IWM_HEADLESS
    if (mouse_diag.stage == 22 && mouse.speed != MOUSE_USB_SPEED && selected != mouse_host.port) {
        mouse_diag = saved;
        mouse_status = status;
    }
#endif
}
