// SPDX-License-Identifier: GPL-2.0-only
// In-process UEFI boot services for the real driver. Every test starts a
// separate process to model a freshly loaded driver image.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <assert.h>
#include "driver.h"
#include "controller.h"
#include "handshake.h"

Status efi_main(Handle handle, System *system);
static int claimed, published, events, allocations, signalled;
static void (*exit_notify)(Handle, void *);
static u64 ticks, tpl = 4;
static Loaded loaded;
static u8 firmware[FW_SIZE + 1];
static int missing, length = FW_SIZE, pos;
static void (*poller)(Handle, void *);
static Handle timer_id;
static u64 scan_tpl;
static void radio_callback(void);

static void show(void) {
    fprintf(stderr, "UMAC=%u version=%u slots=%u chan6=%u chan36=%u v2=%u v1=%u\n", FW_CAPA(CAPA_UMAC_SCAN),
            g_cmdver[CV_SCAN], g_fw.n_scan_channels, iwl_channel_allowed(6), iwl_channel_allowed(36),
            FW_API(API_ADAPTIVE_DWELL_V2), FW_API(API_ADAPTIVE_DWELL));
    for (Text p = description(); *p; p++)
        fputc(*p, stderr);
    fprintf(stderr,
            " step=%x chip=%d images=%d chunks=%d nvm=%d calibration=%d scan=%d join=%d keys=%d rx=%d\n",
            g_hw_state, chip.fault, chip.images, chip.chunks, chip.nvm, chip.calibration, chip.scans, g_jfail,
            chip.keys, chip.rx);
}
static void tick(unsigned ms) {
    ticks += ms * 1000u;
    assert(poller && timer_id);
    poller(timer_id, NULL);
}
int clock_start(void) {
    return 1;
}
ULONG dd_ms(void) {
    ticks += 20;
    return ticks / 1000;
}
void dd_iodelay(ULONG amount) {
    ticks += amount;
}
void dd_msleep(USHORT amount) {
    ticks += 1000u * amount;
    if (scan_tpl && g_hw_state == 0x13 && chip.idle_reads && amount == 10) {
        assert(tpl == scan_tpl);
        // A notification at TPL_CALLBACK stays queued at the same or higher TPL.
        if (chip.idle_reads == 12 && tpl < 8) radio_callback();
    }
}
static u64 raise_tpl(u64 value) {
    u64 old = tpl;
    assert(value >= old);
    tpl = value;
    return old;
}
static void restore_tpl(u64 value) {
    assert(value <= tpl && value >= scan_tpl);
    tpl = value;
}
static Status allocate(u32 type, u64 bytes, void **p) {
    *p = malloc(bytes);
    assert(*p);
    allocations++;
    return 0;
}
static Status release(void *p) {
    assert(p && allocations);
    allocations--;
    free(p);
    return 0;
}
static Status locate(const Guid *id, void *key, void **out) {
    assert(!memcmp(id, &random_id, sizeof *id));
    *out = &fixture_rng;
    return 0;
}

