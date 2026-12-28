/* SPDX-License-Identifier: GPL-2.0-only */
#include "driver.h"

/* Firmware sees a single Ethernet interface. The NIC owns no caller memory:
 * sta_tx copies into a DMA slot immediately. GetStatus returns the caller's
 * original address exactly once, in submission order. */
enum { UNICAST = 1, BROADCAST = 4, ANY_MULTICAST = 16, SLOTS = 32 };
SnpMode mode = {.addr_size = 6,
                .header = 14,
                .mtu = 1500,
                .supported = UNICAST | BROADCAST | ANY_MULTICAST,
                .type = 1,
                .many = 1,
                .sense = 1,
                .broadcast = {255, 255, 255, 255, 255, 255}};
static struct {
    u8 data[SLOTS][1600];
    u16 size[SLOTS];
    unsigned first, count;
} rx;
static struct {
    void *done[SLOTS];
    unsigned first, count;
} tx;

void clear_packets(void) {
    wipe(&rx, sizeof rx);
}

UCHAR *ndis_rx_get(USHORT *index) {
    if (!g_authorized || mode.state != 2 || rx.count == SLOTS) return NULL;
    *index = (rx.first + rx.count) % SLOTS;
    return rx.data[*index];
}

void ndis_rx_put(USHORT index, USHORT n) {
    if (index >= SLOTS || n < 14 || n > FRAME_SIZE || rx.count == SLOTS) return;
    u8 *dest = rx.data[index];
    u32 filter = !(dest[0] & 1) ? UNICAST : fmemeq(dest, mode.broadcast, 6) ? BROADCAST : ANY_MULTICAST;
    if (!(mode.filters & filter) || (filter == UNICAST && !fmemeq(dest, mode.mac, 6))) return;
    rx.size[index] = n;
    rx.count++;
}

