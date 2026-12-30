/* SPDX-License-Identifier: GPL-2.0-only */
#pragma once
#include "uefi/session.h"
void application_key(int code, int fr, Key *key, u32 *mods);
static SessionClient client;

// Accept only the parent that launched this exact image. Nothing on disk
// (including LoadOptions and WIFI.CFG) supplies an address or callback.
static int client_present(Loaded *app) {
    const SessionClient *p = app && app->parent ? protocol(app->parent, &session_id) : NULL;
    if (!p || p->version != SESSION_ABI || p->bytes != sizeof client || p->child != image_handle ||
        !p->prepare || !p->run)
        return 0;
    client = *p;
    return 1;
}

static int session_ready(void) {
    // Don't start an onMounted request on a transient IPv6 address while
    // DHCPv4 is still negotiating. The web client also checks DNS readiness.
    return station.phase == CONNECTED && station.has_ip &&
           (station.address.ip[0] || (u32)(dd_ms() - station.since) >= 12000);
}
static int session_poll(Key *key, u32 *mods) {
    application_key(read_keyboard(), station.fr, key, mods);
    if (key->scan || key->character) station.activity = dd_ms();
    int control = key->scan == 20 ? EXIT_KEY : key->scan == 14 ? RESCAN : 0;
    if (key->scan == 12) {
        station.fr = !station.fr;
        key->scan = 0;
    }
    station_tick(control);
    if (station.phase == TURN_OFF) return SESSION_STOP;
    if (!session_ready()) return SESSION_PAUSE;
    dd_iodelay(500);
    return SESSION_RUN;
}
static SessionLink link = {
    .millis = dd_ms,
    .poll = session_poll,
    .address = vf_net_address,
    .start = vf_socket_start,
    .stop = vf_socket_stop,
    .status = vf_socket_status,
    .read = vf_socket_read,
    .write = vf_socket_write,
};
static Text prepare_client(void) {
    if (!client.prepare(fb.width, fb.height)) return L"Mémoire insuffisante pour l'application";
    link.base = fb.base;
    link.width = fb.width;
    link.height = fb.height;
    link.stride = fb.stride;
    link.swap = fb.swap;
    if (!st->runtime->time || st->runtime->time(&link.clock, NULL))
        return L"Horloge UEFI indisponible pour HTTPS";
    return NULL;
}