static Status read_fw(File *file, u64 *n, void *out) {
    if (*n > length - pos) *n = length - pos;
    if (*n > 12000) *n = 12000; // short reads
    memcpy(out, firmware + pos, *n);
    pos += *n;
    return 0;
}
static Status close_file(File *file) {
    return 0;
}
static File microcode = {.close = close_file, .read = read_fw};
static Status open_file(File *root, File **file, Text path, u64 flags, u64 attr) {
    assert(!memcmp(path, L"\\EFI\\IWM9.UC", sizeof L"\\EFI\\IWM9.UC") && flags == 1);
    *file = &microcode;
    return missing ? NOT_FOUND : 0;
}
static File root_dir = {.open = open_file, .close = close_file};
static Status open_root(Volume *v, File **out) {
    *out = &root_dir;
    return 0;
}
static Volume volume = {.root = open_root};
static Status protocol(Handle h, const Guid *id, void **out) {
    if (h == &model && !memcmp(id, &pci_io_id, sizeof *id))
        *out = &model;
    else if (h == &loaded && !memcmp(id, &loaded_id, sizeof *id))
        *out = &loaded;
    else if (h == &volume && !memcmp(id, &volume_id, sizeof *id))
        *out = &volume;
    else
        return NOT_FOUND;
    return 0;
}
static Status open_device(Handle h, const Guid *id, void **out, Handle agent, Handle owner, u32 how) {
    assert(h == &model && agent == &loaded && owner == h && how == 16 && !claimed);
    if (chip.no_claim) return DENIED;
    claimed = 1;
    return protocol(h, id, out);
}
static Status close_device(Handle h, const Guid *id, Handle agent, Handle owner) {
    assert(h == &model && claimed && agent == &loaded && owner == h);
    claimed = 0;
    return 0;
}
static Status controllers(u32 kind, const Guid *id, void *key, u64 *count, Handle **out) {
    assert(kind == 2 && !memcmp(id, &pci_io_id, sizeof *id));
    *count = 1;
    allocate(4, sizeof(Handle), (void **)out);
    **out = &model;
    return 0;
}
static Status publish(Handle *h, ...) {
    assert(*h == &loaded && !published && claimed && g_fwblob.done);
    published = 1;
    return 0;
}
static int installed;
static Status install(Handle *h, const Guid *type, u32 which, void *value) {
    assert(!installed && *h == &loaded && !memcmp(type, &snp_id, sizeof *type));
    assert(!which && value == &nic && g_hw_ready && !memcmp(mode.mac, sample_mac, 6));
    installed = 1;
    return 0;
}
static Status withdraw(Handle h, ...) {
    installed = 0;
    assert(h == &loaded && published);
    published = 0;
    return 0;
}
static Status new_event(u32 type, u64 priority, void *callback, void *ctx, Handle *out) {
    *out = malloc(1);
    if (type == 0x80000200) {
        timer_id = *out;
        poller = (void (*)(Handle, void *))callback;
    }
    if (type == 0x201) exit_notify = (void (*)(Handle, void *))callback;
    events++;
    return 0;
}
static Status schedule(Handle h, u32 which, u64 us) {
    assert(h == timer_id && which == 1 && us == 50000);
    return 0;
}
static Status remove_event(Handle event) {
    assert(events > 0);
    if (event == timer_id) timer_id = NULL;
    events--;
    free(event);
    return 0;
}
static Status notify(Handle event) {
    assert(event == &signalled);
    signalled++;
    return 0;
}
static Boot mock_boot = {.alloc = allocate,
                         .free = release,
                         .raise = raise_tpl,
                         .restore = restore_tpl,
                         .locate = locate,
                         .protocol = protocol,
                         .open_protocol = open_device,
                         .close_protocol = close_device,
                         .handles = controllers,
                         .install = install,
                         .install_many = publish,
                         .uninstall_many = withdraw,
                         .event = new_event,
                         .timer = schedule,
                         .close = remove_event,
                         .signal = notify};
