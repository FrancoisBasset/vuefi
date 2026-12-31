/* SPDX-License-Identifier: GPL-2.0-only */
// This is a one-way OS-loader handoff. No OS image is loaded. On success
// we retain only our image, the TSC, framebuffer, DMA pages and ResetSystem.
#pragma once
#include "view.h"
#define net_clear wipe
#include "net/profile-reader.h"
#undef net_clear
#ifdef IWM_APP
#include "application.h"
#endif

typedef Status (*Reserve)(u32, u32, u64, u64 *);
typedef Status (*ReturnPages)(u64, u64);
_Static_assert(offsetof(Boot, pages) == 40, "AllocatePages offset");

int clock_start(void) {
    return !boot && ticks_ms && epoch;
}
ULONG dd_ms(void) {
    return (u32)((stamp() - epoch) / ticks_ms);
}
void dd_iodelay(ULONG us) {
    u64 t = stamp();
    u64 delta = (ticks_ms * us + 999) / 1000;
    while (stamp() - t < delta)
        __asm__ volatile("pause");
}
void dd_msleep(USHORT ms) {
#ifdef IWM_APP
    // Only yield on whole-millisecond waits, never on a register delay.
    if (waiting) idle_app();
#endif
    dd_iodelay((ULONG)ms * 1000);
}
#if !IWM_HEADLESS
static int firmware_key(void) {
    for (;;) {
        u64 index;
        Key key = {0};
        if (bs->wait(1, &st->input->ready, &index)) return 27;
        Status s = st->input->read(st->input, &key);
        if (s == NOT_READY) continue;
        if (s || key.scan == 23 || key.character == 27) return 27;
        if (key.scan >= 11 && key.scan <= 20) return 256 + key.scan - 10;
        if (key.character) return key.character <= 126 ? key.character : INVALID_CHAR;
    }
}
#endif
static void cleanup_preboot(void) {
#ifdef IWM_APP
    if (mouse_host.dma) {
        ((ReturnPages)bs->pages[1])(mouse_host.dma, MOUSE_PAGES);
        mouse_host.dma = 0;
    }
#endif
    if (hardware.dma) {
        ((ReturnPages)bs->pages[1])(hardware.dma, DMA_PAGES);
        hardware.dma = 0;
    }
    drop_firmware();
    pool_clear();
    wipe(&station.target, sizeof station.target);
}
static Status decline(Text why) {
    cleanup_preboot();
#if IWM_HEADLESS
    // Nothing has left boot services. Let the parent run offline.
    return UNSUPPORTED;
#else
    if (why) {
        heading(L"Station indisponible");
        detail_lines(5, why);
        line(0, 9, L"Aucune commande ACPI envoyée.", WARN);
        line(0, 11, L"Modèle requis    PH317-52 avec BIOS Insyde V1.26", SUB);
        line(0, 17, L"Échap    Quitter", TEAL);
        while (firmware_key() != 27) {
        }
    }
    if (st->output && st->output->clear) st->output->clear(st->output);
    return 0;
#endif
}
#if !IWM_HEADLESS
static void options(Text warning) {
    heading(L"Station Wi-Fi");
#ifdef IWM_APP
    line(0, 4, L"Après la connexion Wi-Fi, ton application VueFI démarrera.", TEAL);
    line(0, 5, L"Clavier intégré pour la station. Souris USB selon modèle dans l'appli.", SUB);
#else
    line(0, 4, L"Cette session autonome prend le contrôle de la carte Intel.", SUB);
#endif
    option(7, L"F2", L"Rechercher les réseaux et choisir sur le clavier intégré");
    option(10, L"F3", L"Saisir le réseau avant de quitter les services UEFI");
    option(13, L"F5", L"Utiliser le profil Wi-Fi intégré à cette ISO ou à la clé");
    if (warning) line(0, 15, warning, WARN);
    line(0, 17, L"Réseaux visibles uniquement. WPA2-Personal ou ouvert.", SUB);
    line(0, 19, L"Échap    Quitter sans modifier le mode ACPI", TEAL);
}
static int prompt_profile(WirelessProfile *p) {
    int field = 0, len = 0, drawn = -1;
    Text warning = NULL;
    for (;;) {
        if (field != drawn) {
            drawn = field;
            heading(field ? L"Mot de passe WPA2" : L"Nom du réseau");
            line(0, 4, L"Clavier UEFI du firmware. La disposition peut être américaine.", SUB);
            if (field) {
                show_id(6, &p->ssid);
                line(0, 14, L"Laisse ce champ vide uniquement pour un réseau ouvert.", SUB);
            } else
                line(0, 8, L"Nom exact du réseau visible   /   1 à 32 caractères ASCII", SUB);
            line(0, 18, L"Entrée    Continuer        Échap    Effacer et revenir", TEAL);
        }
        if (field)
            masked(10, len);
        else
            option(10, L"SSID", len ? ssid_text(&p->ssid, 33) : L"");
        clear_row(16);
        if (warning) line(0, 16, warning, WARN);
        int k = firmware_key();
        if (k == 27) return 0;
        warning = NULL;
        u8 *dest = field ? p->password : p->ssid.raw;
        if (k == 8) {
            if (len) dest[--len] = 0;
        } else if (k == 13) {
            if (!field && len) {
                field = 1;
                len = 0;
                continue;
            }
            if (field && (!len || len >= 8)) {
                p->mode = len ? WIFI_PSK : WIFI_OPEN;
                return 1;
            }
            warning = field ? L"Minimum 8 caractères pour WPA2." : L"Le nom est obligatoire.";
        } else if (k >= 32 && k <= 126 && len < (field ? 63 : 32))
            dest[len++] = (u8)k;
        else
            warning = L"Touche ignorée ou longueur maximale atteinte.";
        if (!field) p->ssid.size = len;
    }
}
#endif
static int load_profile(WirelessProfile *p) {
    if (wifi_read(p) && !p->hidden && (p->mode == WIFI_OPEN || p->mode == WIFI_PSK)) return 1;
    wipe(p, sizeof *p);
    return 0;
}