void packet_ready(Handle event, void *ctx) {
    if (mode.state == 2 && rx.count) station_signal(event);
}
static Status start(Snp *s) {
    if (s != &nic) return INVALID;
    if (mode.state) return STARTED;
    mode.state = 1;
    return 0;
}
static Status stop(Snp *s) {
    if (s != &nic) return INVALID;
    if (!mode.state) return NOT_STARTED;
    if (mode.state != 1) return FAULT;
    mode.state = 0;
    return 0;
}
static Status initialize(Snp *s, u64 extra_rx, u64 extra_tx) {
    if (s != &nic) return INVALID;
    if (!mode.state) return NOT_STARTED;
    if (mode.state != 1) return FAULT;
    if (extra_tx || extra_rx) return UNSUPPORTED;
    if (!g_hw_ready || !g_authorized) return NO_MEDIA;
    mode.state = 2;
    return 0;
}
static Status reset(Snp *s, u8 verify) {
    if (s != &nic) return INVALID;
    if (mode.state != 2) return NOT_STARTED;
    u64 tpl = station_enter();
    clear_packets();
    wipe(&tx, sizeof tx);
    station_leave(tpl);
    return io_fault() || hw_fw_dead() ? FAULT : 0;
}
static Status shutdown(Snp *s) {
    if (s != &nic) return INVALID;
    if (mode.state != 2) return NOT_STARTED;
    mode.state = 1;
    mode.filters = 0;
    clear_packets();
    wipe(&tx, sizeof tx);
    return 0;
}
static Status filters(Snp *s, u32 enable, u32 disable, u8 reset, u64 count, void *list) {
    if (s != &nic || ((enable | disable) & ~mode.supported)) return INVALID;
    if (mode.state != 2) return NOT_STARTED;
    if (count) return UNSUPPORTED;
    mode.filters = (mode.filters | enable) & ~disable;
    return 0;
}
static Status unsupported_station(Snp *s, u8 reset, void *addr) {
    return UNSUPPORTED;
}
static Status unsupported_stats(Snp *s, u8 reset, u64 *n, void *stats) {
    return UNSUPPORTED;
}
static Status unsupported_nv(Snp *s, u8 read, u64 offset, u64 len, void *data) {
    return UNSUPPORTED;
}
static Status multicast(Snp *s, u8 ipv6, void *ip, void *mac) {
    if (s != &nic || !ip || !mac) return INVALID;
    if (mode.state != 2) return NOT_STARTED;
    const u8 *p = ip;
    u8 *m = mac;
    if (ipv6 ? p[0] != 255 : (p[0] & 240) != 224) return INVALID;
    fmemset(m, 0, 32);
    if (ipv6) {
        m[0] = m[1] = 0x33;
        fmemcpy(m + 2, p + 12, 4);
    } else {
        m[0] = 1;
        m[2] = 0x5e;
        m[3] = p[1] & 127;
        m[4] = p[2];
        m[5] = p[3];
    }
    return 0;
}
static Status status(Snp *s, u32 *flags, void **recycle) {
    if (s != &nic || (!flags && !recycle)) return INVALID;
    if (mode.state != 2) return NOT_STARTED;
    u64 tpl = station_enter();
    service();
    if (flags) *flags = !!rx.count | (tx.count ? 2 : 0);
    if (recycle) {
        *recycle = NULL;
        if (tx.count) {
            *recycle = tx.done[tx.first];
            tx.first = (tx.first + 1) % SLOTS;
            tx.count--;
        }
    }
    station_leave(tpl);
    return 0;
}
static Status transmit(Snp *s, u64 header, u64 n, void *buffer, void *from, void *to, void *type) {
    if (s != &nic || !buffer || (header && (header != 14 || !type || !to))) return INVALID;
    if (mode.state != 2) return NOT_STARTED;
    if (n < 14 || n > FRAME_SIZE) return BAD_SIZE;
    if (tx.count == SLOTS) return NOT_READY;
    u8 *eth = buffer;
    if (header) {
        u16 proto = *(u16 *)type;
        fmemcpy(eth, to, 6);
        fmemcpy(eth + 6, from ? from : mode.mac, 6);
        eth[12] = proto >> 8;
        eth[13] = proto;
    }
    if (!fmemeq(eth + 6, mode.mac, 6) || eth[12] < 6 || (eth[12] == 0x88 && eth[13] == 0x8e)) return INVALID;
    u64 tpl = station_enter();
    service();
    Status result = NO_MEDIA;
    if (mode.present) {
        u8 copy[FRAME_SIZE];
        fmemcpy(copy, buffer, n); // LLC conversion edits the frame in place.
        int rc = sta_tx(copy, n);
        result = rc == -2 ? NOT_READY : rc ? FAULT : 0;
        if (!rc) {
            tx.done[(tx.first + tx.count) % SLOTS] = buffer;
            tx.count++;
        }
    }
    station_leave(tpl);
    return result;
}
static Status receive(Snp *s, u64 *header, u64 *n, void *buffer, void *from, void *to, u16 *type) {
    if (s != &nic || !n || !buffer) return INVALID;
    if (mode.state != 2) return NOT_STARTED;
    u64 tpl = station_enter();
    if (!rx.count) service();
    Status result = mode.present ? NOT_READY : NO_MEDIA;
    if (mode.present && rx.count) {
        const u8 *eth = rx.data[rx.first];
        u64 capacity = *n;
        *n = rx.size[rx.first];
        result = TOO_SMALL;
        if (capacity >= *n) {
            if (header) *header = 14;
            if (from) fmemcpy(from, eth + 6, 6);
            if (to) fmemcpy(to, eth, 6);
            if (type) *type = (eth[12] << 8) | eth[13];
            fmemcpy(buffer, eth, *n);
            rx.first = (rx.first + 1) % SLOTS;
            rx.count--;
            result = 0;
        }
    }
    station_leave(tpl);
    return result;
}

Snp nic = {.revision = 0x10000,
           .start = start,
           .stop = stop,
           .init = initialize,
           .reset = reset,
           .shutdown = shutdown,
           .filters = filters,
           .station = unsupported_station,
           .stats = unsupported_stats,
           .mcast = multicast,
           .nv = unsupported_nv,
           .status = status,
           .transmit = transmit,
           .receive = receive,
           .mode = &mode};