static void balanced(void) {
    if (chip.fault || events || allocations || claimed || published) show();
    assert(!chip.fault && !events && !allocations && !claimed && !published && !installed && tpl == 4);
    assert(chip.freed == chip.dma_maps && chip.unmaps == chip.dma_maps);
    assert(chip.config[4] == 2 && !chip.config[5] && rd(chip.config + 0x40) == 0x00928010 &&
           !chip.config[0x50]);
}
static void survey_ok(ScanToken *s) {
    if (s->token.status || chip.fault) show();
    assert(signalled == 1 && !s->token.status && !chip.fault);
    assert(chip.images == 2 + chip.reload && chip.chunks > 10 && chip.bytes > 200000 && chip.nvm == 5);
    assert(chip.antennas == 2 && chip.smart_fifo && g_hw_rev == 0x312 && g_hw_rf_id == 0x105110);
    assert(chip.country == 1);
    assert(chip.scans == 1 && chip.calibration == 2 && g_hw_ready && chip.paging == 1);
    assert(installed && g_nvm_nchan == 2 && !memcmp(mode.mac, sample_mac, 6));
    assert(!g_fwblob.done && s->result && s->result->count == 3);
    ServiceInfo *results = s->result->list;
    assert(results[0].service.auth && results[0].service.auth->suites[0].type == 2);
    assert(results[0].service.cipher->suites[0].type == 4 && results[0].quality == 86);
    assert(!results[1].service.auth && !results[1].service.cipher);
    assert(results[2].service.auth && results[2].service.auth->suites[0].type == 255);
}
static void exercise_link(int secure) {
    assert(mode.present && g_authorized && !nic.start(&nic));
    assert(!nic.init(&nic, 0, 0) && !nic.filters(&nic, 5, 0, 0, 0, NULL));
    u8 packet[64] = {0}, copy[64], incoming[64], buffer[128] = {0};
    memcpy(packet, chip.bssid, 6);
    memcpy(packet + 6, chip.mac, 6);
    packet[12] = 8;
    memcpy(incoming, packet, 64);
    memcpy(incoming, chip.mac, 6);
    memcpy(incoming + 6, chip.bssid, 6);
    // More than two full revolutions of the receive ring, with non-identity DMA.
    for (unsigned i = 1; i <= 560; i++) {
        w32(packet + 14, i);
        memcpy(copy, packet, 64);
        assert(!nic.transmit(&nic, 0, sizeof packet, packet, NULL, NULL, NULL));
        assert(!memcmp(copy, packet, 64));
        void *done = NULL;
        assert(!nic.status(&nic, NULL, &done) && done == packet);
        assert(!nic.status(&nic, NULL, &done) && !done);
        w32(incoming + 14, i);
        receive_ethernet(incoming, 64, secure, i + 1, 0, secure ? 0xa43 : 3);
        u64 bytes = 1, h = 0;
        u16 proto = 0;
        assert(nic.receive(&nic, NULL, &bytes, buffer, NULL, NULL, NULL) == TOO_SMALL && bytes == 64);
        assert(!nic.receive(&nic, &h, &bytes, buffer, NULL, NULL, &proto) && bytes == 64);
        assert(h == 14 && proto == 0x800 && !memcmp(buffer, incoming, 64));
        assert(nic.receive(&nic, NULL, &bytes, buffer, NULL, NULL, NULL) == NOT_READY);
        assert(!chip.fault);
    }
    u64 bytes = sizeof buffer;
    if (secure) {
        receive_ethernet(incoming, 64, 1, 561, 0, 0xa43);
        receive_ethernet(incoming, 64, 0, 0, 0, 3);
        receive_ethernet(incoming, 64, 1, 562, 0, 0xa03);
        assert(nic.receive(&nic, NULL, &bytes, buffer, NULL, NULL, NULL) == NOT_READY);
        memset(incoming, 255, 6);
        // Group data must use the installed key and its own replay counter.
        receive_ethernet(incoming, 64, 1, 1, 3, 0xa43);
        receive_ethernet(incoming, 64, 1, 1, 2, 0xa43);
        receive_ethernet(incoming, 64, 1, 1, 2, 0xa43);
        assert(!nic.receive(&nic, NULL, &bytes, buffer, NULL, NULL, NULL) && !memcmp(buffer, incoming, 64));
        assert(nic.receive(&nic, NULL, &bytes, buffer, NULL, NULL, NULL) == NOT_READY);
    }
    assert(!nic.shutdown(&nic) && !nic.stop(&nic));
}

static int stage;
static void check_reply(const u8 *frame, unsigned length, int protected) {
    const u8 *expected = stage == 0 ? station_second : stage == 1 ? station_fourth : station_group;
    unsigned n = stage == 0   ? sizeof station_second
                 : stage == 1 ? sizeof station_fourth
                              : sizeof station_group;
    assert(stage < 3 && protected == (stage == 2) && n == length);
    assert(!memcmp(expected, frame, n));
    ++stage;
}
static void authenticate(JoinToken *join) {
    assert(signalled == 1 && g_joined && !mode.present && !g_authorized && !g_ptk_on);
    chip.sent = check_reply;
    receive_ethernet(ap_first, sizeof ap_first, 0, 0, 0, 3);
    tick(10);
    if (stage != 1) show();
    assert(stage == 1 && !mode.present && !g_authorized && !chip.keys && signalled == 1);
    receive_ethernet(ap_third, sizeof ap_third, 0, 0, 0, 3);
    // Frames can share the same receive batch. A plaintext group exchange
    // queued before installation must not be reclassified as protected.
    receive_ethernet(ap_group, sizeof ap_group, 0, 0, 0, 3);
    tick(10);
    if (chip.no_key) {
        assert(join->token.status == DENIED && !g_authorized && !mode.present && !g_joined);
        return;
    }
    if (!g_authorized) show();
    assert(stage == 2 && !join->token.status && !join->result && g_authorized && mode.present &&
           chip.keys == 2 && g_ptk_on);
    receive_ethernet(ap_group, sizeof ap_group, 1, 1, 0, 0xa43);
    tick(10);
    assert(stage == 3 && chip.keys == 3 && mode.present && g_authorized);
    chip.sent = NULL;
}

