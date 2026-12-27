#pragma once
// EFI_USB_IO_PROTOCOL from UEFI chapter 17. Revalidate each interface
// through the handle database before use. Removable devices may vanish.
typedef struct {
    u8 type, request;
    u16 value, index, length;
} UsbRequest;
typedef struct Usb Usb;
struct Usb {
    Status (*control)(Usb *, UsbRequest *, u32, u32, void *, u64, u32 *);
    Status (*bulk)(Usb *, u8, void *, u64 *, u64, u32 *);
    void *async;
    Status (*interrupt)(Usb *, u8, void *, u64 *, u64, u32 *);
    Status (*iso)(Usb *, u8, void *, u64, u32 *);
    void *iso_async;
    Status (*descriptor)(Usb *, u8 *);
    Status (*config)(Usb *, u8 *);
    Status (*interface)(Usb *, u8 *);
    Status (*endpoint)(Usb *, u8, u8 *);
};
static const Guid usb_id = {0x2b2f68d6, 0x0cd2, 0x44cf, {0x8e, 0x8b, 0xbb, 0xa2, 0x0b, 0x1b, 0x5b, 0x75}};

static int usb_get(Usb *usb, UsbRequest request, u8 *data) {
    u32 error = 0;
    memset(data, 0, request.length);
    return !usb->control(usb, &request, 0, 100, data, request.length, &error) && !error;
}
