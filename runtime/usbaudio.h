#pragma once
#include "usbio.h"

// USB Audio Class 1, AS Type I. Only an idle interface with an
// unambiguous full-speed 1 ms stereo PCM OUT pipe is eligible. No
// capture, feedback, resampling, mixer changes or controller takeover.
enum { USB_FRAMES = 48, USB_PCM = USB_FRAMES * 4 };
typedef struct {
    u8 number, alt, endpoint;
} UsbSpeaker;
static struct {
    Handle handle;
    Usb *io;
    UsbSpeaker port;
    int slot, selected, running, error, delivered;
} uac;

// Parse the selected configuration without relying on packed bitfields.
// A malformed trailing descriptor disqualifies even an earlier match.
static int usb_audio_route(const u8 *bytes, int length, u8 number, UsbSpeaker *out) {
    if (length < 9 || bytes[0] != 9 || bytes[1] != 2 || (bytes[2] | (bytes[3] << 8)) != length) return 0;
    int state = 0, alt = 0, endpoint = 0;
    UsbSpeaker result = {0};
    for (int i = 9; i < length;) {
        const u8 *d = bytes + i;
        if (length - i < 2 || d[0] < 2 || d[0] > length - i) return 0;
        i += d[0];
        if (d[1] == 4) {
            if (d[0] < 9) return 0;
            if (state == 5 && !result.alt) result = (UsbSpeaker){number, (u8)alt, (u8)endpoint};
            state = d[2] == number && d[3] && d[4] == 1 && d[5] == 1 && d[6] == 2 && !d[7];
            alt = d[3];
        } else if (state == 1 && d[1] == 0x24 && d[0] >= 7 && d[2] == 1 && d[5] == 1 && !d[6]) {
            state = 2; // AS_GENERAL, PCM
        } else if (state == 2 && d[1] == 0x24 && d[0] == 11 && d[2] == 2 && d[3] == 1 && d[4] == 2 &&
                   d[5] == 2 && d[6] == 16 && d[7] == 1 && d[8] == 0x80 && d[9] == 0xbb && !d[10]) {
            state = 3; // FORMAT_TYPE, 1 fixed 48 kHz rate
        } else if (state == 3 && d[1] == 5 && d[0] == 9 && d[2] > 0 && d[2] < 16 &&
                   (d[3] == 0x09 || d[3] == 0x0d) && d[4] == USB_PCM && !d[5] && d[6] == 1 && !d[8]) {
            endpoint = d[2];
            state = 4;
        } else if (state == 4 && d[1] == 0x25 && d[0] >= 7 && d[2] == 1 && !(d[3] & 3)) {
            state = 5; // No per-endpoint frequency / pitch setup required
        } else
            state = 0;
    }
    if (state == 5 && !result.alt) result = (UsbSpeaker){number, (u8)alt, (u8)endpoint};
    if (result.alt) *out = result;
    return result.alt != 0;
}
static int usb_audio_alt(int enable) {
    if (!uac.io || protocol(uac.handle, &usb_id) != uac.io) {
        sys.usb_audio = L"USB audio disconnected";
        return 0;
    }
    UsbRequest req = {1, 11, enable ? uac.port.alt : 0, uac.port.number, 0};
    u32 error = 0;
    if (uac.io->control(uac.io, &req, 2, 100, 0, 0, &error) || error) {
        sys.usb_audio = L"USB audio interface switch failed";
        return 0;
    }
    uac.running = enable;
    return 1;
}
static void usb_audio_stop(void) {
    if (uac.running && !usb_audio_alt(0)) uac.error = 1;
    uac.delivered = 0;
}
static void usb_audio_close(void) {
    usb_audio_stop();
    if (uac.handle) bs->close_protocol(uac.handle, &usb_id, image_handle, uac.handle);
    memset(&uac, 0, sizeof uac);
    uac.slot = -1;
}
static int usb_audio_send(short *samples) {
    if (!uac.io || protocol(uac.handle, &usb_id) != uac.io) {
        sys.usb_audio = L"USB audio disconnected";
        return 0;
    }
    u32 error = 0;
    Status s = uac.io->iso(uac.io, uac.port.endpoint, samples, USB_PCM, &error);
    if (!s && !error) return 1;
    sys.usb_audio =
        s == 0x8000000000000003ULL ? L"USB audio needs isochronous I/O" : L"USB audio transfer failed";
    return 0;
}
static int usb_audio_claim(Handle handle) {
    Usb *io = protocol(handle, &usb_id);
    u8 iface[9] = {0}, config[9] = {0}, device_info[18] = {0};
    if (!io || !io->interface || io->interface(io, iface) || iface[5] != 1 || iface[6] != 2) return 0;
    if (iface[3] || iface[4]) {
        sys.usb_audio = L"USB audio already in use";
        return 0;
    }
    sys.usb_audio = L"Needs USB Audio 1, stereo 48 kHz";
    if (iface[7] || !io->control || !io->config || !io->descriptor || io->config(io, config) ||
        io->descriptor(io, device_info) || device_info[3] != 1 || device_info[17] != 1)
        return 0;
    // We can only select a single configuration, so its descriptor index
    // is zero. Match bConfigurationValue to the firmware's current one.
    static u8 bytes[4096];
    int length = config[2] | (config[3] << 8);
    if (length < 9 || length > COUNT(bytes) ||
        !usb_get(io, (UsbRequest){0x80, 6, 0x0200, 0, (u16)length}, bytes) || config[5] != bytes[5] ||
        !usb_audio_route(bytes, length, iface[2], &uac.port))
        return 0;
    if (!io->iso) {
        sys.usb_audio = L"USB audio needs isochronous I/O";
        return 0;
    }
    // Never switch an interface owned by another driver. The control
    // endpoint and any neighbouring HID / microphone interfaces stay put.
    if (bs->open_protocol(handle, &usb_id, (void **)&uac.io, image_handle, handle, 0x10)) {
        uac.io = 0;
        sys.usb_audio = L"USB audio already claimed";
        return 0;
    }
    uac.handle = handle;
    short silence[2 * USB_FRAMES] = {0};
    int ok = uac.io == io && usb_audio_alt(1) && usb_audio_send(silence);
    usb_audio_stop();
    if (!ok || uac.error) {
        usb_audio_close();
        return 0;
    }
    sys.usb_audio = L"USB audio ready";
    return 1;
}
static int usb_audio_open(void) {
    Handle *list = 0;
    u64 count = 0;
    uac.slot = -1;
    sys.usb_audio = L"No USB audio interface";
    if (!bs->handles || bs->handles(2, &usb_id, 0, &count, &list)) return 0;
    int ok = 0;
    for (u64 i = 0; i < count && !ok; i++)
        ok = usb_audio_claim(list[i]);
    if (list) bs->free(list);
    return ok;
}
#if USE_MEDIA
static void usb_audio_pump(void) {
    if (!uac.running && !uac.error && !usb_audio_alt(1)) uac.error = 1;
}
// Submit 1 ms of audio only while the UI would otherwise sleep. Poll the
// input/timer events before each packet and bound the work per iteration.
// This avoids callbacks into unloaded code and limits latency on removal.
static int usb_audio_wait(Handle *events, u64 *which) {
    for (int i = 0; i < 24 && uac.running && !uac.error; i++) {
        if (!bs->check(events[0])) {
            *which = 0;
            return 1;
        }
        if (events[1] && !bs->check(events[1])) {
            *which = 1;
            return 1;
        }
        short pair[2 * USB_FRAMES];
        audio_mix(pair, USB_FRAMES, uac.delivered * USB_FRAMES);
        if (!usb_audio_send(pair)) {
            uac.error = 1;
            break;
        }
        ++uac.delivered;
    }
    return 0;
}
#endif