static const char *testcase;
static int is(const char *scenario) {
    return !strcmp(testcase, scenario);
}

// A firmware notification arrives while the first INIT image is stopped.
// Neither the driver's own poller nor another client may steal this scan.
static void radio_callback(void) {
    u64 old = raise_tpl(8);
    assert(old == 4 && operation_pending() && !installed && claimed && published);
    assert(chip.radio_off && chip.images == 1 && chip.nvm == 5 && !chip.calibration);
    int writes = chip.writes;
    poller(timer_id, NULL);
    WirelessService ap = {.ssid = {4, "test"}};
    JoinOptions opts = {&ap, 5};
    JoinToken join = {.token = {&signalled, NOT_READY}, .options = &opts};
    ScanToken scan = {.token = {&signalled, NOT_READY}};
    WirelessToken leave = {&signalled, NOT_READY};
    assert(radio.scan(&radio, &scan) == NOT_READY);
    assert(radio.join(&radio, &join) == NOT_READY);
    assert(radio.leave(&radio, &leave) == NOT_READY);
    assert(supplicant.set(&supplicant, 4, &ap.ssid, sizeof ap.ssid) == NOT_READY);
    assert(loaded.unload(&loaded) == DENIED);
    assert(tpl == 8 && operation_pending() && !signalled && chip.writes == writes);
    chip.radio_off = 0;
    chip.reload = 1;
    restore_tpl(old);
}

// Model switch changes while interrupts are masked, without raising an IRQ.
static u32 radio_read(u32 value) {
    if (scan_tpl) assert(tpl == 8);
    if (chip.nvm < 5) return value;
    if (chip.images == 1 && chip.resets == 3 && chip.os_alive && chip.bar[3] == 128 &&
        (value & 0x04000004) == 0x04000000) {
        chip.idle_reads++;
        if (is("switch-acer")) assert(value == 0x04040000);
        if (chip.reload) assert(value == (chip.radio_off ? 0x04040000 : 0x0c040000));
        if (is("switch-flicker") && chip.idle_reads == 12) return value | 0x08000000u;
        if (is("switch-idle-bus")) return 0x5a5a5a5fu;
        if (chip.reload && chip.idle_reads == 12) chip.radio_off = 0;
    }
    if (is("switch-reclose") && chip.images == 2) chip.radio_off = 1;
    if (is("switch-restart") && chip.calibration) chip.radio_off = 1;
    if (is("switch-runtime") && chip.images == 2) chip.radio_off = 1;
    if (is("switch-float")) return 0xffffffffu;
    if (is("switch-asleep")) return 0xa5a5a5a5u;
    if (is("switch-sleep5a")) return 0x5a5a5a5au;
    if (is("switch-zero")) return 0;
    return chip.radio_off ? value & ~0x08000000u : value | 0x08000000u;
}

static int starts_with(Text prefix) {
    Text text = description();
    while (*prefix)
        if (*text++ != *prefix++) return 0;
    return 1;
}

