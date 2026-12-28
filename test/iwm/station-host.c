/* SPDX-License-Identifier: GPL-2.0-only */
// Host-side integration. Separate process per scenario so no firmware,
// association or DHCP state can leak from another station.
#include <stdio.h>
#include <stdlib.h>
#include <assert.h>
#include <string.h>
#include "station-model.h"

void station_board_tests(void);
static _Alignas(4096) u8 pages[DMA_BYTES];
static u64 ticks;
int clock_start(void) {
    return boot == NULL;
}
ULONG dd_ms(void) {
    return (ULONG)(ticks / 1000);
}
void dd_iodelay(ULONG us) {
    ticks += us;
}
void dd_msleep(USHORT ms) {
    ticks += 1000ul * ms;
}
static void say(Text s) {
    if (s)
        while (*s)
            fputc(*s++ & 127, stderr);
    fputc('\n', stderr);
}
static void until(Phase desired, int ms) {
    for (int i = 0; i < ms && station.phase != desired; ++i) {
        if (station.phase == FAILURE) break;
        dd_msleep(1);
        station_tick(0);
    }
    if (chip.fault || station.phase != desired) {
        fprintf(stderr,
                "got=%d expected=%d controller=%d stage=%d auth=%d keys=%d assoc=%d scan=%d time=%u\n",
                station.phase, desired, chip.fault, peer.stage, g_authorized, chip.keys, chip.assoc,
                chip.scans, dd_ms());
        say(station.message);
        say(description());
        abort();
    }
}

static void choose_secure(void) {
    station_tick(13);
    assert(station.phase == CONFIRM);
    station_tick(13);
    assert(station.phase == CONFIRM && station.message);
    for (const char *s = "test-token!"; *s; s++)
        station_tick(*s);
    assert(station.length == 11);
}
// A normal gateway learns the station address via ARP. Populate the cache
// on both sides before checking the best-effort unicast DHCP RELEASE.
static void gateway_arp(void) {
    u8 request[42] = {0};
    memcpy(request, chip.mac, 6);
    memcpy(request + 6, chip.bssid, 6);
    be16(request + 12, 0x806);
    be16(request + 14, 1);
    be16(request + 16, 0x800);
    request[18] = 6;
    request[19] = 4;
    be16(request + 20, 1);
    memcpy(request + 22, chip.bssid, 6);
    request[28] = 192;
    request[30] = 2;
    request[31] = 1;
    request[38] = 192;
    request[40] = 2;
    request[41] = 42;
    receive_ethernet(request, sizeof request, !g_open_net, ++peer.packet_number, 0, g_open_net ? 3 : 0xa43);
    for (int i = 0; i < 5; i++) {
        dd_msleep(1);
        station_tick(0);
    }
    assert(station.phase == CONNECTED);
}
static int all_zero(const void *p, size_t n) {
    const u8 *b = p;
    for (size_t i = 0; i < n; i++)
        if (b[i]) return 0;
    return 1;
}

