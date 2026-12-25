#pragma once
// Some OVMF builds publish only the empty console pointer proxy. The QEMU
// USB boot mouse in "vuefi run" also exposes its reports via EFI_USB_IO.
// Restrict this fallback to the emulated 0627:0001 mouse. No HID mode changes,
// async callbacks, port writes, or controller resets are needed.
typedef struct Usb Usb;
struct Usb {
    void *control, *bulk, *async;
    Status (*interrupt)(Usb *, u8, void *, u64 *, u64, u32 *);
    void *iso, *iso_async;
    Status (*descriptor)(Usb *, u8 *);
    void *config;
    Status (*interface)(Usb *, u8 *);
    Status (*endpoint)(Usb *, u8, u8 *);
};
static const Guid usb_id = {0x2b2f68d6, 0x0cd2, 0x44cf, {0x8e, 0x8b, 0xbb, 0xa2, 0x0b, 0x1b, 0x5b, 0x75}};
static Handle qemu_mouse;
static u8 endpoint, packet;
static void find_usb_mouse(void) {
    Handle *list = 0;
    u64 total = 0;
    qemu_mouse = 0;
    if (bs->handles(2, &usb_id, 0, &total, &list)) return;
    for (u64 i = 0; i < total && !qemu_mouse; ++i) {
        Usb *usb = protocol(list[i], &usb_id);
        u8 d[18], iface[9], ep[7];
        if (!usb || usb->descriptor(usb, d) || d[8] != 0x27 || d[9] != 6 || d[10] != 1 || d[11]) continue;
        if (usb->interface(usb, iface) || iface[5] != 3 || iface[6] != 1 || iface[7] != 2) continue;
        if (protocol(list[i], &pointer_id)) continue;
        if (usb->endpoint(usb, 0, ep) || !(ep[2] & 128) || (ep[3] & 3) != 3 || ep[4] > 64 || ep[4] < 3 ||
            ep[5])
            continue;
        qemu_mouse = list[i];
        endpoint = ep[2];
        packet = ep[4];
    }
    bs->free(list);
}
static int usb_motion(Motion *m) {
    if (!qemu_mouse) return 0;
    Usb *usb = protocol(qemu_mouse, &usb_id);
    signed char report[64];
    u64 length = packet;
    u32 status;
    if (!usb || usb->interrupt(usb, endpoint, report, &length, 12, &status) || status || length < 3) return 0;
    *m = (Motion){.dx = report[1], .dy = report[2], .left = report[0] & 1};
    return 1;
}
