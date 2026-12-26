#pragma once
#include "ac97.h"
#include "hda.h"
static void open_audio(void) {
    sys.audio = dac_open() || hd_open();
    sys.audio_device = dac.owned ? L"AC97" : hd.prepared ? L"Intel HD Audio" : L"Unavailable";
}
static void close_audio(void) {
    dac_close();
    hd_close();
}
#if USE_MEDIA
static void stop_audio(void) {
    if (hd.prepared)
        hd_stop();
    else
        dac_stop();
}
static int device_elapsed(int wall) {
    return hd.prepared ? hd_elapsed(wall) : dac_elapsed(wall);
}
static void pump_audio(void) {
    if (hd.prepared)
        hd_pump();
    else
        dac_pump();
}
#endif
