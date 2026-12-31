/* SPDX-License-Identifier: GPL-2.0-only */
// The same Intel transport, station, RSN supplicant and SNP data path as the
// EFI driver. After handoff we own the tokens and pump all of them here.
#include "station.h"

Station station;
static struct {
    int submitted, done, stack, random_failed, rescan;
    u32 scanned, last_check;
    ScanToken scan;
    JoinToken join;
    JoinOptions options;
    WirelessService service;
    Suites auth, cipher;
} op;

static void change(Phase next, Text text) {
#if !IWM_HEADLESS
    station.redraw = 1;
    station.message = text;
#endif
    station.phase = next;
    station.since = dd_ms();
}

static void forget(void) {
    wipe(&station.target, sizeof station.target);
    station.length = 0;
}
static void stop_ip(void) {
    // Let DHCP release a lease while the controlled port is still open.
    // On a fault or radio loss, failure() suppresses transmissions first.
    vf_net_stop();
    op.stack = 0;
    if (mode.state == 2) nic.shutdown(&nic);
    if (mode.state == 1) nic.stop(&nic);
    wipe(&station.address, sizeof station.address);
    station.has_ip = station.no_dhcp = 0;
}

static void failure(Text reason, int retry) {
    op.stack = 0;
    stop_ip();
    disconnect_station();
    forget();
    station.retry = !IWM_HEADLESS && retry && g_hw_ready && !operation_pending() && !io_fault() &&
                    !hw_fw_dead() && !pool_fault();
    if (!station.retry) {
        if (release_device()) report(L"9560 PCI stop failed");
        drop_firmware();
    }
    change(FAILURE, reason);
}

static void search(void) {
    op.done = op.submitted = op.rescan = 0;
    station.count = station.selected = 0;
    station.retry = 0;
    change(SEARCH, NULL);
}

// No firmware NIC or timer is involved. sta_tx copies the frame and the
// local SNP implementation immediately returns this exact pointer.
int vf_net_send(const unsigned char *frame, unsigned bytes) {
    void *sent = NULL;
    if (!op.stack || op.random_failed || !mode.present || !g_authorized || io_fault() ||
        nic.transmit(&nic, 0, bytes, (void *)frame, NULL, NULL, NULL))
        return 0;
    return !nic.status(&nic, NULL, &sent) && sent == frame;
}
unsigned vf_net_random(void) {
    // lwIP retries until it finds an unused DNS port >=1024 and a fresh
    // transaction ID. Even a stuck RNG must let our event loop regain
    // control. On failure vf_net_send drops all traffic and poll_ip stops
    // the link. This counter is never used by the supplicant or TLS.
    static u32 sequence;
    u32 value = 0;
    if (!entropy((u8 *)&value, sizeof value)) op.random_failed = 1;
    return value + (sequence += 0x9e3779b9u);
}
static int start_ip(void) {
    if (!mode.present || !g_authorized || nic.start(&nic) || nic.init(&nic, 0, 0) ||
        nic.filters(&nic, 1 | 4 | 16, 0, 0, 0, NULL))
        return 0;
    vf_net_tick(dd_ms());
    op.stack = 1;
    NetOptions options = {.dhcp = 1};
    return vf_net_begin(mode.mac, mode.mtu, &options) && !op.random_failed;
}
static void poll_ip(void) {
    for (int i = 0; i < 16; ++i) {
        u8 data[FRAME_SIZE];
        u64 n = sizeof data;
        Status s = nic.receive(&nic, NULL, &n, data, NULL, NULL, NULL);
        if (s == NOT_READY) break;
        if (s || n > sizeof data) {
            failure(L"Réception interrompue", 1);
            return;
        }
        vf_net_input(data, (unsigned)n);
    }
    u32 now = dd_ms();
    vf_net_tick(now);
    if (op.random_failed || !mode.present || !g_authorized) {
        failure(op.random_failed ? L"Générateur aléatoire indisponible" : L"Connexion perdue",
                !op.random_failed);
        return;
    }
    NetAddress addr;
    int online = vf_net_address(&addr);
    int no_dhcp = !addr.ip[0] && (u32)(now - station.since) >= 30000;
    if (no_dhcp != station.no_dhcp || online != station.has_ip ||
        !fmemeq(&addr, &station.address, sizeof addr)) {
        station.address = addr;
        station.redraw = 1;
        station.has_ip = online;
        station.no_dhcp = no_dhcp;
    }
}

