#pragma once
#include "utf.h"

typedef struct {
    u16 ssid[33];
    Text security;
    int signal, secure, supported, mode;
} WifiEntry;
static WifiEntry wifi_list[32];
static int wifi_count, wifi_available, wifi_scanning, wifi_signal;
static Text wifi_error = L"", wifi_security = L"", wifi_driver = L"";
static u16 wifi_ssid[33];
static void network_disconnect(void);
static void network_connect(void);
static void network_failed(Text error);

#ifdef PREVIEW
static void network_scan(void) {
    wifi_error = L"Use the EFI application to scan for Wi-Fi";
    net.pending |= NET_SCAN;
}
static void network_join(int index, u16 *password) {
    net_clear(password, TEXT_CAP * sizeof(u16));
    network_scan();
}
#else
#include "wlan.h"
#if NET_INTEL9560
#include "intel9560.h"
#define WIFI_REASON(fallback) intel_detail(fallback)
#else
#define WIFI_REASON(fallback) (fallback)
#endif

enum { WLAN_IDLE, WLAN_SURVEY, WLAN_ASSOCIATE, WLAN_LEAVE };
static struct {
    WifiProtocol *driver;
    Handle controller;
    ServiceBinding *binding;
    Handle child;
    Supplicant *supplicant;
    Ssid names[COUNT(wifi_list)];
    int modes[COUNT(wifi_list)];
    WirelessProfile profile;
    WirelessService association;
    Suites auth, cipher;
    ScanOptions query;
    ScanToken survey;
    JoinOptions request;
    JoinToken join;
    WirelessToken leave;
    int active, phase, join_after_scan, manual, ready, cancelled, failed, rejected, age, signal;
#if NET_INTEL9560
    int scan_age;
#endif
    volatile int done;
} radio;

// Handle notifications only at application priority, from network_step.
// None of the callbacks run component code or enter the TCP/IP stack.
static void wifi_complete(Handle event, void *context) {
    *(volatile int *)context = 1;
}
static int wifi_event(WirelessToken *t, int phase) {
    radio.done = 0;
    radio.age = 0;
    t->status = 0x8000000000000006ULL;
    if (bs->event(0x200, 8, wifi_complete, (void *)&radio.done, &t->event)) return 0;
    radio.phase = phase;
    return 1;
}
static void wifi_finish(WirelessToken *t) {
    if (t->event) bs->close(t->event);
    t->event = 0;
    radio.phase = WLAN_IDLE;
}
static void wifi_release_supplicant(void) {
    if (radio.child && radio.binding) radio.binding->destroy(radio.binding, radio.child);
    radio.child = 0;
    radio.binding = 0;
    radio.supplicant = 0;
}
#if NET_INTEL9560
static void wifi_release_intel(void) {
    radio.driver = 0;
    radio.controller = 0;
    intel_unload();
}
#endif
static int wifi_discover(void) {
    Handle *list = 0;
    u64 n = 0;
    if (bs->handles(2, &wifi_id, 0, &n, &list)) return 0;
    for (u64 i = 0; i < n; i++) {
        WifiProtocol *w = protocol(list[i], &wifi_id);
        if (!w || !w->scan || !w->join || !w->leave) continue;
        radio.driver = w;
        radio.controller = list[i];
        wifi_driver = L"firmware";
#if NET_INTEL9560
        if (intel_image == radio.controller) wifi_driver = L"intel9560";
#endif
        radio.binding = protocol(list[i], &supplicant_binding_id);
        if (radio.binding && radio.binding->create && radio.binding->destroy &&
            !radio.binding->create(radio.binding, &radio.child))
            radio.supplicant = protocol(radio.child, &supplicant_id);
        if (!radio.supplicant) radio.supplicant = protocol(list[i], &supplicant_id);
        wifi_available = 1;
        break;
    }
    bs->free(list);
    return radio.driver != 0;
}

static int wifi_find(void) {
    if (!NET_ENABLED || NET_ETHERNET_ONLY) return 0;
    if (radio.driver) return 1;
#if NET_INTEL9560
    // An unsuccessful unload may already have removed some protocols.
    if (intel_image && intel_problem) return 0;
#endif
    network_drivers(1);
    if (wifi_discover()) return 1;
#if NET_INTEL9560
    return intel_load() && wifi_discover();
#else
    return 0;
#endif
}