// Only the dedicated Vue application can skip the station. The standalone
// diagnostic and the optional launcher still require explicit confirmation.
#if !IWM_HEADLESS
static int automatic;
static int select_mode(void) {
    Text warning = NULL;
    WirelessProfile *p = &station.target;
#ifdef IWM_APP
    automatic = load_profile(p);
    if (automatic) return 1;
#endif
    for (;;) {
        wipe(p, sizeof *p);
        options(warning);
        int k = firmware_key();
        warning = NULL;
        if (k == 27) return 0;
        if (k == 261 || k == '5') {
            if (!load_profile(p)) {
                warning = L"Profil absent ou incompatible. Lance vuefi wifi puis recompile.";
                continue;
            }
        } else if (k == 259 || k == '3') {
            if (!prompt_profile(p)) continue;
        } else if (k != 258 && k != '2')
            continue;
        heading(L"Confirmer le passage en mode ACPI");
        if (p->ssid.size) {
            show_id(4, &p->ssid);
            line(0, 7,
                 p->mode == WIFI_PSK ? L"Connexion automatique au réseau WPA2."
                                     : L"Connexion automatique au réseau ouvert, sans chiffrement.",
                 WARN);
        } else
            line(0, 5, L"Recherche passive, puis choix du réseau au clavier intégré.", TEAL);
        line(0, 9, L"Cette session quitte les services de démarrage UEFI.", FG);
        line(0, 10, L"Le PC s'éteindra au lieu de revenir au menu.", FG);
        line(0, 11, L"Arrêt après 5 minutes sans activité ou avec F10.", SUB);
        line(0, 13, L"Aucun réglage du BIOS ou fichier sur disque ne sera modifié.", SUB);
#ifdef IWM_APP
        line(0, 14, L"Appli    F2 AZERTY / QWERTY    F4 Réseaux    Échap Arrêt", TEAL);
        option(16, L"Entrée", L"Activer la station puis lancer l'application");
#else
        option(16, L"Entrée", L"Activer la station et rechercher les réseaux");
#endif
        line(0, 19, L"Échap    Annuler", TEAL);
        if (firmware_key() == 13) return 1;
    }
}
#endif
static _Noreturn void power_down(void) {
#if !IWM_HEADLESS
    heading(L"Arrêt de la station");
    line(0, 6, L"Arrêt du PC demandé au firmware.", SUB);
#endif
    shutdown_system(2, 0, 0, NULL);
#if !IWM_HEADLESS
    line(0, 9, L"Arrêt automatique indisponible. Utilise le bouton du PC.", WARN);
#endif
    for (;;)
        __asm__ volatile("pause");
}
static _Noreturn void stopped(Text reason) {
    wipe(&station.target, sizeof station.target);
    drop_firmware();
    pool_clear();
#if !IWM_HEADLESS
    heading(L"Station arrêtée avant le scan");
    line(0, 5, reason, WARN);
    line(0, 8, L"GP avant la sortie UEFI", SUB);
    line(17, 8, hex8(trace.pre_gp), FG);
    if (trace.last.seen) {
        line(0, 9, L"Dernier registre GP", SUB);
        line(17, 9, hex8(trace.last.gp), FG);
        line(0, 10, L"SCI_EN", SUB);
        line(17, 10, trace.last.pm & 1 ? L"1" : L"0", FG);
    }
    line(0, 13, L"Aucun transfert Wi-Fi lancé. Photographie ce diagnostic.", SUB);
    line(0, 17, L"Arrêt automatique demandé dans 90 secondes.", TEAL);
    u64 end = now_us() + 90000000;
    for (unsigned n = 0; n < 1800 && now_us() < end; n++) {
        if (!wait_until(now_us() + 50000)) break;
    }
#endif
    power_down();
}

