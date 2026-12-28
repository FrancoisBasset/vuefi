/* SPDX-License-Identifier: GPL-2.0-only */
#include "driver.h"

/* There is one association, one outstanding operation, and one owner. Tokens
 * and their events belong to the caller. The timer never calls application
 * code directly. Entry points mask timer notifications at TPL_CALLBACK
 * except while the probe is parked with the device stopped. */
static struct {
    Ssid ssid;
    char passphrase[64];
} profile;
static const Suites psk = {1, {{{0, 15, 172}, 2}}}, ccmp = {1, {{{0, 15, 172}, 4}}};
static ScanToken *survey;
static JoinToken *joining;
static u64 activation_tpl;
static u32 started, timeout;
static int abandoned;

// Firmware notifications at TPL_CALLBACK cannot run while Scan holds
// that same TPL. Yield only in the stopped phase, never during DMA or
// with a caller already at TPL_CALLBACK. Keep the operation reserved.
void dd_parked_sleep(USHORT ms) {
    if (activation_tpl != 4) {
        dd_msleep(ms);
        return;
    }
    station_leave(activation_tpl);
    dd_msleep(ms);
    station_enter();
}

static Status unavailable_build(Supplicant *s, u8 *request, u64 n, u8 *out, u64 *len) {
    return UNSUPPORTED;
}
static Status unavailable_process(Supplicant *s, void **parts, u32 *count, u32 mode) {
    return UNSUPPORTED;
}

static Status set_data(Supplicant *s, u32 field, void *data, u64 n) {
    if (s != &supplicant || !data || !n) return INVALID;
    if (operation_pending() || g_joined) return NOT_READY;
    if (field == 4) {
        wipe(&profile, sizeof profile);
        Ssid *name = data;
        if (n != sizeof *name || !name->size || name->size > 32) return INVALID;
        profile.ssid = *name;
        return 0;
    }
    if (field != 3) return UNSUPPORTED;
    const u8 *p = data;
    wipe(profile.passphrase, sizeof profile.passphrase);
    if (!profile.ssid.size || n < 9 || n > sizeof profile.passphrase || p[n - 1]) return INVALID;
    for (u64 i = 0; i < n - 1; ++i)
        if (p[i] < 32 || p[i] > 126) return INVALID;
    fmemcpy(profile.passphrase, p, n);
    return 0;
}

static Status get_data(Supplicant *s, u32 field, void *data, u64 *n) {
    if (s != &supplicant || !n || (!data && *n)) return INVALID;
    if (field != 12 && field != 14) return UNSUPPORTED;
    u64 size = *n;
    *n = sizeof(Suites);
    if (size < *n) return TOO_SMALL;
    fmemcpy(data, field == 12 ? &psk : &ccmp, *n);
    return 0;
}
Supplicant supplicant = {unavailable_build, unavailable_process, set_data, get_data};

static int permitted(const net_t *ap) {
    if (!ap->len || ap->len > 32 || (ap->bssid[0] & 1)) return 0;
    return iwl_channel_allowed(ap->ch);
}

static Status complete(WirelessToken *t, Status status) {
    t->status = status;
    return station_signal(t->event);
}

static Status results(ScanToken *t) {
    // All suites live in the returned allocation. A single FreePool releases it.
    size_t slots = g_nnet ? g_nnet : 1;
    size_t bytes = offsetof(ScanResult, list) + slots * sizeof(ServiceInfo);
    ScanResult *scan = pool(bytes + 3 * sizeof(Suites));
    if (!scan) return NO_MEMORY;
    fmemset(scan, 0, bytes + 3 * sizeof(Suites));
    Suites *types = (Suites *)((u8 *)scan + bytes);
    types[0] = psk;
    types[1] = ccmp;
    types[2] = (Suites){1, {{{255, 255, 255}, 255}}};
    for (int i = 0; i < g_nnet; ++i) {
        net_t *ap = g_net + i;
        if (!permitted(ap)) continue;
        int kind = ap_mode(ap);
        ServiceInfo *r = &scan->list[scan->count++];
        r->quality = ap->rssi <= -100 ? 0 : ap->rssi >= -50 ? 100 : (ap->rssi + 100) * 2;
        r->service.ssid.size = ap->len;
        fmemcpy(r->service.ssid.raw, ap->ssid, ap->len);
        if (kind == WPA2) {
            r->service.auth = &types[0];
            r->service.cipher = &types[1];
        } else if (kind != OPEN) {
            // An unsupported or malformed RSN element must never look open.
            r->service.auth = r->service.cipher = &types[2];
        }
    }
    t->result = scan;
    return 0;
}

static Status scan(WifiProtocol *w, ScanToken *t) {
    if (w != &radio || !t || !t->token.event) return INVALID;
    if (operation_pending()) return NOT_READY;
    u64 tpl = station_enter();
    t->result = NULL;
    Status s;
    if (t->options && t->options->count) {
        report(L"9560 needs a visible SSID");
        s = UNSUPPORTED;
    } else if (abandoned) {
        report(L"9560 restart after scan timeout");
        s = TIMEOUT;
    } else {
        activation_tpl = tpl;
        s = activate();
        activation_tpl = 0;
        if (!s) s = publish_snp();
        if (!s) {
            reset_error();
            if (!g_joined) sta_scan_clear();
            if (hw_scan()) {
                report(L"9560 scan request failed");
                s = FAULT;
            } else {
                started = dd_ms();
                survey = t;
            }
        }
    }
    if (s) s = complete(&t->token, s);
    station_leave(tpl);
    return s;
}