static int wifi_supports(int mode) {
    if (mode == WIFI_OPEN) return 1;
    Supplicant *s = radio.supplicant;
    if (!mode || !s || !s->set) return 0;
    struct {
        u16 count;
        Suite suites[64];
    } choices = {0};
    u64 size = sizeof choices;
    if (!s->get || s->get(s, 12, &choices, &size)) return mode == WIFI_PSK;
    if (size < 2 || size > sizeof choices || choices.count > (size - 2) / 4) return 0;
    return contains_suite((const Suites *)&choices, mode == WIFI_PSK ? 2 : 8);
}

static void wifi_collect(const ScanResult *scan, int joining) {
    wifi_count = 0;
    if (!scan) return;
    const Ssid *preferred = joining ? &radio.profile.ssid : radio.active ? &radio.association.ssid : 0;
    int strongest = -1;
    for (int i = 0; i < scan->count; i++) {
        const ServiceInfo *found = &scan->list[i];
        const Ssid *name = &found->service.ssid;
        WifiEntry entry = {0};
        if (!ssid_display(entry.ssid, name)) continue;
        int choices = wifi_modes(&found->service);
        int mode = choices & (1 << WIFI_SAE)    ? WIFI_SAE
                   : choices & (1 << WIFI_PSK)  ? WIFI_PSK
                   : choices & (1 << WIFI_OPEN) ? WIFI_OPEN
                                                : 0;
        if (mode == WIFI_SAE && !wifi_supports(mode) && (choices & (1 << WIFI_PSK))) mode = WIFI_PSK;
        entry.signal = min_i(100, found->quality);
        entry.secure = mode != WIFI_OPEN;
        entry.mode = mode;
        entry.security = security_name(mode);
        entry.supported = wifi_supports(mode);
        int j = 0;
        for (; j < wifi_count; j++)
            if (same_ssid(name, &radio.names[j]) && radio.modes[j] == choices) break;
        // Keep a configured or currently active AP even in a crowded
        // area. A duplicate with weaker reception must not lower the RSSI.
        int wanted = preferred && same_ssid(name, preferred) && (choices & (1 << radio.profile.mode));
        if (j >= COUNT(wifi_list)) {
            if (!wanted || strongest >= entry.signal) continue;
            j = COUNT(wifi_list) - 1;
            wifi_list[j] = (WifiEntry){0};
        }
        if (wanted) strongest = max_i(strongest, entry.signal);
        if (j < wifi_count && wifi_list[j].security && wifi_list[j].signal >= entry.signal) continue;
        if (j == wifi_count) wifi_count++;
        wifi_list[j] = entry;
        radio.names[j] = *name;
        radio.modes[j] = choices;
    }
    if (radio.active && strongest >= 0) wifi_signal = strongest;
}

static Text wifi_search(int profile) {
    if (!wifi_find()) return WIFI_REASON(L"No UEFI Wi-Fi 2 driver");
    if (radio.phase != WLAN_IDLE) return L"Wi-Fi operation in progress";
    radio.query = (ScanOptions){0};
    if (profile && radio.profile.hidden) {
        radio.query.count = 1;
        radio.query.hidden[0] = radio.profile.ssid;
    }
    radio.survey = (ScanToken){.options = &radio.query};
    if (!wifi_event(&radio.survey.token, WLAN_SURVEY)) return L"Cannot allocate Wi-Fi event";
    if (radio.driver->scan(radio.driver, &radio.survey)) {
        wifi_finish(&radio.survey.token);
        return L"Cannot start Wi-Fi scan";
    }
    radio.join_after_scan = profile;
    wifi_scanning = 1;
    return 0;
}
static void network_scan(void) {
    if (!NET_ENABLED || NET_ETHERNET_ONLY)
        wifi_error = L"Wi-Fi disabled by project";
    else {
        Text e = wifi_search(0);
        wifi_error = e ? e : L"";
    }
    if (*wifi_error) net.pending |= NET_SCAN;
}

