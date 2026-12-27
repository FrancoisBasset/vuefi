/* SPDX-License-Identifier: GPL-2.0-only */
#include "driver.h"
#include "uefi/name.h"

static Handle timer, exit_event;
static int published, linked;
static Text diagnostic;
static u16 detail[96];

Text description(void) {
    return diagnostic ? diagnostic : L"Intel Wireless-AC 9560";
}
void reset_error(void) {
    diagnostic = NULL;
}
void report(Text reason) {
    diagnostic = reason;
}
static void hex(unsigned *i, u32 v, int width) {
    for (int j = width - 1; j >= 0; --j)
        detail[(*i)++] = "0123456789ABCDEF"[(v >> (j * 4)) & 15];
}
void dd_err(const char *why, ULONG value) {
    if (diagnostic) return;
    unsigned i = 0;
    for (const char *s = "9560 "; *s; ++s)
        detail[i++] = *s;
    hex(&i, g_hw_state, 2);
    detail[i++] = ' ';
    hex(&i, value, 8);
    detail[i++] = ' ';
    while (i + 1 < COUNT(detail) && *why)
        detail[i++] = *why++;
    detail[i] = 0;
    report(detail);
}

static Status driver_name(ComponentName *self, const char *language, Text *out) {
    if (!self || !out || !language) return INVALID;
    if (language[0] != 'e' || language[1] != 'n' || language[2]) return UNSUPPORTED;
    *out = L"VueFI Intel Wireless-AC 9560";
    return 0;
}
static Status controller_name(ComponentName *self, Handle controller, Handle child, const char *lang,
                              Text *out) {
    if (controller != image || child) return UNSUPPORTED;
    Status s = driver_name(self, lang, out);
    if (!s) *out = description();
    return s;
}
static ComponentName name = {driver_name, controller_name, "en"};

static void poll_radio(Handle event, void *ctx) {
    service();
}
static void exit_boot(Handle event, void *ctx) {
    quiesce();
}
static void close_events(void) {
    if (timer) boot->close(timer);
    if (exit_event) boot->close(exit_event);
    if (nic.ready) boot->close(nic.ready);
    timer = exit_event = nic.ready = NULL;
}

#define PROTOCOLS &wifi_id, &radio, &supplicant_id, &supplicant, &name_id, &name, NULL

Status publish_snp(void) {
    // At StartImage, firmware may bind MNP to every newly installed SNP.
    // Wait until the first scan has initialized the card and its real MAC.
    if (linked) return 0;
    Status s = boot->install(&image, &snp_id, 0, &nic);
    if (!s)
        linked = 1;
    else
        report(L"9560 cannot publish SNP");
    return s;
}

static Status unload(Handle handle) {
    if (handle != image) return INVALID;
    if (operation_pending() || mode.state) return DENIED;
    if (published) {
        Status s = linked ? boot->uninstall_many(image, &snp_id, &nic, PROTOCOLS)
                          : boot->uninstall_many(image, PROTOCOLS);
        if (s) return s;
        published = linked = 0;
    }
    if (timer) {
        boot->close(timer);
        timer = NULL;
    }
    disconnect_station();
    drop_firmware();
    Status s = release_device();
    if (s) return s;
    close_events();
    return 0;
}

Status efi_main(Handle handle, System *system) {
    boot = system->boot;
    image = handle;
    Loaded *loaded = interface(image, &loaded_id);
    if (!loaded || !loaded->device || !boot->install || !boot->install_many || !boot->uninstall_many)
        return UNSUPPORTED;
    Status s = claim_device();
    if (s) return s;
    s = read_firmware(loaded->device);
    if (s == NOT_FOUND) s = ERROR(10); // EFI_VOLUME_CORRUPTED, distinct from a missing PCI function
    if (!s) s = boot->event(0x100, 8, packet_ready, NULL, &nic.ready);
    if (!s) s = boot->event(0x201, 16, exit_boot, NULL, &exit_event);
    if (!s) s = boot->event(0x80000200, 8, poll_radio, NULL, &timer);
    if (!s) s = boot->timer(timer, 1, 50000); // 5 ms, only touches PCI while scanning or joined
    if (!s) s = boot->install_many(&image, PROTOCOLS);
    if (s) {
        close_events();
        drop_firmware();
        release_device();
        return s;
    }
    published = 1;
    loaded->unload = unload;
    return 0;
}
