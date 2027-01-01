#pragma once
#include "stack.h"
#ifndef PREVIEW
#include "../efi.h"
#include "adapter.h"
#include "libc.h"
#endif

// The reactive view reports local connectivity, never an assumption that
// a remote site is reachable. Timeouts use the event loop's monotonic clock.
enum { NET_CONNECTING = 1, NET_CONNECTED = 2, NET_DISCONNECTED = 4, NET_ERROR = 8, NET_SCAN = 16 };
static void app_network(int event);
static struct {
    int pending;
    Text status, interface_name, error;
    int enabled, available, connected, connecting, attempts;
    int elapsed, retry, opening, check, needs_action;
    u32 now, generation;
    u16 ip[16], ipv6[48], dns[48], gateway[16], netmask[16];
} net;

#if USE_NET_STATS || (defined(PREVIEW) && USE_WEB)
#define RECORD_TRAFFIC 1
// Payload counters never store paths, headers, addresses or credentials.
static struct {
    int requests, pendingRequests, failedRequests, lastStatus, lastDurationMs, receivedKiB, receivedBytes,
        uptime;
    int tick, dirty, delay;
    u64 bytes;
} net_stats;
#ifdef PREVIEW
__attribute__((export_name("network_stat"))) int network_stat(int field) {
    switch (field) {
    case 0:
        return net_stats.requests;
    case 1:
        return net_stats.pendingRequests;
    case 2:
        return net_stats.failedRequests;
    case 3:
        return net_stats.receivedKiB;
    }
    return 0;
}
#endif
#endif

#if NET_WIFI
#include "wifi.h"
#endif
static void clear_address(void) {
    net.ip[0] = net.ipv6[0] = net.dns[0] = net.gateway[0] = net.netmask[0] = 0;
}
static void network_disconnect(void) {
    if (net.connected || net.connecting) net.pending |= NET_DISCONNECTED;
#ifndef PREVIEW
#if NET_ACER_APP
    // Release application channels, never tear down the station's IP lease.
    for (int i = 0; i < VF_CHANNELS; ++i)
        vf_socket_stop(i);
#elif NET_USB
    adapter_close();
#else
    vf_net_stop();
#endif
#if NET_WIFI
    wifi_leave();
#endif
#endif
    clear_address();
    net.generation++;
    net.connected = net.connecting = net.opening = net.retry = 0;
#if RECORD_TRAFFIC
    net_stats.uptime = net_stats.tick = 0;
#endif
    net.status = NET_ENABLED ? L"disconnected" : L"disabled";
    net.error = L"";
}
static void network_failed(Text error) {
#if NET_WIFI && !defined(PREVIEW)
    // A manual key has been erased. A retry could switch to a different
    // stored profile. Never repeat credentials explicitly refused by the AP.
    if (radio.manual || radio.rejected) net.needs_action = 1;
#endif
    network_disconnect();
#if !defined(PREVIEW) && !NET_ACER_APP
    adapter_close();
#endif
    net.pending |= NET_ERROR;
    net.status = L"error";
    net.error = error;
    if (NET_RETRY && !net.needs_action) net.retry = 5000;
}
static void network_connect(void) {
    if (!NET_ENABLED || net.connecting || net.connected) return;
    net.pending |= NET_CONNECTING;
    ++net.attempts;
    net.needs_action = net.retry = net.elapsed = 0;
    net.opening = net.connecting = 1;
    net.error = L"";
    net.status = L"connecting";
}
static void network_reconnect(void) {
    network_disconnect();
    network_connect();
}
static void network_refresh(void) {
    if (!net.connected) network_connect();
    net.check = 0;
}

#ifdef PREVIEW
static int preview_online = 1;
__attribute__((export_name("network_online"))) void set_link(int available) {
    preview_online = available;
    if (available && net.retry) net.retry = 1;
}
#else
static void net_text(u16 *to, const char *from, int count) {
    int i = 0;
    for (; i < count - 1 && from[i]; ++i)
        to[i] = (u8)from[i];
    to[i] = 0;
}
static NetAddress last_address;
#endif

