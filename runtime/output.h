#pragma once
#include "ac97.h"
#include "hda.h"
#include "audioio.h"
#include "usbaudio.h"
static void open_audio(void) {
    sys.audio_failure = 0;
    sys.audio = firmware_open() || dac_open() || hd_open();
    sys.audio_device = firmware_audio.driver ? L"UEFI Audio I/O"
                       : dac.owned           ? L"AC97"
                       : hd.prepared         ? (hd.vendor == 0x1022 ? L"AMD HD Audio" : L"Intel HD Audio")
                                             : L"Unavailable";
#if USE_OUTPUTS
    init_outputs();
    test_transfer_ms = -1;
    if (firmware_audio.driver) {
        for (int i = 0; i < firmware_audio.count; i++) {
            FirmwarePort port = firmware_audio.ports[i];
            output_add(firmware_output_name(port.kind), sys.audio_device, port.rate, port.index, 0,
                       i == firmware_audio.selected);
        }
    }
    if (dac.owned) output_add(L"Line out", L"AC97", 48000, 0, 0, 1);
    if (hd.prepared) {
        for (int i = 0; i < hd.routes; ++i) {
            Route r = hd.paths[i];
            Text label = r.kind == 2 ? L"Headphones" : r.kind == 1 ? L"Speakers" : L"Line out";
            output_add(label, sys.audio_device, r.format & 0x4000 ? 44100 : 48000, r.pin, r.plugged, i == 0);
        }
    }
    sys.usb_audio = L"No free USB audio slot";
    if (output_count < OUTPUT_LIMIT && usb_audio_open()) {
        uac.selected = !sys.audio;
        uac.slot = output_count;
        output_add(L"USB speakers", L"USB Audio", 48000, uac.port.endpoint, 1, uac.selected);
        if (uac.selected) {
            sys.audio = 1;
            sys.audio_device = L"USB Audio";
        }
    }
#else
    if (!sys.audio && usb_audio_open()) {
        sys.audio = uac.selected = 1;
        sys.audio_device = L"USB Audio";
    }
#endif
}
static void close_audio(void) {
    usb_audio_close();
    firmware_close();
    dac_close();
    hd_close();
#if USE_OUTPUTS
    init_outputs();
#endif
}
#if USE_OUTPUTS
static void select_output(int index) {
    check((u32)index < (u32)output_count, L"Select an available output");
    if (fault || index == current_output) return;
    int usb = uac.io && index == uac.slot;
    if (usb) {
        firmware_stop();
#if USE_MEDIA
        if (hd.prepared) hd_stop();
        if (dac.owned) dac_stop();
#endif
    } else {
        if (uac.selected) usb_audio_stop();
        if (firmware_audio.driver && !firmware_configure(index)) {
            sys.status = L"Firmware refused audio output";
            return;
        }
        if (hd.prepared) hd_select(index);
        if (hd.error) return;
    }
    uac.selected = usb;
    sys.audio_device = outputs[index].driver;
    for (int i = 0; i < output_count; ++i)
        outputs[i].active = i == index;
    current_output = index;
    test_transfer_ms = -1;
    test_frames = 0;
    ++audio_revision;
}
static void refresh_outputs(void) {
    if (fault) return;
    close_audio();
#if USE_DEVICES
    scan_hardware();
#endif
    open_audio();
    ++audio_revision;
}
#endif
#if USE_MEDIA
static void stop_audio(void) {
    if (uac.selected)
        usb_audio_stop();
    else if (firmware_audio.driver)
        firmware_stop();
    else if (hd.prepared)
        hd_stop();
    else
        dac_stop();
}
static int device_elapsed(int wall) {
    if (uac.selected) {
        int elapsed = uac.delivered;
        uac.delivered = 0;
#if USE_OUTPUTS
        if (!uac.error) test_progress(elapsed);
#endif
        return elapsed && wall < 100 ? elapsed : wall;
    }
    if (firmware_audio.driver) return wall;
    int elapsed = hd.prepared ? hd_elapsed(wall) : dac_elapsed(wall);
#if USE_OUTPUTS
    if (hd.prepared ? hd.running && !hd.error : dac.running && !dac.error) test_progress(elapsed);
#endif
    return elapsed;
}
static void pump_audio(void) {
    if (uac.selected)
        usb_audio_pump();
    else if (firmware_audio.driver)
        firmware_pump();
    else if (hd.prepared)
        hd_pump();
    else
        dac_pump();
}
#endif