static int match(const Network *ap, const WirelessProfile *profile) {
    return ap->kind == profile->mode && same_ssid(&ap->ssid, &profile->ssid);
}
static void collect(const ScanResult *scan) {
    // Group beacons by exact SSID bytes AND security. Never downgrade a
    // requested WPA2 profile to an open network with the same name.
    for (unsigned i = 0; i < scan->count && i < NET_MAX; ++i) {
        const ServiceInfo *r = scan->list + i;
        Ssid id = r->service.ssid;
        u16 name[33];
        if (!ssid_display(name, &id)) continue;
        int modes = wifi_modes(&r->service);
        int kind = modes & (1 << WIFI_PSK) ? WIFI_PSK : modes == (1 << WIFI_OPEN) ? WIFI_OPEN : 0;
        int pos = 0;
        while (pos < station.count &&
               (station.list[pos].kind != kind || !same_ssid(&station.list[pos].ssid, &id)))
            pos++;
        if (pos == station.count)
            station.count++;
        else if (station.list[pos].quality >= r->quality)
            continue;
        station.list[pos] = (Network){id, kind, r->quality};
        while (pos && station.list[pos].quality > station.list[pos - 1].quality) {
            Network tmp = station.list[pos];
            station.list[pos] = station.list[pos - 1];
            station.list[--pos] = tmp;
        }
    }
}

static void begin_join(void) {
    op.submitted = op.done = 0;
    change(ASSOCIATING, NULL);
}
static void scan_tick(void) {
    if (!op.submitted) {
        op.scan = (ScanToken){.token = {&op.done, NOT_READY}};
        op.submitted = 1;
        if (radio.scan(&radio, &op.scan)) {
            failure(L"Impossible de démarrer la recherche", 0);
            return;
        }
    }
    if (!op.done) return;
    if (op.scan.token.status || !op.scan.result) {
        failure(L"Recherche interrompue", g_scan_done == SCAN_ABORTED);
        return;
    }
    collect(op.scan.result);
    discard(op.scan.result);
    op.scan.result = NULL;
    op.scanned = dd_ms();
    if (station.target.ssid.size) {
        for (int i = 0; i < station.count; ++i) {
            if (!match(&station.list[i], &station.target)) continue;
            station.selected = i;
            begin_join();
            return;
        }
    }
#if IWM_HEADLESS
    // There is no network picker. Release the radio and the rejected
    // credentials instead of keeping a scan alive indefinitely.
    failure(NULL, 0);
#else
    int configured = station.target.ssid.size;
    forget();
    change(CHOOSE, configured ? L"Réseau ou sécurité du profil introuvable. Mot de passe effacé." : NULL);
#endif
}

static Status submit_join(void) {
    WirelessProfile *p = &station.target;
    op.service = (WirelessService){.ssid = p->ssid};
    if (!p->ssid.size || p->hidden || !wifi_password_valid(p) ||
        (p->mode != WIFI_OPEN && p->mode != WIFI_PSK))
        return INVALID;
    if (supplicant.set(&supplicant, 4, &p->ssid, sizeof p->ssid)) return DENIED;
    if (p->mode == WIFI_PSK) {
        u64 size = sizeof op.auth;
        if (supplicant.get(&supplicant, 12, &op.auth, &size) ||
            supplicant.get(&supplicant, 14, &op.cipher, &size) ||
            supplicant.set(&supplicant, 3, p->password, strlen((char *)p->password) + 1))
            return DENIED;
        op.service.auth = &op.auth;
        op.service.cipher = &op.cipher;
    }
    op.options = (JoinOptions){&op.service, 18};
    op.join = (JoinToken){.token = {&op.done, NOT_READY}, .options = &op.options};
    return radio.join(&radio, &op.join);
}
static void join_tick(void) {
    if (!op.submitted) {
        op.submitted = 1;
        Status s = submit_join();
        wipe(station.target.password, sizeof station.target.password);
        station.length = 0;
        if (s) {
            failure(L"Profil refusé", 1);
            return;
        }
    }
    if (!op.done) return;
    if (op.rescan) {
        disconnect_station();
        forget();
        search();
        return;
    }
    if (op.join.token.status || op.join.result || !g_joined || !g_authorized || !mode.present) {
        failure(L"Connexion refusée ou interrompue", 1);
        return;
    }
    if (!start_ip()) {
        failure(L"Initialisation IP impossible", 1);
        return;
    }
    change(CONNECTED, NULL);
}