static void extra_cases(ScanToken *s) {
    survey_ok(s);
    JoinOptions opts = {&s->result->list[1].service, 5};
    JoinToken join = {.token = {&signalled, NOT_READY}, .options = &opts};
    if (is("switch-idle")) {
        chip.radio_off = 1;
        assert(!radio.join(&radio, &join) && join.token.status == NOT_READY && !chip.auth);
        assert(starts_with(L"9560 radio blocked") && signalled == 2);
        ScanToken again = {.token = {&signalled, NOT_READY}};
        assert(!radio.scan(&radio, &again) && again.token.status == FAULT && signalled == 3);
        assert(!again.result && chip.scans == 1 && !chip.assoc && !chip.tx);
        chip.radio_off = 0;
        assert(!radio.scan(&radio, &again));
        tick(5);
        assert(again.result && !again.token.status && signalled == 4 && chip.scans == 2);
        assert(starts_with(L"Intel Wireless-AC 9560"));
        release(again.result);
        return;
    }
    if (is("policy")) {
        WirelessService *ap = &s->result->list[0].service;
        char invalid[] = "bad";
        u8 fake[32] = {0};
        u64 size = sizeof fake;
        assert(supplicant.get(&supplicant, 3, fake, &size) == UNSUPPORTED);
        assert(!supplicant.set(&supplicant, 4, &ap->ssid, sizeof(Ssid)));
        assert(supplicant.set(&supplicant, 3, invalid, sizeof invalid) == INVALID);
        opts.service = ap;
        assert(!radio.join(&radio, &join) && join.token.status == DENIED && !chip.auth);
        opts.service = &s->result->list[2].service;
        assert(!radio.join(&radio, &join) && join.token.status == UNSUPPORTED && !chip.auth);
        // Ambiguous or truncated advertisements cannot be treated as open.
        net_t candidate = g_net[0];
        candidate.sec = 0;
        assert(!ap_mode(&candidate));
        candidate.sec = 1;
        candidate.ielen--;
        assert(!ap_mode(&candidate));
        candidate = g_net[0];
        candidate.ie[candidate.ielen - 2] = 0xc0;
        assert(!ap_mode(&candidate));
        candidate = g_net[0];
        unsigned z = candidate.ielen;
        memcpy(candidate.ie + z, sample_rsn, sizeof sample_rsn);
        candidate.ielen = z + sizeof sample_rsn;
        assert(!ap_mode(&candidate));
        return;
    }
    if (is("stale")) {
        tick(31000);
        assert(!radio.join(&radio, &join) && join.token.status == NOT_FOUND && !chip.auth);
        return;
    }
    assert(!radio.join(&radio, &join) && mode.present && !join.token.status && signalled == 2);
    if (is("rescan")) {
        ScanToken again = {.token = {&signalled, NOT_READY}};
        assert(!radio.scan(&radio, &again));
        tick(5);
        assert(again.result && !again.token.status && again.result->count == 3 && chip.scans == 2);
        assert(again.result->list[1].quality == 50 && chip.assoc == 1 && mode.present);
        release(again.result);
        assert(!nic.start(&nic) && !nic.init(&nic, 0, 0) && loaded.unload(&loaded) == DENIED);
        assert(!nic.shutdown(&nic) && !nic.stop(&nic));
        WirelessToken end = {&signalled, NOT_READY};
        assert(!radio.leave(&radio, &end) && !mode.present);
        assert(!radio.join(&radio, &join) && mode.present && chip.assoc == 2 && chip.images == 2);
        assert(!radio.leave(&radio, &end) && !mode.present && chip.leaves == 2);
        return;
    }
    if (is("exit")) {
        assert(exit_notify);
        exit_notify(NULL, NULL);
        assert(!(chip.config[4] & 4) && !chip.unmaps);
        return;
    }
    if (is("linkloss")) {
        u8 deauth[26] = {0xc0};
        memcpy(deauth + 4, sample_mac, 6);
        memcpy(deauth + 10, open_ap, 6);
        memcpy(deauth + 16, open_ap, 6);
        deauth[24] = 3;
        mpdu(deauth, 24, 3, 6, 0, 0);
        tick(5);
        assert(mode.present);
        mpdu(deauth, 26, 3, 6, 0, 0);
    } else if (is("killed")) {
        chip.radio_off = 1;
        chip.bar[2] |= 128;
    } else if (is("ioerror"))
        chip.bad_read = 1;
    else {
        chip.changed = 1;
        u8 update[4] = {0};
        deliver(0xc9, 128, 0, update, 4, 0);
    }
    tick(5);
    assert(!mode.present && !g_authorized && !g_joined && !chip.leaves);
    if (is("regchange")) assert(chip.country == 2 && !iwl_channel_allowed(6));
}

