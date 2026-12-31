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
        !p->prepare || !p->step)
        return 0;
    client = *p;
    return 1;
}

static int session_ready(void) {
    // Keep requests queued on a transient IPv6 address while DHCPv4 is
    // negotiating. The web client also checks the route and DNS readiness.
    return station.phase == CONNECTED && station.has_ip &&
           (station.address.ip[0] || (u32)(dd_ms() - station.since) >= 12000);
}
static int session_address(NetAddress *out) {
    if (!session_ready()) {
        *out = (NetAddress){0};
        return 0;
    }
    *out = station.address;
    return 1;
}
static SessionLink link = {
    .millis = dd_ms,
    .address = session_address,
    .start = vf_socket_start,
    .stop = vf_socket_stop,
    .status = vf_socket_status,
    .read = vf_socket_read,
    .write = vf_socket_write,
};

// Keep the app and the radio on the same thread. Neither image re-enters
// the other one's event loop. Only the station touches the controller.
static int visible, mounted, control, waiting;
static void enter_app(void) {
    mounted = visible = 1;
    if (client.step(&link, SESSION_ENTER, (Key){0}, 0) == SESSION_STOP) control = EXIT_KEY;
}
static void pause_app(void) {
    visible = 0;
    client.step(&link, SESSION_PAUSE, (Key){0}, 0);
    station.redraw = 1;
}
static void app_step(void) {
    if (control || !visible) return;
    Key key;
    u32 mods;
    application_key(read_keyboard(), station.fr, &key, &mods);
    if (key.scan || key.character) station.activity = dd_ms();
    if (key.scan == 20 || key.scan == 14) {
        control = key.scan == 20 ? EXIT_KEY : RESCAN;
        return;
    }
    if (key.scan == 12) {
        station.fr = !station.fr;
        key.scan = 0;
    }
    if (client.step(&link, SESSION_RUN, key, mods) == SESSION_STOP) control = EXIT_KEY;
}
// During a long firmware or association wait there are no live sockets.
// Service the keyboard and frames without polling the Intel stack recursively.
static void idle_app(void) {
    static u32 last;
    if (!waiting || !visible || (u32)(dd_ms() - last) < 4) return;
    last = dd_ms();
    app_step();
}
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
