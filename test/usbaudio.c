// Simulated USB I/O transport. The class driver, descriptor parser and
// 48 kHz packet boundaries are the same ones used by the firmware build.
#include <assert.h>
#include "base.h"
#include "efi.h"
#define USE_MEDIA 1
static u32 audio_clock;
static void audio_mix(short *dst, int frames, int offset) {
    for (int i = 0; i < frames; i++) {
        dst[2 * i] = offset + i + 1;
        dst[2 * i + 1] = -dst[2 * i];
    }
}
#include "output.h"
static u8 descriptors[] = {9,    2,    61, 0, 2, 1, 0,  0x80, 50, 9, 4, 1, 0, 0,    1,    2, 0, 0, 9, 4,  1,
                           1,    1,    1,  2, 0, 0, 7,  0x24, 1,  1, 0, 1, 0, 11,   0x24, 2, 1, 2, 2, 16, 1,
                           0x80, 0xbb, 0,  9, 5, 1, 13, 192,  0,  1, 0, 0, 7, 0x25, 1,    0, 0, 0, 0};
static int alt, submitted, closed, ticks, detached, refuse, pcm, claimed;
static Status iface(Usb *io, u8 *bytes) {
    memcpy(bytes, descriptors + 9 + 9 * alt, 9);
    return 0;
}
static Status config(Usb *io, u8 *bytes) {
    memcpy(bytes, descriptors, 9);
    return 0;
}
static Status device_info(Usb *io, u8 *bytes) {
    bytes[3] = 1;
    bytes[17] = 1;
    return 0;
}
static Status control(Usb *io, UsbRequest *r, u32 dir, u32 timeout, void *data, u64 length, u32 *error) {
    assert(!detached && timeout == 100 && !*error);
    if (r->request == 6) {
        assert(r->type == 128 && r->value == 512 && dir == 0 && length == sizeof descriptors);
        memcpy(data, descriptors, length);
    } else {
        assert(claimed && r->request == 11 && r->index == 1 && r->type == 1 && dir == 2 && !length);
        assert(r->value == !alt);
        alt = r->value;
    }
    return 0;
}
static Status send(Usb *io, u8 ep, void *bytes, u64 length, u32 *error) {
    assert(alt && claimed && ep == 1 && length == 192 && !detached);
    submitted++;
    short *p = bytes;
    for (int i = 0; i < 48; i++) {
        assert(p[2 * i] == (pcm ? pcm + i : 0) && p[2 * i + 1] == -p[2 * i]);
    }
    if (pcm) pcm += 48;
    return refuse ? 0x8000000000000003ULL : 0;
}
static Usb speaker = {
    .interface = iface, .config = config, .descriptor = device_info, .control = control, .iso = send};
static Status resolve(Handle h, const Guid *g, void **out) {
    assert(h == &speaker && g == &usb_id);
    *out = h;
    return detached;
}
static Status open(Handle h, const Guid *g, void **out, Handle agent, Handle owner, u32 flags) {
    assert(!claimed && h == owner && flags == 0x10);
    claimed = 1;
    return resolve(h, g, out);
}
static Status close(Handle h, const Guid *g, Handle agent, Handle owner) {
    assert(claimed && h == owner && h == &speaker);
    claimed = 0;
    closed++;
    return 0;
}
static Status check_event(Handle event) {
    return ++ticks < 6;
}
int main(void) {
    static Boot boot = {
        .check = check_event, .open_protocol = open, .close_protocol = close, .protocol = resolve};
    bs = &boot;
    UsbSpeaker port = {0};
    u8 copy[sizeof descriptors];
    assert(usb_audio_route(descriptors, sizeof descriptors, 1, &port));
    assert(port.endpoint == 1 && port.alt == 1 && port.number == 1);
    for (int i = 0; i < COUNT(copy); i++) {
        memcpy(copy, descriptors, sizeof descriptors);
        copy[2] = i;
        assert(!usb_audio_route(copy, i, 1, &port));
    }
    int bad[] = {18, 23, 26 - 2, 32, 38, 40, 44, 47, 48, 49, 51, 53, 54, 56};
    for (int i = 0; i < COUNT(bad); i++) {
        memcpy(copy, descriptors, sizeof descriptors);
        copy[bad[i]] ^= 128;
        assert(!usb_audio_route(copy, sizeof copy, 1, &port));
    }
    refuse = 1;
    assert(!usb_audio_claim(&speaker));
    assert(!alt && !claimed && submitted == 1 && closed == 1);
    refuse = 0;
    assert(usb_audio_claim(&speaker));
    assert(!alt && claimed && submitted == 2);
    uac.selected = 1;
    pump_audio();
    assert(alt && !uac.error);
    Handle events[2] = {&ticks, 0};
    u64 which = 2;
    pcm = 1;
    assert(usb_audio_wait(events, &which) && which == 0 && submitted == 7);
    assert(device_elapsed(20) == 5 && !uac.delivered);
    stop_audio();
    assert(!alt && claimed);
    pump_audio();
    detached = 1;
    ticks = 0;
    assert(!usb_audio_wait(events, &which) && uac.error && submitted == 7);
    usb_audio_close();
    assert(closed == 2 && !claimed && !uac.io);
    return 0;
}