static void network_init(void) {
#if RECORD_TRAFFIC
    memset(&net_stats, 0, sizeof net_stats);
#endif
    net.enabled = NET_ENABLED;
    net.error = L"";
    net.status = NET_ENABLED ? L"idle" : L"disabled";
#ifdef PREVIEW
    net.available = NET_ENABLED;
    net.interface_name = L"preview";
#elif NET_ACER_APP
    net.available = 1;
    net.interface_name = L"wifi";
#elif NET_USB
    net.available = 0;
    net.interface_name = L"usb";
#else
    net.available = NET_ENABLED && protocol(0, &snp_id) != 0;
    net.interface_name = L"ethernet";
#if NET_WIFI
#if NET_INTEL9560
    wifi_available = wifi_find();
    if (!wifi_available) wifi_error = WIFI_REASON(L"No UEFI Wi-Fi 2 driver");
#else
    wifi_available = NET_ENABLED && !NET_ETHERNET_ONLY && protocol(0, &wifi_id) != 0;
    if (wifi_available) wifi_driver = L"firmware";
#endif
    if (!NET_ETHERNET_ONLY && (NET_PREFER_WIFI || NET_PROFILE)) {
        net.interface_name = L"wifi";
        net.available = wifi_available;
    }
#endif
#endif
    if (NET_AUTO) network_connect();
}
#if NET_SPINNER
// Only the first automatic connection owns the startup indicator. Keep it
// through DHCP, and bound the UI wait even when a station has its own timers.
static int wifi_starting(void) {
#if !defined(PREVIEW) && (NET_WIFI || NET_ACER_APP)
    return NET_AUTO && net.attempts == 1 && net.connecting && net.elapsed < NET_TIMEOUT &&
           equal(net.interface_name, L"wifi");
#else
    return 0;
#endif
}
#endif
static int network_update(int ms) {
    if (!net.enabled) return 0;
    net.now += (u32)ms;
    if (net.retry > 0) {
        net.retry -= ms;
        if (net.retry <= 0) {
            network_connect();
            return 1;
        }
    }
    if (!net.connecting && !net.connected) return 0;
    if (net.connecting) net.elapsed += ms;
#ifdef PREVIEW
    if (!preview_online) {
        network_failed(L"Browser offline");
        return 1;
    }
    if (net.connected) return 0;
    net.opening = 0;
#else
#if NET_ACER_APP
    if (net.opening) {
        net.opening = 0;
        net.check = 0;
    }
#else
    vf_net_tick(net.now);
    if (net.opening) {
        net.opening = 0;
        NetOptions config = {NET_DHCP, NET_IP, NET_NETMASK, NET_GATEWAY, NET_DNS};
#if NET_USB
        int attached = rndis_open(&config);
        net.available = tether_present;
        if (!attached) {
            network_failed(tether_error);
            return 1;
        }
#else
        Handle target = 0;
#if NET_WIFI
        if (!NET_ETHERNET_ONLY && (NET_PREFER_WIFI || radio.manual || (NET_PROFILE && wifi_find()))) {
            net.interface_name = L"wifi";
            int ready = wifi_open();
            net.available = wifi_available;
            if (ready < 0 || (!ready && net.elapsed >= NET_TIMEOUT)) {
                network_failed(ready < 0 ? wifi_error : L"Wi-Fi connection timed out");
                return 1;
            }
            if (!ready) {
                net.opening = 1;
                return 0;
            }
            target = radio.controller;
        } else
#endif
        {
            net.interface_name = L"ethernet";
            network_drivers(0);
            net.available = protocol(0, &snp_id) != 0;
        }
        if (!adapter_open(target, &config)) {
            if (target) {
                network_failed(L"Wi-Fi associated but no usable SNP on the radio");
                return 1;
            }
            network_failed(net.available ? L"Cannot start Ethernet adapter"
                                         : L"No UEFI network driver (SNP)");
            return 1;
        }
#endif
        net.check = 0;
    }
#if NET_USB
    if (!rndis_tick(ms)) {
        network_failed(L"USB RNDIS device stopped responding");
        return 1;
    }
#endif
    if (adapter_poll(96) < 0) {
        network_failed(L"Network adapter stopped responding");
        return 1;
    }
    if (!adapter_connected()) {
        if (net.connected || net.elapsed >= NET_TIMEOUT) {
#if NET_USB
            network_failed(L"USB tethering link lost");
#elif NET_WIFI
            network_failed(radio.active ? L"Wi-Fi link lost" : L"Network cable unplugged");
#else
            network_failed(L"Network cable unplugged");
#endif
            return 1;
        }
        return 0;
    }
#endif
    net.check -= ms;
    if (net.check > 0) return 0;
    net.check = net.connected ? 500 : 100;
    NetAddress address;
    int assigned = vf_net_address(&address);
#if NET_ACER_APP && !VUEFI_DEV
    // A missing profile or failed association is terminal for this
    // session. End the wait, including requests queued before DHCP.
    if (assigned < 0) {
        net.available = 0;
        network_failed(L"Wi-Fi unavailable");
        net.retry = 0;
        return 1;
    }
    net.available = 1;
#endif
    // Give DHCP a chance before using an IPv6-only route. Routers often
    // advertise their prefix while conflict detection is still running.
    int wait_ipv4 =
        !NET_ACER_APP && !address.ip[0] && net.connecting && net.elapsed < min_i(12000, NET_TIMEOUT - 100);
    if (!assigned || wait_ipv4) {
        // The post-ACPI station bounds scan, association and DHCP separately
        // and reports failure separately from an address still pending.
        if (net.connected || (!NET_ACER_APP && net.elapsed >= NET_TIMEOUT)) {
            network_failed(net.connected ? L"Address expired" : L"Address configuration timed out");
            return 1;
        }
        return 0;
    }
    if (net.connected && !memcmp(&last_address, &address, sizeof address)) return 0;
    last_address = address;
    net_text(net.ip, address.ip, COUNT(net.ip));
    net_text(net.netmask, address.netmask, COUNT(net.netmask));
    net_text(net.gateway, address.gateway, COUNT(net.gateway));
    net_text(net.dns, address.dns, COUNT(net.dns));
    net_text(net.ipv6, address.ipv6, COUNT(net.ipv6));
#endif
    // A new address or resolver refreshes the UI. Do not retrigger
    // onOnline handlers (which can submit data) on the same connection.
    if (!net.connected) net.pending |= NET_CONNECTED;
    net.connected = 1;
    net.connecting = 0;
    net.status = L"connected";
    return 1;
}
#if USE_WEB
#include "client.h"
#if USE_DOWNLOAD
#include "download.h"
#endif
#if USE_RADIO
#include "radio.h"
#endif
#if USE_REMOTE
#include "remote.h"
#endif
#endif
#if USE_ASYNC
#include "task.h"
#endif
static int network_step(int ms) {
    int changed = 0;
#if NET_WIFI && !defined(PREVIEW)
    changed |= wifi_poll(ms);
#endif
#if USE_WEB
    int transfer_ms = web_elapsed(ms);
#endif
    changed |= network_update(ms);
#if USE_WEB
    web_poll(transfer_ms);
#if USE_DOWNLOAD
    changed |= download_step(ms);
#endif
#if USE_RADIO
    changed |= station_step();
#endif
#if USE_REMOTE
    changed |= remote_step();
#endif
#endif
#if USE_ASYNC
    changed |= async_step();
#endif
#if USE_NET_STATS
    if (net.connected) {
        net_stats.tick += ms;
        if (net_stats.tick >= 1000) {
            net_stats.uptime += net_stats.tick / 1000;
            net_stats.tick %= 1000;
            changed = 1;
        }
    }
    net_stats.delay = min_i(100, net_stats.delay + ms);
    if (net_stats.dirty && net_stats.delay >= 100) {
        net_stats.dirty = net_stats.delay = 0;
        changed = 1;
    }
#endif
    int flags = net.pending;
    net.pending = 0;
    for (int e = 1; e <= NET_SCAN; e <<= 1)
        if (flags & e) app_network(e);
    return changed || flags;
}