static Text wifi_start_join(void) {
    WirelessProfile *p = &radio.profile;
    if (!wifi_supports(p->mode))
        return p->mode == WIFI_SAE ? L"WPA3 SAE unavailable in firmware" : L"No Wi-Fi supplicant";
    int quality = -1;
    for (int i = 0; i < wifi_count; i++)
        if (same_ssid(&radio.names[i], &p->ssid) && (radio.modes[i] & (1 << p->mode)))
            quality = max_i(quality, wifi_list[i].signal);
    if (quality < 0) return L"SSID and security mode not found";
    radio.signal = quality;
    radio.association = (WirelessService){.ssid = p->ssid};
    if (p->mode != WIFI_OPEN) {
        radio.auth = (Suites){1, {{{0, 15, 172}, p->mode == WIFI_PSK ? 2 : 8}}};
        radio.cipher = (Suites){1, {{{0, 15, 172}, 4}}};
        radio.association.auth = &radio.auth;
        radio.association.cipher = &radio.cipher;
        Supplicant *s = radio.supplicant;
        if (s->set(s, 4, &p->ssid, sizeof(Ssid)) ||
            s->set(s, 3, p->password, strlen((char *)p->password) + 1)) {
            radio.rejected = 1;
            return L"Firmware refused Wi-Fi credentials";
        }
    }
    radio.request = (JoinOptions){&radio.association, max_i(5, (NET_TIMEOUT + 999) / 1000)};
    radio.join = (JoinToken){.options = &radio.request};
    if (!wifi_event(&radio.join.token, WLAN_ASSOCIATE)) return L"Cannot allocate Wi-Fi event";
    if (radio.driver->join(radio.driver, &radio.join)) {
        wifi_finish(&radio.join.token);
        return L"Cannot start Wi-Fi association";
    }
    return 0;
}
static void wifi_leave(void) {
    wifi_ssid[0] = 0;
    wifi_security = L"";
    wifi_signal = 0;
    radio.ready = 0;
    radio.join_after_scan = 0;
    radio.manual = 0;
    radio.failed = radio.rejected = 0;
    net_clear(radio.profile.password, sizeof radio.profile.password);
    if (radio.phase) {
        if (radio.phase != WLAN_LEAVE) radio.cancelled = 1;
        return;
    }
    if (!radio.active) return;
    radio.active = 0;
    radio.leave = (WirelessToken){0};
    if (!wifi_event(&radio.leave, WLAN_LEAVE))
        wifi_error = L"Cannot allocate Wi-Fi event";
    else if (radio.driver->leave(radio.driver, &radio.leave)) {
        wifi_finish(&radio.leave);
        wifi_error = L"Cannot disconnect Wi-Fi";
    }
}
static void wifi_failed(Text error) {
    wifi_error = error;
    radio.failed = 1;
    net_clear(radio.profile.password, sizeof radio.profile.password);
}
static int wifi_poll(int ms) {
#if NET_INTEL9560
    if (intel_image && radio.scan_age < 30000) radio.scan_age += min_i(ms, 30000);
#endif
    if (radio.phase == WLAN_IDLE) return 0;
    if (!radio.done) {
        radio.age += min_i(ms, NET_TIMEOUT);
        if (!radio.cancelled && radio.age >= NET_TIMEOUT) {
            radio.cancelled = 1;
            wifi_scanning = 0;
            wifi_failed(L"Wi-Fi driver timed out");
            net.pending |= NET_SCAN;
            return 1;
        }
        return 0;
    }
    int cancelled = radio.cancelled;
    radio.cancelled = 0;
    if (radio.phase == WLAN_SURVEY) {
        wifi_finish(&radio.survey.token);
        wifi_scanning = 0;
        int joining = radio.join_after_scan;
        radio.join_after_scan = 0;
        ScanResult *result = radio.survey.result;
        if (!cancelled) {
            if (radio.survey.token.status)
                wifi_failed(WIFI_REASON(L"Wi-Fi survey failed"));
            else {
                wifi_collect(result, joining);
#if NET_INTEL9560
                radio.scan_age = 0;
#endif
                wifi_error = L"";
            }
        }
        if (result) bs->free(result);
        radio.survey.result = 0;
#if NET_INTEL9560
        // The companion completes the startup scan with EFI_NO_MEDIA only
        // after RF-kill and a clean PCI teardown, before publishing SNP.
        // Copy its diagnostic above, then release the image at application
        // priority. The next Scan can start a fresh driver on this volume.
        if (intel_image && radio.controller == intel_image && !radio.active &&
            radio.survey.token.status == 0x800000000000000cULL) {
            // Do not reload and reset a blocked radio every five seconds,
            // or initiate a connection as a side effect of fetch().
            net.needs_action = 1;
            net.retry = 0;
            wifi_release_supplicant();
            wifi_release_intel();
            if (intel_image) wifi_failed(intel_problem);
        }
#endif
        if (cancelled && radio.active && !net.connected) wifi_leave();
        net.pending |= NET_SCAN;
        if (!cancelled && joining && !radio.failed) {
            Text error = wifi_start_join();
            net_clear(radio.profile.password, sizeof radio.profile.password);
            if (error) wifi_failed(error);
        }
    } else if (radio.phase == WLAN_ASSOCIATE) {
        wifi_finish(&radio.join.token);
        if (radio.join.token.status || radio.join.result) {
            if (!cancelled) {
                // EFI_80211_CONNECT_NETWORK_RESULT_CODE. A rejection can
                // also mean access policy, not necessarily a wrong key.
                radio.rejected = radio.join.result == 1;
                wifi_failed(WIFI_REASON(radio.rejected           ? L"Wi-Fi connection refused"
                                        : radio.join.result == 3 ? L"Wi-Fi association timed out"
                                                                 : L"Wi-Fi association failed"));
            }
        } else {
            radio.active = 1;
            if (cancelled)
                wifi_leave();
            else {
                radio.ready = 1;
                wifi_signal = radio.signal;
                wifi_security = security_name(radio.profile.mode);
                ssid_display(wifi_ssid, &radio.association.ssid);
                wifi_error = L"";
            }
        }
    } else {
        wifi_finish(&radio.leave);
        if (radio.leave.status) wifi_error = L"Wi-Fi disconnect failed";
    }
    return 1;
}

