#pragma once
#include "../local-image.h"
#include "../uefi/name.h"

// Keep the application independent from driver internals. Use firmware
// LoadImage so platform security policy also applies to the companion.
static Handle intel_image;
static Text intel_problem;
static u16 intel_message[96];
static Text intel_detail(Text fallback) {
    if (intel_problem) return intel_problem;
    if (!intel_image) return fallback;
    ComponentName *name = protocol(intel_image, &name_id);
    Text info = 0;
    if (name && name->controller && !name->controller(name, intel_image, 0, "en", &info) && info && *info &&
        !equal(info, L"Intel Wireless-AC 9560")) {
        copy(intel_message, info, COUNT(intel_message));
        return intel_message;
    }
    return fallback;
}

static int intel_load(void) {
    if (intel_image) return 1;
    // The target and companion files belong to this boot. A startup scan
    // should not run a failed driver entry point for a second time.
    if (intel_problem) return 0;
    Loaded *app = protocol(image_handle, &loaded_id);
    Handle child;
    Status s = load_local_image(app ? app->device : 0, L"\\EFI\\IWM9560.EFI", &child);
    if (s) {
        intel_problem = s == 0x800000000000001aULL || s == 0x800000000000000fULL
                            ? L"Firmware blocked IWM9560.EFI"
                            : L"Cannot load EFI/IWM9560.EFI";
        return 0;
    }
    s = bs->start(child, 0, 0);
    // UEFI reclaims a driver image whose entry point returns an error.
    if (s) {
        intel_problem = s == 0x800000000000000eULL   ? L"Intel 9560 A370/0034 rev 10 not found"
                        : s == 0x800000000000000fULL ? L"Intel 9560 already in use"
                        : s == 0x800000000000000aULL ? L"Missing EFI/IWM9.UC"
                        : s == 0x800000000000001aULL ? L"Invalid Intel firmware EFI/IWM9.UC"
                        : s == 0x8000000000000009ULL ? L"Not enough memory for Intel 9560"
                                                     : L"Cannot start IWM9560.EFI";
        return 0;
    }
    intel_image = child;
    return 1;
}
static void intel_unload(void) {
    if (!intel_image) return;
    if (bs->unload(intel_image))
        intel_problem = L"9560 cannot unload driver - restart required";
    else
        intel_image = 0;
}
