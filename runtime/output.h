#pragma once
#include "ac97.h"
#include "hda.h"
#include "audioio.h"
static void open_audio(void) {
    sys.audio = firmware_open() || dac_open() || hd_open();
    sys.audio_device = firmware_audio.driver ? L"UEFI Audio I/O"
                       : dac.owned           ? L"AC97"
                       : hd.prepared         ? (hd.vendor == 0x1022 ? L"AMD HD Audio" : L"Intel HD Audio")
                                             : L"Unavailable";
#if USE_OUTPUTS
    init_outputs();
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
#endif
}
static void close_audio(void) {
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
    if (firmware_audio.driver && !firmware_configure(index)) {
        sys.status = L"Firmware refused audio output";
        return;
    }
    if (hd.prepared) hd_select(index);
    if (hd.error) return;
    for (int i = 0; i < output_count; ++i)
        outputs[i].active = i == index;
    current_output = index;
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
    if (firmware_audio.driver)
        firmware_stop();
    else if (hd.prepared)
        hd_stop();
    else
        dac_stop();
}
static int device_elapsed(int wall) {
    return firmware_audio.driver ? wall : hd.prepared ? hd_elapsed(wall) : dac_elapsed(wall);
}
static void pump_audio(void) {
    if (firmware_audio.driver)
        firmware_pump();
    else if (hd.prepared)
        hd_pump();
    else
        dac_pump();
}
#endif
