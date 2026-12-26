#pragma once
#include "hid.h"

// UEFI USB I/O, read-only fallback for HID interfaces without a firmware
// pointer driver. Never change device protocol or claim an interrupt callback.
typedef struct {
    u8 type, request;
    u16 value, index, length;
} UsbRequest;
typedef struct Usb Usb;
struct Usb {
    Status (*control)(Usb *, UsbRequest *, u32, u32, void *, u64, u32 *);
    void *bulk, *async;
    Status (*interrupt)(Usb *, u8, void *, u64 *, u64, u32 *);
    void *iso, *iso_async, *descriptor;
    Status (*config)(Usb *, u8 *);
    Status (*interface)(Usb *, u8 *);
    Status (*endpoint)(Usb *, u8, u8 *);
};
static const Guid usb_id = {0x2b2f68d6, 0x0cd2, 0x44cf, {0x8e, 0x8b, 0xbb, 0xa2, 0x0b, 0x1b, 0x5b, 0x75}};
typedef struct {
    HidReport layout;
    u8 endpoint, packet;
} UsbMouse;

static int usb_get(Usb *usb, UsbRequest request, u8 *data) {
    u32 error = 0;
    memset(data, 0, request.length);
    return !usb->control(usb, &request, 0, 100, data, request.length, &error) && !error;
}

// Asking for an oversized report descriptor can fail on a short USB
// transfer. Get its actual length from the selected interface's HID descriptor.
static int report_length(const u8 *config, int length, const u8 *iface) {
    int selected = 0;
    for (int i = 0; i + 2 <= length;) {
        const u8 *d = config + i;
        if (d[0] < 2 || d[0] > length - i) return 0;
        if (d[1] == 4) selected = d[0] >= 9 && d[2] == iface[2] && d[3] == iface[3];
        if (selected && d[1] == 0x21 && d[0] >= 9) {
            for (int j = 0; j < d[5] && 9 + j * 3 <= d[0]; ++j)
                if (d[6 + j * 3] == 0x22) return d[7 + j * 3] | (d[8 + j * 3] << 8);
        }
        i += d[0];
    }
    return 0;
}
static int usb_layout(Usb *usb, const u8 *iface, HidReport *layout) {
    if (iface[6] == 1 && iface[7] == 2) {
        u8 mode;
        if (usb_get(usb, (UsbRequest){0xa1, 3, 0, iface[2], 1}, &mode) && !mode) {
            // The firmware selected the fixed, three-byte HID boot protocol.
            *layout = (HidReport){.x = {8, 8, -127, 127, 1},
                                  .y = {16, 8, -127, 127, 1},
                                  .left = {0, 1, 0, 1, 0},
                                  .right = {1, 1, 0, 1, 0},
                                  .bytes = 3};
            return 1;
        }
    }
    static u8 buffer[4096];
    u8 config[9];
    if (usb->config(usb, config)) return 0;
    int total = config[2] | (config[3] << 8);
    if (total < 9 || total > COUNT(buffer)) return 0;
    if (!usb_get(usb, (UsbRequest){0x80, 6, 0x0200, 0, (u16)total}, buffer) || buffer[5] != config[5])
        return 0;
    int length = report_length(buffer, total, iface);
    if (length <= 0 || length > COUNT(buffer)) return 0;
    return usb_get(usb, (UsbRequest){0x81, 6, 0x2200, iface[2], (u16)length}, buffer) &&
           hid_layout(buffer, length, layout);
}
static int usb_mouse(Usb *usb, UsbMouse *mouse) {
    u8 iface[9], ep[7];
    if (usb->interface(usb, iface) || iface[5] != 3 || iface[7] == 1) return 0;
    for (int i = 0; i < iface[4]; ++i) {
        if (usb->endpoint(usb, (u8)i, ep) || !(ep[2] & 128) || (ep[3] & 3) != 3 || ep[4] > 64 || ep[4] < 3 ||
            ep[5])
            continue;
        mouse->endpoint = ep[2];
        mouse->packet = ep[4];
        return usb_layout(usb, iface, &mouse->layout) && mouse->layout.bytes <= mouse->packet;
    }
    return 0;
}
static int usb_sample(Usb *usb, const UsbMouse *mouse, Sample *s) {
    u8 report[64];
    u64 length = mouse->packet;
    u32 error = 0;
    if (usb->interrupt(usb, mouse->endpoint, report, &length, 12, &error) || error || length > mouse->packet)
        return 0;
    return hid_sample(&mouse->layout, report, (int)length, s);
}