// Wait for pending firmware tokens before unloading their notification code.
// Wi-Fi 2 has no Cancel method. A late association is explicitly released.
static void wifi_shutdown(void) {
    wifi_leave();
#if VUEFI_DEV
    int waited = 0;
#endif
    while (radio.phase) {
#if VUEFI_DEV
        if (++waited == 2500 && st->output && st->output->print)
            st->output->print(st->output, L"Waiting for the Wi-Fi firmware to finish...\r\n");
#endif
        bs->stall(2000);
        wifi_poll(0);
    }
    wifi_release_supplicant();
#if NET_INTEL9560
    wifi_release_intel();
#endif
}
static int wifi_open(void) {
    if (radio.failed) return -1;
    if (radio.ready) return 1;
    if (radio.phase) return 0;
    if (!wifi_find()) {
        wifi_failed(WIFI_REASON(L"No UEFI Wi-Fi 2 driver"));
        return -1;
    }
    if (radio.manual) {
#if NET_INTEL9560
        // The native driver expires old beacons. A user may need a minute
        // to type a passphrase. Re-scan by exact SSID and mode, never by row.
        if (intel_image && radio.scan_age >= 18000) {
            Text error = wifi_search(1);
            if (error) wifi_failed(error);
            return error ? -1 : 0;
        }
#endif
        Text error = wifi_start_join();
        net_clear(radio.profile.password, sizeof radio.profile.password);
        if (error) {
            wifi_failed(error);
            return -1;
        }
    } else {
        if (!NET_PROFILE || !wifi_read(&radio.profile)) {
            wifi_failed(L"Choose a network or run vuefi wifi and rebuild");
            return -1;
        }
        Text error = wifi_search(1);
        if (error) {
            wifi_failed(error);
            return -1;
        }
    }
    return 0;
}
static void network_join(int index, u16 *password) {
    WirelessProfile p = {0};
    int bytes = net_encode(p.password, sizeof p.password, password);
    net_clear(password, TEXT_CAP * sizeof(u16));
    Text error = 0;
    if (!NET_ENABLED || NET_ETHERNET_ONLY)
        error = L"Wi-Fi disabled by project";
    else if (radio.phase || (u32)index >= wifi_count)
        error = L"Scan again and select a network";
    else if (!wifi_list[index].supported)
        error = L"Wi-Fi security unavailable";
    else {
        p.mode = wifi_list[index].mode;
        p.ssid = radio.names[index];
        if (bytes < 0 || !wifi_password_valid(&p))
            error = p.mode == WIFI_OPEN ? L"Clear the password for open Wi-Fi"
                                        : L"Use 8-63 printable ASCII characters";
    }
    if (error) {
        wifi_error = error;
        net.pending |= NET_SCAN;
    } else {
        network_disconnect();
        radio.manual = 1;
        radio.profile = p;
        wifi_error = L"";
        network_connect();
    }
    net_clear(&p, sizeof p);
}
#endif