#define is(name) (!strcmp(argv[2], name))
int main(int argc, char **argv) {
    assert(argc == 3);
    if (is("board")) {
        station_board_tests();
        return 0;
    }
    FILE *f = fopen(argv[1], "rb");
    u8 *data = pool(FW_SIZE);
    assert(f && data && fread(data, 1, FW_SIZE, f) == FW_SIZE && firmware_valid(data, FW_SIZE));
    fclose(f);
    g_fwblob = (BLOB){.len = FW_SIZE, .done = 1, .data = data};
    Hardware hw = {MOCK_BAR, (u64)pages};
    model_init(hw.dma);
    if (is("bar")) w32(chip.config + 0x10, 0xdead0004);
    if (is("wrong")) w32(chip.config + 8, 0x02800012);
    if (is("endcap")) chip.config[0x41] = 0;
    if (is("msix")) chip.config[0x83] |= 0x80;
    if (is("loop")) chip.config[0xd1] = 0xd0;
    if (is("decode")) chip.config[4] &= ~2;
    // The active Acer shows 0406. Boot firmware can leave either bus
    // mastering or the legacy interrupt mask clear. Exercise all four.
    if (is("master") || is("masked_master")) chip.config[4] |= 4;
    if (is("masked") || is("masked_master")) chip.config[5] |= 4;
    u16 initial = (u16)rd(chip.config + 4);
    if (is("msi")) chip.config[0xd2] |= 1;
    if (is("sleep")) chip.config[0xcc] = 3;
    if (is("wrong") || is("bar") || is("msi") || is("msix") || is("loop") || is("decode") || is("sleep")) {
        assert(!bus_start(hw) && !chip.writes);
        return 0;
    }
    assert(!bus_start((Hardware){MOCK_BAR, 0x100000000ull}));
    assert(!bus_start((Hardware){MOCK_BAR, MOCK_BAR}));
    assert(!bus_start((Hardware){MOCK_BAR, hw.dma + 1}));
    boot = (Boot *)1;
    assert(!bus_start(hw));
    boot = NULL;
    assert(bus_start(hw) && !bus_start(hw));
    const PciTrace *pci = pci_trace();
    assert(pci->reads == 1 && pci->initial == initial);
    assert(pci->express == 0x40 && pci->next == (is("endcap") ? 0 : 0x80));
    if (is("latebar")) {
        // A BAR change after masking must stop all further writes even
        // during cleanup. Never expose a buffer to a different device.
        peer.late_bar = 1;
        assert(enable_device() == FAULT && chip.writes == 1);
        assert(pci->reads == 2 && pci->masked == 0x402 && !pci->master);
        assert(!(chip.config[4] & 4) && !chip.images && !chip.chunks);
        assert(release_device() == FAULT && io_fault() && chip.writes == 1);
        return 0;
    }
    if (is("stopfail")) {
        assert(!enable_device());
        DMA d;
        assert(!dma_big_alloc(4096, 4096, &d) && (chip.config[4] & 4));
        pages[0] = 77;
        peer.fail_stop = 1;
        // A rejected PCI command must not be reported as a successful stop.
        // Leave the live DMA pages untouched until mastering is really off.
        assert(release_device() == FAULT && io_fault() && (chip.config[4] & 4));
        assert(pages[0] == 77 && dma_big_alloc(4096, 4096, &d) < 0 && !peer.disabled);
        peer.fail_stop = 0;
        assert(!release_device() && !device_available() && all_zero(pages, sizeof pages));
        assert(!(chip.config[4] & 4) && peer.disabled == 1 && !chip.fault);
        return 0;
    }
    if (is("dma")) {
        assert(!enable_device());
        DMA d;
        assert(dma_big_alloc(1, 0, &d) < 0 && dma_big_alloc(1, 3, &d) < 0);
        assert(dma_big_alloc(1, 8192, &d) < 0 && dma_big_alloc(0, 1, &d) < 0);
        assert(dma_big_alloc(1, 1, &d) == 0 && dma_free_bytes() == DMA_BYTES - 1);
        assert(dma_big_alloc(DMA_BYTES - 4095, 4096, &d) < 0);
        assert(dma_big_alloc(DMA_BYTES - 4096, 4096, &d) == 0 && !dma_free_bytes());
        assert(dma_big_alloc(1, 1, &d) < 0 && !io_fault());
        memset(pages, 71, sizeof pages);
        assert(mmio_rd(0x4000) == 0xffffffffu && io_fault());
        assert(!release_device() && !device_available() && all_zero(pages, sizeof pages));
        assert(!(chip.config[4] & 4) && peer.disabled == 1);
        return 0;
    }
    if (is("revision")) peer.revision = 0x311;
    if (is("invalid")) chip.bad_read = 1;
    if (is("move")) w32(chip.config + 0x10, 0x90000004);
    chip.no_access = is("access");
    chip.radio_off = is("rfkill");
    chip.no_scan = is("timeout");
    chip.abort_scan = is("abort");
    chip.iteration_only = is("iteration");
    chip.short_scan = is("shortscan");
    chip.other_uid = is("uid");
    chip.phy_groups = is("calibration");
    chip.bad_calibration = is("overcal") ? 2 : is("badcal");
    chip.no_calibration = is("nocal");
    chip.no_alive = is("noalive");
    chip.no_key = is("nokey");
    chip.reject = is("reject");
    peer.remapped = is("vtd");
    peer.deny_mask = is("nomask");
    peer.deny_master = is("nomaster");
    peer.late_remap = is("latevtd");
    peer.silent = is("nodhcp");
    peer.no_rng = is("norng");
    if (is("profile") || is("match")) {
        u8 raw[] = "VUEFI-WIFI-1\nsecurity=wpa2\nhidden=0\nssid=Aurora\npassword=test-token!\n";
        assert(wifi_parse(&station.target, raw, sizeof raw - 1));
        if (is("match")) {
            station.target.ssid.size = 7;
            memcpy(station.target.ssid.raw, "Lantern", 7);
        }
    }
    station_start();
    int pci_refused = is("nomask") || is("nomaster") || is("latevtd");
    if (pci_refused) {
        until(FAILURE, 1000);
        assert(!last_stage() && !chip.auth && !chip.scans && !chip.images && !chip.chunks && !station.retry);
        assert(pci->reads == (is("nomaster") ? 3 : 2));
        assert(pci->masked == (is("nomask") ? 2 : 0x402));
        assert(pci->master == (is("nomaster") ? 0x402 : 0));
        Text expected = is("nomask")     ? L"9560 00 04020002 PCI mask expected/read"
                        : is("nomaster") ? L"9560 00 04060402 PCI master expected/read"
                                         : L"9560 00 00000000 VT-d active before DMA";
        Text got = description();
        while (*expected)
            assert(*expected++ == *got++);
        assert(!*got && !peer.disabled && !(chip.config[4] & 4));
    } else if (chip.bad_calibration || chip.no_calibration) {
        until(FAILURE, 6000);
        assert(!chip.auth && !chip.scans && !station.retry);
        assert(last_stage() == (is("nocal") ? 0x12 : 0x23));
    } else if (is("abort")) {
        until(FAILURE, 1000);
        assert(station.retry && !station.count && !chip.auth);
        chip.abort_scan = 0;
        station_tick(RESCAN);
        until(CHOOSE, 1000);
        assert(chip.scans == 2 && station.count == 3);
    } else if (is("iteration") || is("shortscan") || is("uid") || is("vtd") || is("rfkill") ||
               is("timeout") || is("noalive") || is("invalid") || is("revision") || is("move") ||
               is("access")) {
        until(FAILURE, 14000);
        assert(!chip.auth && !station.retry);
        if (is("rfkill") || is("vtd") || is("invalid") || is("revision") || is("move")) assert(!chip.writes);
        if (is("noalive") || is("timeout")) assert(last_stage());
    } else {
        if (!is("profile")) {
            until(CHOOSE, 2000);
            if (is("calibration")) {
                if (chip.phy_seen != 18 || chip.phy_bad)
                    fprintf(stderr, "PHY DB, received %d/18 groups, incorrect %d\n", chip.phy_seen,
                            chip.phy_bad);
                assert(chip.phy_seen == 18 && !chip.phy_bad);
            }
            assert(station.count == 3 && station.list[0].kind == WIFI_PSK &&
                   station.list[1].kind == WIFI_OPEN && !station.list[2].kind && !chip.auth);
            if (is("match")) assert(station.message && all_zero(&station.target, sizeof station.target));
            station_tick(UP);
            station_tick(13);
            assert(station.phase == CHOOSE && station.message && !chip.auth);
            station_tick(DOWN);
            choose_secure();
            station_tick(27);
            assert(all_zero(&station.target, sizeof station.target) && station.phase == CHOOSE);
            if (is("open")) {
                station_tick(DOWN);
                station_tick(13);
                assert(station.phase == CONFIRM && !chip.auth);
            } else
                choose_secure();
            if (is("limit")) {
                station_tick(INVALID_CHAR);
                assert(station.message && station.length == 11);
                for (int n = 0; n < 66; ++n)
                    station_tick('x');
                assert(station.message && station.length == 63 && !station.target.password[63]);
                while (station.length > 11)
                    station_tick(8);
                assert(!station.target.password[11]);
            }
            if (is("stale")) dd_msleep(35000);
            if (is("blocked_join")) {
                chip.radio_off = 1;
                dd_msleep(12);
            }
            if (is("wrongpass")) station_tick('x');
            station_tick(13);
        }
        if (is("reject") || is("norng") || is("nokey") || is("wrongpass") || is("blocked_join")) {
            until(FAILURE, 22000);
            assert(!mode.present && !g_authorized && !peer.dhcp);
            if (is("blocked_join")) assert(!station.retry && !chip.auth);
            assert(all_zero(&station.target, sizeof station.target));
            if (is("wrongpass")) {
                assert(station.retry);
                station_tick(RESCAN);
                until(CHOOSE, 2000);
                assert(!station.target.ssid.size && !station.length);
                choose_secure();
                station_tick(13);
                until(CONNECTED, 2000);
                assert(mode.present && g_authorized && g_ptk_on && peer.stage == 4 && peer.dhcp);
            }
        } else {
            until(CONNECTED, 2000);
            assert(mode.present && g_authorized && chip.assoc == 1 && peer.dhcp);
            if (!is("open"))
                assert(chip.keys == 2 && peer.stage == 4 && g_ptk_on);
            else
                assert(!chip.keys && g_open_net);
            assert(all_zero(station.target.password, sizeof station.target.password));
            assert(chip.scans == (is("stale") ? 2 : 1));
            for (int i = 0; i < 3500 && !station.has_ip; i++) {
                dd_msleep(10);
                station_tick(0);
            }
            if (is("nodhcp")) {
                assert(station.no_dhcp && !station.has_ip && mode.present);
            } else {
                if (!station.has_ip)
                    fprintf(stderr, "DHCP requests=%d station=%d fault=%d\n", peer.dhcp, station.phase,
                            chip.fault);
                assert(station.has_ip && !strcmp(station.address.ip, "192.0.2.42"));
                assert(!strcmp(station.address.gateway, "192.0.2.1"));
                gateway_arp();
            }
            if (is("blocked")) {
                chip.radio_off = 1;
                dd_msleep(12);
                station_tick(0);
                assert(station.phase == FAILURE && !station.retry && !mode.present);
            } else if (is("rescan")) {
                station_tick(RESCAN);
                assert(peer.releases == 1);
                until(CHOOSE, 1000);
                assert(!mode.present && !g_authorized && !station.has_ip && chip.scans == 2);
                choose_secure();
                station_tick(13);
                until(CONNECTED, 2000);
                assert(chip.assoc == 2 && g_authorized);
            } else if (is("repeat")) {
                u32 available = dma_free_bytes();
                for (int n = 0; n < 24; n++) {
                    station_tick(RESCAN);
                    until(CHOOSE, 2000);
                    assert(!station.has_ip && all_zero(&station.target, sizeof station.target));
                    if (n & 1)
                        choose_secure();
                    else {
                        station_tick(DOWN);
                        station_tick(13);
                    }
                    station_tick(13);
                    until(CONNECTED, 2000);
                    for (int i = 0; i < 3500 && !station.has_ip; i++) {
                        dd_msleep(10);
                        station_tick(0);
                    }
                    assert(station.has_ip && !!g_open_net == !(n & 1) && dma_free_bytes() == available);
                    assert(!pool_fault() && !chip.fault);
                }
            } else if (is("idle")) {
                ticks += (u64)IDLE_MS * 1000;
                station_tick(0);
                assert(station.phase == TURN_OFF);
            }
        }
    }
    station_close();
    if (chip.fault) fprintf(stderr, "model fault %d\n", chip.fault);
    assert(!chip.fault && !(chip.config[4] & 4) && !g_authorized && !mode.present);
    assert(!pool_fault() && all_zero(pages, sizeof pages));
    assert(rd(chip.config + 0x40) == (is("endcap") ? 0x00920010 : 0x00928010));
    assert(peer.disabled == (!!chip.writes && !pci_refused) + !!(initial & 4));
    assert((rd(chip.config + 4) >> 16) == 0x10);
    if (chip.images) assert(pci->reads == 3 && pci->masked == 0x402 && pci->master == 0x406);
    if (is("protected") || is("open")) assert(peer.releases == 1);
    return 0;
}