#if !IWM_HEADLESS
static void choose(int key) {
    if (!station.count) return;
    int i = station.selected;
    if (key == DOWN)
        i = (i + 1) % station.count;
    else if (key == UP)
        i = (i + station.count - 1) % station.count;
    else if (key == PAGE_DOWN)
        i = i + ROWS < station.count ? i + ROWS : station.count - 1;
    else if (key == PAGE_UP)
        i = i >= ROWS ? i - ROWS : 0;
    else if (key == 13) {
        Network *ap = &station.list[i];
        if (!ap->kind) {
            station.message = L"Sécurité incompatible. Choisis un autre réseau.";
            station.redraw = 1;
            return;
        }
        forget();
        station.target.ssid = ap->ssid;
        station.target.mode = ap->kind;
        change(CONFIRM, NULL);
        return;
    } else
        return;
    station.selected = i;
    station.message = NULL;
    station.redraw = 1;
}

static void input(int key) {
    WirelessProfile *p = &station.target;
    if (key == 27) {
        forget();
        change(CHOOSE, NULL);
        return;
    }
    if (!key) return;
    station.redraw = 1;
    station.message = NULL;
    if (key == 13) {
        if (!wifi_password_valid(p))
            station.message = L"Il faut entre 8 et 63 caractères ASCII.";
        else if ((u32)(dd_ms() - op.scanned) >= 15000)
            search();
        else
            begin_join();
    } else if (p->mode == WIFI_PSK) {
        if (key == LAYOUT)
            station.fr = !station.fr;
        else if (key == 8 && station.length)
            p->password[--station.length] = 0;
        else if (key >= 32 && key <= 126) {
            if (station.length < 63)
                p->password[station.length++] = (u8)key;
            else
                station.message = L"Limite de 63 caractères.";
        } else if (key == INVALID_CHAR)
            station.message = L"Touche ignorée. Caractères ASCII uniquement.";
    }
}

#endif
void station_start(void) {
    station.fr = 1;
    op.last_check = station.activity = dd_ms();
    search();
}
void station_tick(int key) {
    u32 now = dd_ms();
    if (key) station.activity = now;
    if (key == EXIT_KEY || (u32)(now - station.activity) >= IDLE_MS) {
        change(TURN_OFF, NULL);
        return;
    }
    if (station.phase == FAILURE && !station.retry) return;
    if (pool_fault()) {
        failure(L"Erreur de mémoire interne", 0);
        return;
    }
    if (g_hw_ready) {
        if ((u32)(now - op.last_check) >= 10) {
            op.last_check = now;
            if (check_radio()) {
                failure(L"Radio indisponible", 0);
                return;
            }
        }
        if (!operation_pending() && !g_joined) hw_service();
        service();
        if (hw_fw_dead() || io_fault()) {
            failure(L"Arrêt du contrôleur Intel", 0);
            return;
        }
    }
#if !IWM_HEADLESS
    if (key == RESCAN && station.phase == SEARCH) {
        // Keep the in-flight scan token, but never join the stored profile.
        forget();
    }
    if (key == RESCAN && station.phase == ASSOCIATING) {
        // The driver owns the join token until completion. Do not start
        // DHCP or another scan while it still references the caller.
        forget();
        if (op.submitted)
            op.rescan = 1;
        else
            search();
        return;
    }
    if (key == RESCAN &&
        (station.phase == CHOOSE || station.phase == CONNECTED || station.phase == FAILURE)) {
        stop_ip();
        disconnect_station();
        forget();
        search();
        return;
    }
#endif
    switch (station.phase) {
    case SEARCH:
        scan_tick();
        break;
#if !IWM_HEADLESS
    case CHOOSE:
        choose(key);
        break;
    case CONFIRM:
        input(key);
        break;
#endif
    case ASSOCIATING:
        join_tick();
        break;
    case CONNECTED:
        poll_ip();
        break;
    default:
        break;
    }
}
void station_close(void) {
    stop_ip();
    disconnect_station();
    release_device();
    drop_firmware();
    forget();
    pool_clear();
}