static net_t *select_ap(const Ssid *name, int kind) {
    net_t *best = NULL;
    for (int i = 0; i < g_nnet; ++i) {
        net_t *ap = &g_net[i];
        if (!permitted(ap) || ap->len != name->size || !fmemeq(ap->ssid, name->raw, ap->len) ||
            ap_mode(ap) != kind || (u32)(dd_ms() - ap->seen) > 30000)
            continue;
        if (!best || ap->rssi > best->rssi) best = ap;
    }
    return best;
}

static Status associate(WirelessService *target) {
    if (abandoned || check_radio()) return NOT_READY;
    if (iwl_country_update()) return FAULT;
    const Ssid *name = &target->ssid;
    if (target->bss || !name->size || name->size > 32) return INVALID;
    int kind = OPEN;
    if (target->auth || target->cipher) {
        if (!target->auth || !target->cipher || !fmemeq(target->auth, &psk, sizeof psk) ||
            !fmemeq(target->cipher, &ccmp, sizeof ccmp))
            return UNSUPPORTED;
        if (!profile.passphrase[0] || profile.ssid.size != name->size ||
            !fmemeq(profile.ssid.raw, name->raw, name->size))
            return DENIED;
        kind = WPA2;
    } else if (profile.passphrase[0])
        return DENIED;
    net_t *ap = select_ap(name, kind);
    if (!ap) {
        report(L"9560 scan again before joining");
        return NOT_FOUND;
    }
    if (kind == WPA2) {
        u8 probe[16];
        if (!entropy(probe, sizeof probe)) {
            report(L"9560 needs EFI RNG or RDRAND");
            return SECURITY;
        }
        wipe(probe, sizeof probe);
        if (rsn_begin(ap, profile.passphrase)) {
            report(L"9560 cannot prepare WPA2");
            return FAULT;
        }
    }
    wipe(&profile, sizeof profile);
    sta_set_want((u8 *)ap->ssid, ap->len, kind == OPEN);
    if (sta_join(ap->bssid, 0)) {
        dd_err("association", g_jfail);
        return (g_jfail == 3 || g_jfail == 5) ? DENIED : (g_jfail == 2 || g_jfail == 4) ? TIMEOUT : FAULT;
    }
    return 0;
}

static void finish_join(Status s) {
    JoinToken *t = joining;
    joining = NULL;
    if (s) disconnect_station();
    t->result = s == 0 ? 0 : s == DENIED ? 1 : s == TIMEOUT ? 3 : 2;
    mode.present = !s;
    complete(&t->token, s);
}

static Status join(WifiProtocol *w, JoinToken *t) {
    if (w != &radio || !t || !t->token.event || !t->options || !t->options->service) return INVALID;
    if (operation_pending() || g_joined) return NOT_READY;
    u64 tpl = station_enter();
    joining = t;
    reset_error();
    u32 seconds = t->options->seconds;
    timeout = seconds && seconds < 30 ? seconds * 1000 : 30000;
    started = g_hw_ready ? dd_ms() : 0;
    Status s = associate(t->options->service);
    wipe(&profile, sizeof profile);
    if (s || g_authorized) finish_join(s);
    station_leave(tpl);
    return 0;
}

void disconnect_station(void) {
    mode.present = 0;
    wipe(&profile, sizeof profile);
    rsn_end();
    if (g_joined && !io_fault() && !hw_fw_dead())
        sta_leave();
    else
        sta_clear_keys();
    clear_packets();
}
static Status leave(WifiProtocol *w, WirelessToken *t) {
    if (w != &radio || !t || !t->event) return INVALID;
    if (operation_pending()) return NOT_READY;
    u64 tpl = station_enter();
    disconnect_station();
    Status s = complete(t, 0);
    station_leave(tpl);
    return s;
}
WifiProtocol radio = {scan, join, leave};

int operation_pending(void) {
    return activation_tpl || survey || joining;
}

void service(void) {
    if (activation_tpl || !g_hw_ready || g_hw_failed || (!survey && !joining && !g_joined)) return;
    if (!io_fault()) hw_service();
    int dead = io_fault() || hw_fw_dead();
    if (!dead && (g_joined || (survey && g_scan_done == SCAN_FINISHED)) && iwl_country_update()) dead = 1;
    if (!dead && g_joined && !iwl_channel_allowed(g_jch)) {
        report(L"9560 channel no longer allowed");
        sta_lost();
    }
    if (!dead && g_joined) {
        sta_poll();
        if (g_joined) rs_tick();
    }
    if (survey && (dead || g_scan_done || (u32)(dd_ms() - started) > 12000)) {
        ScanToken *t = survey;
        survey = NULL;
        Status s;
        if (dead)
            s = FAULT;
        else if (!g_scan_done) {
            hw_scan_cancel();
            abandoned = 1;
            report(L"9560 scan timed out");
            s = TIMEOUT;
        } else if (g_scan_done != SCAN_FINISHED) {
            if (g_scan_done == SCAN_ABORTED) report(L"9560 scan aborted by firmware");
            sta_scan_clear();
            s = FAULT;
        } else
            s = results(t);
        complete(&t->token, s);
    }
    if (!joining && !mode.present) return;
    if (dead || !g_joined || rsn_service()) {
        report(dead        ? L"9560 radio stopped"
               : !g_joined ? L"9560 lost link"
                           : L"9560 WPA2 negotiation failed");
        if (joining)
            finish_join(dead ? FAULT : DENIED);
        else
            disconnect_station();
    } else if (joining) {
        if (g_authorized)
            finish_join(0);
        else if ((u32)(dd_ms() - started) >= timeout) {
            report(L"9560 WPA2 timed out");
            finish_join(TIMEOUT);
        }
    }
}