static _Noreturn void finish_handoff(int success) {
    __asm__ volatile("cli; cld" ::: "memory");
    epoch = stamp();
    boot = bs = NULL;
    st = NULL;
    if (!success) stopped(L"Échec de la sortie UEFI");
    if (!bus_start(hardware)) stopped(description());
    station_start();
    trace.trial = STARTUP;
#ifdef IWM_APP
#if IWM_HEADLESS
    enter_app();
#else
    if (automatic) enter_app();
#endif
    measure_with_progress(&trace, visible ? app_step : NULL);
#else
    measure(&trace);
#endif
    if (!stable_radio(&trace)) {
#if IWM_HEADLESS
        // A confirmed ACPI transition with a blocked radio is recoverable
        // without touching either DMA controller. Keep the keyboard and
        // component running but fail any queued network requests.
        if (trace.result != STILL_LOW) stopped(NULL);
        wipe(&station.target, sizeof station.target);
        drop_firmware();
        station.phase = FAILURE;
#else
        stopped(!trace.ack.seen      ? L"Le firmware n'a pas confirmé le mode ACPI"
                : !trace.opened.seen ? L"Le mode ACPI est actif, la radio reste bloquée"
                                     : L"État ACPI ou radio instable");
#endif
    }
    if (!translation_idle()) stopped(L"Protection DMA active ou inconnue. Arrêt par précaution.");
#ifdef IWM_APP
    // Optional. The UI is already mounted and the radio has passed the
    // ACPI and remapping checks. A missing mouse must never block Wi-Fi.
    if (station.phase != FAILURE && mouse_host.mapped && !mouse_start()) mouse_stop();
#endif
#if IWM_HEADLESS
    // The application owns the display for the whole session, including
    // during connection failures. Only the power control can interrupt it.
    while (!control && station.phase != TURN_OFF) {
        mouse_service();
        app_step();
        if (control) break;
        background_station_tick();
        dd_iodelay(500);
    }
#else
    int last = -1;
    for (;;) {
#ifdef IWM_APP
        // Never re-enter port configuration from an Intel wait callback.
        // While waiting for a device, keep the app and DHCP running.
        u32 old_stage = mouse_diag.stage;
        mouse_service();
        if (!visible && old_stage != mouse_diag.stage && station.phase == CHOOSE) station.redraw = 1;
        if (!visible && session_ready()) enter_app();
        if (visible) {
            app_step();
            if (control == EXIT_KEY) break;
            if (control == RESCAN) {
                pause_app();
                control = 0;
                station_tick(RESCAN);
            } else {
                background_station_tick();
                // A driver wait can deliver F4 or a shutdown request in the
                // same tick as a failure. Handle it before hiding the app.
                if (control == EXIT_KEY || station.phase == TURN_OFF) break;
                if (control == RESCAN) continue;
                if (station.phase == CHOOSE || station.phase == FAILURE ||
                    (station.no_dhcp && !session_ready()))
                    pause_app();
            }
            last = -1;
            if (station.phase == TURN_OFF) break;
            dd_iodelay(500);
            continue;
        }
        // Discard reports in the keyboard-only picker, including clicks.
        if (mouse.sample.connected && !mouse_poll().connected && station.phase == CHOOSE) station.redraw = 1;
#endif
        if (station.redraw) {
            station_view();
            last = -1;
        }
        u32 elapsed = dd_ms() - station.activity;
        int left = elapsed >= IDLE_MS ? 0 : (IDLE_MS - elapsed + 999) / 1000;
        if (left != last) footer(left);
        last = left;
        int key = translate_key(read_keyboard(), station.fr);
        station_tick(key);
        if (station.phase == TURN_OFF) break;
        dd_iodelay(500);
    }
#endif
#ifdef IWM_APP
    mouse_stop();
    if (mounted) client.step(&link, SESSION_STOP, (Key){0}, 0);
#endif
    station_close();
    power_down();
}

