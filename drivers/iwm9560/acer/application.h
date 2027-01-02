/* SPDX-License-Identifier: GPL-2.0-only */
#pragma once
#include "uefi/session.h"
#include "mouse-pci.h"
#include "mouse-xhci.h"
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
#if IWM_HEADLESS
        // No recovery picker in production. A failed profile must release
        // pending requests so that the component can handle the failure.
        if (station.phase == CHOOSE || station.phase == FAILURE || station.no_dhcp) return -1;
#endif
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

#if VUEFI_DEV
// Show only the mouse observations, without reading hardware again or
// exposing the network list. Paint the background once, then only text rows.
static void mouse_view(int opening) {
    static u32 last;
    static Text status;
    static typeof(mouse_diag) previous;
    u32 now = dd_ms();
    if (opening) {
        heading(L"Diagnostic de la souris USB");
        line(0, 18, L"F8    Revenir à l'application          F10    Éteindre", TEAL);
    } else if (now - last < 200)
        return;
    last = now;
    if (!opening && status == mouse_status && !memcmp(&mouse_diag, &previous, sizeof previous)) return;
    if (opening || status != mouse_status || previous.stage != mouse_diag.stage ||
        previous.port != mouse_diag.port) {
        clear_row(4);
        line(0, 4, mouse_status, link.mouse.connected ? TEAL : WARN);
        clear_row(6);
        line(0, 6, L"Étape", SUB);
        line(6, 6, number(mouse_diag.stage), FG);
        line(12, 6, L"Port", SUB);
        line(16, 6, number(mouse_diag.port), FG);
        line(21, 6, L"Interfaces UEFI", SUB);
        line(32, 6, number(mouse_diag.grips), FG);
        clear_row(15);
        clear_row(16);
        if (link.mouse.connected)
            line(0, 15, L"Bouge la souris et vérifie si le nombre de rapports augmente.", SUB);
        else if (mouse.owned)
            line(0, 15, L"Branche la Logitech directement sur une prise USB de l'Acer.", SUB);
        else
            line(0, 15, L"Si le problème persiste, photographie cet écran.", SUB);
    }
    for (int row = 7; row <= 13; ++row)
        clear_row(row);
    line(0, 7, L"Ports USB 2", SUB);
    line(15, 7, hex8(mouse_diag.usb2), FG);
    line(24, 7, L"Pages xHCI", SUB);
    line(32, 7, number(mouse_diag.scratch), FG);
    line(0, 8, L"Ports connectés", SUB);
    line(15, 8, hex8(mouse_diag.ports), FG);
    line(0, 9, L"Dernière vérification", SUB);
    line(15, 9, hex8(mouse_diag.detail), FG);
    line(0, 10, L"USBLEGCTLSTS", SUB);
    line(15, 10, hex8(mouse_diag.legacy), FG);
    line(0, 11, L"Événement xHCI", SUB);
    line(15, 11, hex8(mouse_diag.event), FG);
    line(0, 12, L"Rapports reçus", SUB);
    line(15, 12, number(mouse_diag.reports), TEAL);
    line(0, 13, L"Dernier rapport", SUB);
    line(15, 13, hex8(mouse_diag.last), FG);
    previous = mouse_diag;
    status = mouse_status;
}
#endif

// Keep the app and the radio on the same thread. Neither image re-enters
// the other one's event loop. Only the station touches the controller.
static int visible, mounted, control, waiting;
static void enter_app(void) {
    mounted = visible = 1;
    link.mouse = mouse_poll();
    link.mouse.dx = link.mouse.dy = link.mouse.wheel = 0;
    if (client.step(&link, SESSION_ENTER, (Key){0}, 0) == SESSION_STOP) control = EXIT_KEY;
}
#if VUEFI_DEV
static void pause_app(void) {
    visible = 0;
    link.mouse_info = 0;
    client.step(&link, SESSION_PAUSE, (Key){0}, 0);
    station.redraw = 1;
}
#endif
static void app_step(void) {
    if (control || !visible) return;
    Key key;
    u32 mods;
    application_key(read_keyboard(), station.fr, &key, &mods);
    if (key.scan || key.character) station.activity = dd_ms();
    // F10 remains a power control after the one-way ACPI handoff.
    if (key.scan == 20) {
        control = EXIT_KEY;
        return;
    }
#if VUEFI_DEV
    if (key.scan == 14) {
        control = RESCAN;
        return;
    }
    int toggle = key.scan == 18;
    if (toggle) link.mouse_info = !link.mouse_info;
    if (toggle || link.mouse_info) key = (Key){0};
    if (key.scan == 12) {
        station.fr = !station.fr;
        key.scan = 0;
    }
#endif
    SessionMouse prev = link.mouse;
    link.mouse = mouse_poll();
    if (link.mouse.connected &&
        (link.mouse.dx || link.mouse.dy || link.mouse.wheel || prev.left != link.mouse.left ||
         prev.right != link.mouse.right || prev.side != link.mouse.side))
        station.activity = dd_ms();
#if VUEFI_DEV
    if (toggle) link.mouse.dx = link.mouse.dy = link.mouse.wheel = 0;
    if (link.mouse_info) mouse_view(toggle);
#endif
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
// Scan, associate and obtain a lease between UI frames. Long Intel waits
// may yield to the UI only before IP setup, never re-entering mouse_service.
static void background_station_tick(void) {
    waiting = station.phase == SEARCH || station.phase == ASSOCIATING;
    station_tick(0);
    waiting = 0;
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
