/* SPDX-License-Identifier: GPL-2.0-only */
// QEMU test backend for the simulated AP, after OVMF ExitBootServices.
// Only station-vm.c can select this path, after checking the TCG signature.
// The application and lwIP still exchange all frames through the Intel
// station. The AP alone sees the QEMU user network. No host PCI access.
#pragma once
#if !defined(IWM_TEST_ENTROPY) || !defined(IWM_APP)
#error Test fixture only
#endif

// Legacy virtio-net PCI, split queue format, one descriptor per frame.
// https://docs.oasis-open.org/virtio/virtio/v1.2/virtio-v1.2.html
#define WIRE_QUEUE 256
typedef struct {
    u64 address;
    u32 bytes;
    u16 flags, next;
} WireDescriptor;
typedef struct {
    u16 flags, index, slots[WIRE_QUEUE], event;
} WireAvailable;
typedef struct {
    u16 flags, index;
    struct {
        u32 slot, bytes;
    } done[WIRE_QUEUE];
} WireUsed;
typedef struct {
    u8 memory[4 * 4096];
    u8 frame[WIRE_QUEUE][1536];
    WireDescriptor *desc;
    volatile WireAvailable *available;
    volatile WireUsed *used;
    u16 size, seen;
} WireRing;
static WireRing receive_ring, transmit_ring;
static u16 wire_base;
static int wire_enabled;

#define WIRE_IO(T, op)                                                                                       \
    static T wire_in##op(u16 port) {                                                                         \
        T data;                                                                                              \
        __asm__ volatile("in" #op " %1,%0" : "=a"(data) : "d"(port) : "memory");                             \
        return data;                                                                                         \
    }                                                                                                        \
    static void wire_out##op(u16 port, T x) {                                                                \
        __asm__ volatile("out" #op " %0,%1" : : "a"(x), "d"(port) : "memory");                               \
    }
WIRE_IO(u8, b)
WIRE_IO(u16, w)
WIRE_IO(u32, l)
#undef WIRE_IO

static void wire_enqueue(WireRing *q, u16 slot) {
    u16 index = q->available->index;
    q->available->slots[index % q->size] = slot;
    __asm__ volatile("mfence" ::: "memory");
    q->available->index = index + 1;
}

static int wire_queue(WireRing *q, int tx) {
    wire_outw(wire_base + 14, tx);
    q->size = wire_inw(wire_base + 12);
    if (!q->size || q->size > WIRE_QUEUE || wire_inl(wire_base + 8)) return 0;
    u64 address = ((u64)q->memory + 4095) & ~4095ull;
    q->desc = (WireDescriptor *)address;
    q->available = (WireAvailable *)(q->desc + q->size);
    q->used = (WireUsed *)(((u64)q->available + 6 + 2 * q->size + 4095) & ~4095ull);
    q->available->flags = 1; // poll, no interrupts
    for (u16 i = 0; i < q->size; ++i) {
        q->desc[i].address = (u64)q->frame[i];
        q->desc[i].bytes = sizeof q->frame[i];
        q->desc[i].flags = tx ? 0 : 2;
        if (!tx) wire_enqueue(q, i);
    }
    wire_outl(wire_base + 8, (u32)(address >> 12));
    return wire_inl(wire_base + 8) == (address >> 12);
}
static int wire_open(void) {
    if (boot || !wire_enabled) return 0;
    // QEMU-only endpoint at 00:05.0. Refuse any other vendor or device.
    u32 saved = wire_inl(0xcf8);
    wire_outl(0xcf8, 0x80002800);
    u32 id = wire_inl(0xcfc);
    wire_outl(0xcf8, 0x80002810);
    u32 bar = wire_inl(0xcfc);
    if (id != 0x10001af4 || bar < 0x401 || bar > 0xffe1 || !(bar & 1)) {
        wire_outl(0xcf8, saved);
        return 0;
    }
    wire_outl(0xcf8, 0x80002804);
    wire_outw(0xcfc, wire_inw(0xcfc) | 5);
    wire_outl(0xcf8, saved);
    wire_base = bar & ~3u;
    wire_outb(wire_base + 18, 0);
    if (wire_inb(wire_base + 18)) return 0;
    wire_outb(wire_base + 18, 1);
    wire_outb(wire_base + 18, 3);
    wire_outl(wire_base + 4, wire_inl(wire_base) & (1u << 5)); // MAC only, 10-byte header
    if (!wire_queue(&receive_ring, 0) || !wire_queue(&transmit_ring, 1)) return 0;
    wire_outb(wire_base + 18, 7);
    wire_outw(wire_base + 16, 0);
    return wire_inb(wire_base + 18) == 7;
}
static void wire_send(const u8 *frame, unsigned length) {
    static int opened;
    if (!opened) {
        opened = wire_open() ? 1 : -1;
        HW_CHECK(opened == 1);
    }
    if (opened < 0 || chip.fault) return;
    WireRing *q = &transmit_ring;
    u16 slot = q->available->index % q->size;
    HW_CHECK((u16)(q->available->index - q->used->index) < q->size);
    if (chip.fault) return;
    memcpy(q->frame[slot] + 10, frame, length);
    q->desc[slot].bytes = length + 10;
    wire_enqueue(q, slot);
    wire_outw(wire_base + 16, 1);
}
static void wire_poll(void) {
    WireRing *q = &receive_ring;
    if (!q->used || chip.fault || q->seen == q->used->index) return;
    __asm__ volatile("lfence" ::: "memory");
    u16 i = q->seen++ % q->size;
    unsigned slot = q->used->done[i].slot, bytes = q->used->done[i].bytes;
    HW_CHECK(slot < q->size && bytes >= 24 && bytes <= 1524);
    if (chip.fault) return;
    u8 *frame = q->frame[slot] + 10;
    if (g_authorized && mode.present) {
        int secure = !memcmp(chip.bssid, sample_ap, 6);
        receive_ethernet(frame, bytes - 10, secure, ++peer.packet_number, frame[0] & 1, secure ? 0xa43 : 3);
    }
    wire_enqueue(q, slot);
    wire_outw(wire_base + 16, 0);
}