static Text check_final_map(const void *map, u64 size, u64 stride) {
    if (!dma_map_ok(map, size, stride, hardware, (u64)fb.base, 4ull * fb.stride * fb.height))
        return L"Réservation DMA invalide";
#ifdef IWM_APP
    mouse_host.mapped = mouse_host.dma && mouse_map_ok(map, size, stride);
    if (mouse_host.dma && !mouse_host.mapped) {
        mouse_stage(7, L"Souris USB / carte mémoire ou protection DMA incompatible");
    }
#endif
    return NULL;
}
#include "handoff.h"

Status efi_main(Handle handle, System *system) {
    image = image_handle = handle;
    st = system;
    boot = bs = st->boot;
    if (!bs || !bs->map || !bs->pages[0] || !bs->pages[1] || !bs->exit_services || !bs->stall || !bs->wait ||
        !st->input || !st->input->ready || !st->input->read || !screen_init()) {
#if !IWM_HEADLESS
        if (st->output && st->output->print)
            st->output->print(st->output, L"VueFI: GOP RGB/BGR et clavier UEFI requis.\r\n");
#endif
        return UNSUPPORTED;
    }
    if (st->output && st->output->show) st->output->show(st->output, 0);
    if (!runtime_ready()) return decline(L"Arrêt par le firmware indisponible");
    Text problem = check_board();
    if (problem) return decline(problem);
    Loaded *app = protocol(handle, &loaded_id);
#ifdef IWM_APP
    if (!client_present(app)) return decline(L"Démarre EFI/BOOT/BOOTX64.EFI avec la station associée");
#endif
    if (!app || !app->device || read_firmware(app->device))
        return decline(L"Microcode EFI/IWM9.UC absent ou invalide");
#if IWM_HEADLESS
    if (!load_profile(&station.target)) return decline(NULL);
#else
    if (!select_mode()) return decline(NULL);
    if (!automatic) {
        heading(L"Préparation de la radio");
        line(0, 6, L"Vérification de la carte et de la mémoire réservée.", FG);
        line(0, 8, L"Passage en mode ACPI et vérification de la stabilité radio.", SUB);
    }
#endif
    if (!calibrate()) return decline(L"Horloge instable");
    u64 address = 0xffffffffull;
    if (((Reserve)bs->pages[0])(1, 2, DMA_PAGES, &address))
        return decline(L"4 Mio contigus sous 4 Gio requis pour la radio");
    hardware.dma = address;
    if (!address || address > 0x100000000ull - DMA_BYTES || (address & 4095))
        return decline(L"Mémoire DMA indisponible");
#ifdef IWM_APP
    int have_mouse_controller = mouse_probe();
#endif
    problem = check_board();
    if (problem) return decline(problem);
#ifdef IWM_APP
    problem = prepare_client();
    if (problem) return decline(problem);
    if (have_mouse_controller) {
        address = 0xffffffffull;
        if (!((Reserve)bs->pages[0])(1, 2, MOUSE_PAGES, &address)) mouse_host.dma = address;
        if (mouse_host.dma)
            mouse_stage(6, L"Souris USB / en attente du passage ACPI");
        else
            mouse_stage(6, L"Souris USB / mémoire DMA indisponible");
    }
#endif
    return handoff();
}
