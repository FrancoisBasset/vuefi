/* SPDX-License-Identifier: GPL-2.0-only */
// Isolated test chipset, AP and DHCP peer. No host radio, ports, network
// sockets, PCI passthrough or calls back to firmware. This file is never
// included in the distributable Acer application or its source archive.
#pragma once
#include "station.h"
#include "controller.h"
#include "handshake.h"
#define MOCK_BAR 0xb0000000ull
static struct {
    int stage, joins, dhcp, disabled, remapped, silent, no_rng, fail_stop;
    int revision, releases, deny_mask, deny_master, late_remap, late_bar;
    u32 packet_number;
} peer;

int entropy(u8 *out, size_t n) {
    return !peer.no_rng && !fixture_random(&fixture_rng, NULL, n, out);
}
int translation_idle(void) {
    return !peer.remapped && !(peer.late_remap && chip.writes);
}
u32 config_word(u8 offset) {
    HW_CHECK(!boot && !(offset & 3));
    return rd(chip.config + offset);
}
void write_command(u16 command) {
    HW_CHECK(!boot);
    if (peer.deny_mask && !chip.writes) {
        peer.deny_mask = 0;
        return;
    }
    if (peer.deny_master && (command & 4)) return;
    if (peer.fail_stop && !(command & 4) && (chip.config[4] & 4)) return;
    if (!(command & 4) && (chip.config[4] & 4)) peer.disabled++;
    config_write(&model, 1, 4, 1, &command);
    if (peer.late_bar) w32(chip.config + 0x10, 0x90000004);
}
u32 bar_load(u64 base, u32 offset) {
    HW_CHECK(!boot && base == MOCK_BAR);
    u32 value;
    if (peer.revision && offset == 0x28) return peer.revision;
    return bar_read(&model, 2, 0, offset, 1, &value) ? 0xffffffffu : value;
}
void bar_store(u64 base, u32 offset, u32 value, int byte) {
    HW_CHECK(!boot && base == MOCK_BAR);
    bar_write(&model, byte ? 0 : 2, 0, offset, 1, &value);
}

static void be16(u8 *p, unsigned value) {
    p[0] = value >> 8;
    p[1] = value;
}
static void dhcp_reply(const u8 *frame, unsigned length, int secure) {
    if (length < 286 || frame[12] != 8 || frame[13] || frame[14] != 0x45 || frame[23] != 17 ||
        frame[35] != 68 || frame[37] != 67 || frame[42] != 1)
        return;
    const u8 *in = frame + 42;
    unsigned kind = 0;
    for (unsigned i = 240; i + 2 < length - 42 && in[i] != 255; i += in[i + 1] + 2) {
        if (in[i] == 53 && in[i + 1] == 1) kind = in[i + 2];
    }
    if (kind == 7) peer.releases++;
    if (kind != 1 && kind != 3) return;
    peer.dhcp++;
    if (peer.silent) return;
    // 192.0.2.0/24 is TEST-NET-1. Echo the client's actual transaction.
    u8 reply[342] = {0};
    u8 *ip = reply + 14, *udp = ip + 20, *bootp = udp + 8;
    memcpy(reply, sample_mac, 6);
    memcpy(reply + 6, chip.bssid, 6);
    reply[12] = 8;
    ip[0] = 0x45;
    ip[8] = 64;
    ip[9] = 17;
    be16(ip + 2, sizeof reply - 14);
    ip[12] = 192;
    ip[14] = 2;
    ip[15] = 1;
    memset(ip + 16, 255, 4);
    u32 sum = 0;
    for (int i = 0; i < 20; i += 2)
        sum += ip[i] * 256u + ip[i + 1];
    while (sum >> 16)
        sum = (sum & 65535) + (sum >> 16);
    be16(ip + 10, ~sum);
    udp[1] = 67;
    udp[3] = 68;
    be16(udp + 4, sizeof reply - 34);
    bootp[0] = 2;
    bootp[1] = 1;
    bootp[2] = 6;
    memcpy(bootp + 4, in + 4, 4);
    bootp[16] = 192;
    bootp[18] = 2;
    bootp[19] = 42;
    memcpy(bootp + 28, chip.mac, 6);
    const u8 options[] = {99,  130, 83,  99, 53, 1,   kind == 1 ? 2 : 5,
                          54,  4,   192, 0,  2,  1,   51,
                          4,   0,   0,   14, 16, 1,   4,
                          255, 255, 255, 0,  3,  4,   192,
                          0,   2,   1,   6,  4,  192, 0,
                          2,   1,   255};
    memcpy(bootp + 236, options, sizeof options);
    receive_ethernet(reply, sizeof reply, secure, ++peer.packet_number, 0, secure ? 0xa43 : 3);
}
#ifdef IWM_APP
#include "station-wire.h"
#endif
static void peer_frame(const u8 *frame, unsigned length, int protected) {
    HW_CHECK(length >= 14 && length <= 1514 && chip.assoc);
    if (length < 14 || length > 1514) return;
    if (frame[12] == 0x88 && frame[13] == 0x8e) {
        const u8 *expect = peer.stage == 1 ? station_second : station_fourth;
        size_t n = peer.stage == 1 ? sizeof station_second : sizeof station_fourth;
        HW_CHECK(!protected && (peer.stage == 1 || peer.stage == 3));
        if (n == length && !memcmp(expect, frame, n)) peer.stage++;
        return;
    }
    HW_CHECK(g_authorized && mode.present && protected == !memcmp(chip.bssid, sample_ap, 6));
    if (protected) HW_CHECK(peer.stage == 4 && chip.keys >= 2);
#ifdef IWM_APP
    if (wire_enabled) return wire_send(frame, length);
#endif
    dhcp_reply(frame, length, protected);
}
static void peer_poll(void) {
#ifdef IWM_APP
    if (wire_enabled) wire_poll();
#endif
    if (chip.assoc != peer.joins) {
        peer.joins = chip.assoc;
        peer.stage = 0;
    }
    if (!g_joined || g_authorized || memcmp(chip.bssid, sample_ap, 6)) return;
    if (peer.stage == 0) {
        peer.stage++;
        receive_ethernet(ap_first, sizeof ap_first, 0, 0, 0, 3);
    } else if (peer.stage == 2) {
        peer.stage++;
        receive_ethernet(ap_third, sizeof ap_third, 0, 0, 0, 3);
    }
}
static void model_init(u64 dma) {
    new_chip(NULL);
    chip.contiguous = (u8 *)dma;
    w32(chip.config + 0x10, MOCK_BAR | 4);
    chip.bar[0x24 / 4] = 0x40000;
    chip.poll = peer_poll;
    chip.sent = peer_frame;
}