int main(int argc, char **argv) {
    assert(argc == 3);
    testcase = argv[2];
    FILE *f = fopen(argv[1], "rb");
    assert(f && fread(firmware, 1, sizeof firmware, f) == FW_SIZE);
    fclose(f);
    System system = {.boot = &mock_boot};
    new_chip(&mock_boot);
    // ConnectController probes class bytes, then the entire PCI header.
    u8 header[64];
    assert(!model.config(&model, 0, 9, 3, header) && !memcmp(header, chip.config + 9, 3));
    assert(!model.config(&model, 2, 0, 16, header) && !memcmp(header, chip.config, sizeof header));
    assert(model.config(&model, 2, 252, 2, header) == INVALID);
    assert(model.config(&model, 1, 0, ~0ULL, header) == INVALID);
    loaded.device = &volume;
    if (is("subsystem")) chip.config[0x2e]++;
    if (is("revision")) chip.config[8]++;
    if (is("class")) chip.config[11]++;
    if (is("wrong")) chip.config[0]++;
    if (is("claimed")) chip.no_claim = 1;
    if (is("damaged")) firmware[4000] ^= 1;
    if (is("partial")) length--;
    if (is("trailing")) length++;
    if (is("missing")) missing = 1;
    Status init = efi_main(&loaded, &system);
    Status expected = is("wrong") || is("revision") || is("class") || is("subsystem") ? NOT_FOUND
                      : is("claimed")                                                 ? DENIED
                      : is("missing")                                                 ? ERROR(10)
                      : is("damaged") || is("partial") || is("trailing")              ? SECURITY
                                                                                      : 0;
    assert(init == expected && !chip.writes);
    if (init) {
        balanced();
        return 0;
    }
    assert(claimed && published && loaded.unload);
    chip.no_clock = is("clock");
    chip.no_access = is("no-access");
    chip.read_gp = radio_read;
    chip.reload = is("switch-settles") || is("switch-reclose");
    int callback = is("switch-callback"), masked = is("switch-callback-masked");
    int acer = is("switch-acer") || callback || masked;
    chip.radio_off = is("switch") || chip.reload || is("switch-flicker") || is("switch-alive") ||
                     is("switch-nvm") || is("switch-idle-bus") || acer;
    if (acer || chip.reload) chip.bar[0x24 / 4] = 0x40000;
    chip.deny = is("owner-start")      ? DENY_FIRST
                : is("owner-probe")    ? DENY_PROBE
                : is("owner-start-hw") ? DENY_START_HW
                : is("owner-reset")    ? DENY_RESET
                : is("owner-fw")       ? DENY_FW
                : is("owner-stop")     ? DENY_STOP
                                       : DENY_NONE;
    chip.protected_hpm = is("protected-hpm");
    chip.bad_rf_id = is("bad-rfid");
    chip.dma_stuck = is("dma-stuck");
    if (is("ant-mask")) chip.antenna_mask = 0x21;
    if (is("ant-default")) chip.antenna_mask = 0;
    if (is("ant-no-rx")) chip.antenna_mask = 0x43;
    if (is("ant-no-tx")) chip.antenna_mask = 0x34;
    chip.no_alive = is("alive") || is("switch-alive");
    chip.short_dma = is("shortdma");
    chip.wrong_dma = is("highdma");
    chip.no_nvm = is("nvm") || is("switch-nvm");
    chip.no_memory = is("memory");
    chip.no_channel = is("channel");
    chip.invalid_nvm = is("invalid");
    chip.no_mac = is("mac");
    chip.bad_profile = is("profile");
    chip.changed = is("restricted");
    chip.bad_read = is("bar") || is("wake-failure");
    chip.no_scan = is("timeout");
    chip.reject = is("reject");
    if (is("msi") || is("wake-msi")) chip.config[0xd2] |= 1;
    if (is("asleep")) chip.config[0xcc] = 3;
    if (is("wake") || is("wake-failure") || is("wake-stuck") || is("pme") || is("wake-msi")) {
        w16(chip.config + 0xcc, is("pme") ? 0x810b : 0x800b);
        chip.stuck_power = is("wake-stuck");
    }
    if (is("loop")) chip.config[0xd1] = 0xd0;
    ScanOptions query = {.count = is("hidden")};
    ScanToken s = {.token = {&signalled, NOT_READY}, .options = &query};
    if (callback || masked) {
        scan_tpl = masked ? 8 : 4;
        raise_tpl(scan_tpl);
    }
    assert(!radio.scan(&radio, &s));
    if (scan_tpl) {
        assert(tpl == scan_tpl && chip.reload == callback);
        scan_tpl = 0;
        restore_tpl(4);
    }
    if (!signalled) {
        assert(radio.scan(&radio, &s) == NOT_READY && loaded.unload(&loaded) == DENIED);
        tick(chip.no_scan ? 12500 : 5);
    }
    assert(signalled == 1);
    int secure = is("protected") || is("keyfail") || is("noauth");
    if (is("restricted")) {
        assert(!s.token.status && !chip.fault && s.result && s.result->count == 1);
        assert(!iwl_channel_allowed(6) && !iwl_channel_allowed(13) && iwl_channel_allowed(36));
        assert(s.result->list[0].service.ssid.size == 3 &&
               !memcmp(s.result->list[0].service.ssid.raw, "SAE", 3));
        release(s.result);
    } else if (is("linkloss") || is("policy") || is("rescan") || is("regchange") || is("stale") ||
               is("exit") || is("killed") || is("ioerror") || is("switch-idle")) {
        extra_cases(&s);
        release(s.result);
    } else if (is("open") || is("wake") || is("reject") || secure || is("nostop") || is("unmap") ||
               is("switch-settles") || callback || is("ant-mask") || is("ant-default")) {
        survey_ok(&s);
        if (chip.reload) assert(chip.idle_reads >= 13 && chip.images == 3);
        JoinOptions opts = {&s.result->list[!secure].service, 5};
        if (secure) {
            char pass[] = "test-token!";
            assert(!supplicant.set(&supplicant, 4, &opts.service->ssid, sizeof(Ssid)));
            assert(!supplicant.set(&supplicant, 3, pass, sizeof pass));
            memset(pass, 0, sizeof pass);
            chip.no_key = is("keyfail");
        }
        JoinToken join = {.token = {&signalled, NOT_READY}, .options = &opts};
        assert(!radio.join(&radio, &join));
        if (is("noauth"))
            tick(5100);
        else if (secure)
            authenticate(&join);
        else
            tick(10);
        if (!chip.reject && !chip.no_key && !is("noauth") && join.token.status) show();
        assert(signalled == 2);
        if (is("noauth"))
            assert(!mode.present && join.token.status == TIMEOUT && !g_joined);
        else if (chip.no_key)
            assert(!mode.present && join.token.status == DENIED && !g_joined);
        else if (chip.reject)
            assert(!mode.present && join.result == 1 && !chip.assoc);
        else {
            assert(!join.token.status && !join.result && mode.present && chip.auth && chip.assoc);
            exercise_link(secure);
            WirelessToken end = {&signalled, NOT_READY};
            assert(!radio.leave(&radio, &end) && !mode.present && chip.leaves && signalled == 3);
        }
        release(s.result);
        if (is("nostop") || is("unmap")) {
            chip.no_stop = is("nostop");
            chip.no_unmap = is("unmap");
            assert(loaded.unload(&loaded) == FAULT && !chip.freed);
            chip.no_stop = chip.no_unmap = 0;
        }
    } else {
        if (!s.token.status) show();
        assert(s.token.status && !s.result && !mode.present);
        if (is("msi") || is("hidden") || is("asleep")) assert(!chip.chunks);
        if (chip.no_clock || chip.no_access)
            assert(!chip.images && !chip.resets && !(chip.bar[0x24 / 4] & 12) && starts_with(L"9560 06 "));
        if (chip.deny || chip.bad_rf_id || chip.protected_hpm || chip.dma_stuck) {
            assert(s.token.status == FAULT && !chip.scans && !chip.tx && !chip.hpm_writes);
            assert(chip.images == (chip.deny == DENY_STOP || chip.dma_stuck));
            if (chip.deny) assert(chip.refused);
            if (chip.deny == DENY_FIRST || chip.deny == DENY_PROBE || chip.deny == DENY_START_HW) {
                assert(chip.rf_id_read == (chip.deny != DENY_FIRST));
                assert(chip.os_alive == (chip.deny == DENY_FIRST ? 0 : chip.deny == DENY_PROBE ? 1 : 2));
                assert(starts_with(chip.deny == DENY_START_HW ? L"9560 07 " : L"9560 06 "));
                assert(!chip.resets && !chip.hpm_reads && !chip.chunks && !chip.apm);
                assert(!(chip.config[4] & 4) && chip.dma_maps && chip.freed == chip.dma_maps);
            }
            if (chip.protected_hpm) assert(!chip.resets && starts_with(L"9560 07 00001000 cannot clear"));
            if (chip.bad_rf_id) assert(!chip.resets && starts_with(L"9560 06 5A5A5A50 RF ID"));
            if (chip.dma_stuck) assert(starts_with(L"9560 20 00000200 DMA stop"));
        }
        if (is("ant-no-rx") || is("ant-no-tx"))
            assert(s.token.status == FAULT && !chip.antennas && !chip.calibration && !chip.scans);
        int before_phy = is("switch") || is("switch-flicker") || acer || is("switch-reclose");
        if (before_phy || is("switch-restart") || is("switch-runtime")) {
            if (s.token.status != NO_MEDIA) show();
            assert(s.token.status == NO_MEDIA && !installed && !claimed && !g_hw_ready);
            assert(chip.images == (is("switch-runtime") || is("switch-reclose") ? 2 : 1) && chip.nvm == 5);
            assert(chip.calibration == !before_phy && !chip.scans && !chip.auth && !chip.tx);
            assert(chip.freed == chip.dma_maps && !(chip.config[4] & 4));
            assert(chip.departures == 1 && chip.bar[3] == 0);
            if (before_phy && !chip.reload) assert(chip.idle_reads == 301 + is("switch-flicker"));
            assert(starts_with(
                is("switch-reclose") ? L"9560 14 04040005 radio blocked"
                : acer       ? L"9560 13 04040000 radio blocked after probe rev 0312 CRF 00002816 RF 00105110"
                : before_phy ? L"9560 13 04000000 radio blocked after probe"
                : is("switch-restart") ? L"9560 20 04000005 radio blocked"
                                       : L"9560 21 04000005 radio blocked"));
        }
        if (is("switch-float") || is("switch-asleep") || is("switch-zero") || is("switch-sleep5a") ||
            is("switch-idle-bus")) {
            assert(s.token.status == FAULT && chip.images == 1 && !chip.calibration && !chip.scans);
            assert(starts_with(is("switch-float")      ? L"9560 10 FFFFFFFF cannot read radio"
                               : is("switch-asleep")   ? L"9560 10 A5A5A5A5 cannot read radio"
                               : is("switch-sleep5a")  ? L"9560 10 5A5A5A5A cannot read radio"
                               : is("switch-idle-bus") ? L"9560 13 5A5A5A5F cannot read radio"
                                                       : L"9560 10 00000000 cannot read radio"));
        }
        if (is("switch-alive")) assert(s.token.status == FAULT && starts_with(L"9560 08 "));
        if (is("switch-nvm")) assert(s.token.status == FAULT && starts_with(L"9560 10 "));
        if (is("timeout")) assert(s.token.status == TIMEOUT);
        assert(!chip.auth && !chip.keys);
    }
    if (chip.fault) show();
    assert(!loaded.unload(&loaded));
    if (is("wake") || is("wake-failure") || is("wake-stuck") || is("pme") || is("wake-msi")) {
        assert(chip.config[0xcc] == 11 && chip.config[0xcd] == (is("pme") ? 0x81 : 0x80));
        assert(chip.power_writes == (is("pme") || is("wake-msi") ? 0 : 2));
        if (!is("wake")) assert(!chip.chunks);
    }
    balanced();
    return 0;
}
