#pragma once
#include "../usbio.h"
#include "../codec.h"
#include "stack.h"

// USB Remote NDIS 1.0, Ethernet only. Opt in via preferredInterface.
// Use the active configuration exclusively. Do not reset a USB device,
// switch functions or disconnect any firmware driver. x64 is little-endian.
enum {
    RNDIS_BUFFER = 2048,
    RNDIS_PACKET = 1,
    RNDIS_INIT = 2,
    RNDIS_HALT = 3,
    RNDIS_QUERY = 4,
    RNDIS_SET = 5,
    RNDIS_KEEPALIVE = 8,
    RNDIS_FILTER = 0x0001010e,
    RNDIS_CURRENT = 0x01010102
};
typedef struct {
    Usb *ctrl, *data;
    Handle control_handle, data_handle;
    u8 index, notification, in, out, mac[6];
    u32 serial, tick, limit, packet_size;
    int initialized, failed;
    u32 response[256], tx[RNDIS_BUFFER / 4], rx[RNDIS_BUFFER / 4];
} UsbLink;
static UsbLink tether;
static Text tether_error;
static int tether_present;

// Match a CDC Union's control and data interfaces by the physical USB
// port path. Two identical device IDs on different ports are unrelated.
static int rndis_pair(const u8 *a, const u8 *b, u8 control, u8 data) {
    if (!a || !b || control == data) return 0;
    for (int i = 0; i < 64; i++) {
        unsigned n = a[2] | a[3] << 8;
        if (n < 4 || n > 256 || memcmp(a, b, 4) || a[0] == 127) return 0;
        if (n == 6 && a[0] == 3 && a[1] == 5 && a[6] == 127 && b[6] == 127)
            return a[4] == b[4] && a[5] == control && b[5] == data && a[7] == 255 && b[7] == 255;
        if (memcmp(a, b, n)) return 0;
        a += n;
        b += n;
    }
    return 0;
}
static int rndis_data_index(const u8 *config, int size, u8 control) {
    if (size < 9 || config[0] != 9 || config[1] != 2 || (config[2] | config[3] << 8) != size) return -1;
    int target = -1, current = 0;
    for (int i = 9; i < size;) {
        const u8 *d = config + i;
        if (size - i < 2 || d[0] < 2 || d[0] > size - i) return -1;
        if (d[1] == 4) {
            if (d[0] < 9) return -1;
            current = d[2] == control && !d[3];
        } else if (current && d[1] == 0x24 && d[0] >= 3 && d[2] == 6) {
            if (d[0] != 5 || d[3] != control || d[4] == control || target != -1) return -1;
            target = d[4];
        }
        i += d[0];
    }
    return target;
}
static int rndis_active_config(Usb *ctrl, u8 index) {
    u8 device_desc[18], config[9], bytes[1024];
    if (!ctrl->config || !ctrl->descriptor || ctrl->config(ctrl, config) ||
        ctrl->descriptor(ctrl, device_desc) || !device_desc[17] || device_desc[17] > 8)
        return -1;
    int length = config[2] | config[3] << 8;
    if (length < 9 || length > sizeof bytes) return -1;
    for (int i = 0; i < device_desc[17]; i++) {
        UsbRequest request = {0x80, 6, 0x0200 + i, 0, 9};
        if (!usb_get(ctrl, request, bytes) || memcmp(config, bytes, 9)) continue;
        request.length = length;
        if (usb_get(ctrl, request, bytes) && !memcmp(config, bytes, 9))
            return rndis_data_index(bytes, length, index);
    }
    return -1;
}
static int rndis_endpoint(Usb *usb, u8 index, int attributes, u8 *endpoint, u32 *packet_size) {
    u8 d[7];
    if (!usb->endpoint || usb->endpoint(usb, index, d) || d[0] < 7 || d[1] != 5 || !(d[2] & 15) ||
        (d[2] & 0x70) || (d[3] & 3) != attributes)
        return 0;
    *packet_size = d[4] | d[5] << 8;
    *endpoint = d[2];
    return 1;
}
static int rndis_live(void) {
    return tether.ctrl && tether.data && protocol(tether.control_handle, &usb_id) == tether.ctrl &&
           protocol(tether.data_handle, &usb_id) == tether.data;
}

// Encapsulated messages use the interrupt endpoint only to announce
// a response. Validate type, transaction ID, bounds and completion code
// before any result is consumed, including when a device sends indications.
static int rndis_request(u32 *message, u32 minimum) {
    if (!rndis_live()) return 0;
    u32 error = 0;
    message[2] = ++tether.serial;
    UsbRequest send = {0x21, 0, 0, tether.index, message[1]};
    if (tether.ctrl->control(tether.ctrl, &send, 1, 100, message, message[1], &error) || error) return 0;
    if (message[0] == RNDIS_HALT) return 1;
    u32 *r = tether.response;
    for (int attempt = 0; attempt < 4; attempt++) {
        u32 notice[2] = {0};
        u64 received = sizeof notice;
        if (tether.ctrl->interrupt(tether.ctrl, tether.notification, notice, &received, 150, &error) ||
            error || received != sizeof notice || notice[0] != 1)
            return 0;
        // RNDIS requires a 1024-byte control buffer. EDK II UsbBusDxe
        // maps a successful short reply to EFI_DEVICE_ERROR even when
        // UsbStatus is zero. Reject all other errors. Initialize fields
        // to invalid values and validate the message before using it.
        memset(r, 0xff, sizeof tether.response);
        error = 0xffffffffu;
        UsbRequest get = {0xa1, 1, 0, tether.index, sizeof tether.response};
        Status status = tether.ctrl->control(tether.ctrl, &get, 0, 150, r, get.length, &error);
        if (error || (status && status != 0x8000000000000007ULL)) return 0;
        if (r[1] < 16 || r[1] > sizeof tether.response) return 0;
        if (r[0] == 7) continue; // REMOTE_NDIS_INDICATE_STATUS_MSG
        return r[0] == (message[0] | 0x80000000u) && r[1] >= minimum && r[2] == message[2] && !r[3];
    }
    return 0;
}
static void rndis_close(void) {
    if (tether.initialized) {
        u32 halt[] = {RNDIS_HALT, 12, 0};
        rndis_request(halt, 0);
    }
    if (tether.data_handle) bs->close_protocol(tether.data_handle, &usb_id, image_handle, tether.data_handle);
    if (tether.control_handle)
        bs->close_protocol(tether.control_handle, &usb_id, image_handle, tether.control_handle);
    memset(&tether, 0, sizeof tether);
}
static int rndis_start(void) {
    u32 init[] = {RNDIS_INIT, 24, 0, 1, 0, RNDIS_BUFFER};
    u32 *r = tether.response;
    tether_error = L"USB RNDIS initialization failed";
    if (!rndis_request(init, 52)) return 0;
    tether.initialized = 1;
    if (r[4] != 1 || !(r[6] & 1) || r[7] != 0 || r[9] < 1558) return 0;
    tether.limit = r[9];
    u32 query[] = {RNDIS_QUERY, 28, 0, RNDIS_CURRENT, 0, 0, 0};
    tether_error = L"USB RNDIS address unavailable";
    if (!rndis_request(query, 24) || r[4] != 6 || r[5] < 16 || r[5] > r[1] - 14) return 0;
    memcpy(tether.mac, (u8 *)r + 8 + r[5], 6);
    if ((tether.mac[0] & 1) || !memcmp(tether.mac, (u8[6]){0}, 6)) return 0;
    // Directed, broadcast and multicast only. Never request promiscuous mode.
    u32 filter[] = {RNDIS_SET, 32, 0, RNDIS_FILTER, 4, 20, 0, 13};
    tether_error = L"USB RNDIS packet filter refused";
    if (!rndis_request(filter, 16)) return 0;
    tether_error = L"";
    return 1;
}
static int rndis_attach(Handle control, Handle *list, u64 n) {
    u8 iface[9], event;
    u32 packet;
    Usb *ctrl = protocol(control, &usb_id);
    if (!ctrl || !ctrl->control || !ctrl->interface || !ctrl->interrupt || ctrl->interface(ctrl, iface) ||
        iface[3] || iface[4] != 1 ||
        !((iface[5] == 2 && iface[6] == 2 && iface[7] == 255) ||
          (iface[5] == 224 && iface[6] == 1 && iface[7] == 3)))
        return 0;
    tether_present = 1;
    tether_error = L"Unsupported USB RNDIS interfaces";
    if (!rndis_endpoint(ctrl, 0, 3, &event, &packet) || !(event & 128) || packet < 8) return 0;
    u8 index = iface[2];
    int target = rndis_active_config(ctrl, index);
    if (target < 0) return 0;
    const u8 *parent = protocol(control, &path_id);
    for (u64 i = 0; i < n; ++i) {
        if (!rndis_pair(parent, protocol(list[i], &path_id), index, target)) continue;
        Usb *data = protocol(list[i], &usb_id);
        if (!data || !data->bulk || !data->interface || data->interface(data, iface) || iface[2] != target ||
            iface[3] || iface[4] != 2 || iface[5] != 10 || iface[6] || iface[7])
            continue;
        u8 in = 0, out = 0;
        for (int j = 0; j < 2; j++) {
            u8 ep;
            if (!rndis_endpoint(data, j, 2, &ep, &packet) ||
                !(packet == 64 || packet == 512 || packet == 1024))
                return 0;
            if (ep & 128)
                in = ep;
            else {
                out = ep;
                tether.packet_size = packet;
            }
        }
        if (!in || !out) return 0;
        tether_error = L"USB RNDIS interface already in use";
        if (bs->open_protocol(control, &usb_id, (void **)&tether.ctrl, image_handle, control, 0x10)) return 0;
        tether.control_handle = control;
        if (bs->open_protocol(list[i], &usb_id, (void **)&tether.data, image_handle, list[i], 0x10)) return 0;
        tether.data_handle = list[i];
        tether.index = index;
        tether.notification = event;
        tether.in = in;
        tether.out = out;
        return rndis_start();
    }
    return 0;
}
static int rndis_open(const NetOptions *options) {
    Handle *list = 0;
    u64 count = 0;
    tether_present = 0;
    tether_error = L"No USB RNDIS adapter";
    if (bs->handles(2, &usb_id, 0, &count, &list)) return 0;
    int ok = 0;
    for (u64 i = 0; i < count && !ok; ++i) {
        ok = rndis_attach(list[i], list, count);
        if (!ok) rndis_close();
    }
    bs->free(list);
    if (!ok) return 0;
    if (vf_net_begin(tether.mac, 1500, options)) return 1;
    tether_error = L"Cannot start IP over USB";
    return 0;
}

static int rndis_send(const u8 *frame, unsigned bytes) {
    if (!rndis_live() || !tether.initialized || bytes < 14 || bytes > 1514) return 0;
    u32 *packet = tether.tx;
    memset(packet, 0, 44);
    packet[0] = RNDIS_PACKET;
    packet[1] = bytes + 44;
    packet[2] = 36;
    packet[3] = bytes;
    memcpy(packet + 11, frame, bytes);
    u64 length = packet[1];
    if (length % tether.packet_size == 0) ((u8 *)packet)[length++] = 0;
    if (length > tether.limit) return 0;
    u64 n = length;
    u32 error = 0;
    if (tether.data->bulk(tether.data, tether.out, packet, &n, 50, &error) || error || n != length) {
        tether.failed = 1;
        return 0;
    }
    return 1;
}

// A transfer may carry several padded messages. Validate each offset
// against the current message, not against the shared USB receive buffer.
static void rndis_receive(const u32 *words, unsigned length) {
    while (length >= 44) {
        u32 message = words[1], offset = words[2], bytes = words[3];
        if (words[0] != RNDIS_PACKET || message < 44 || message > length || offset < 36 || (offset & 3) ||
            offset > message - 8 || bytes < 14 || bytes > 1514 || bytes > message - 8 - offset)
            return;
        vf_net_input((const u8 *)words + 8 + offset, bytes);
        if (message & 3) return;
        length -= message;
        words += message / 4;
    }
}
static int rndis_tick(int ms) {
    tether.tick += ms;
    if (tether.tick < 4000) return 1;
    tether.tick = 0;
    u32 keep[] = {RNDIS_KEEPALIVE, 12, 0};
    return rndis_request(keep, 16);
}
static int rndis_poll(int budget) {
    if (!rndis_live() || tether.failed) return -1;
    // A one millisecond timeout bounds idle work. A lost device can
    // also return a NAK, so revalidate both handles on every poll.
    for (int i = 0; i < budget && i < 16; ++i) {
        u64 n = sizeof tether.rx;
        u32 error = 0;
        Status s = tether.data->bulk(tether.data, tether.in, tether.rx, &n, 1, &error);
        if (s == 0x8000000000000012ULL || error == 0x10 || error == 0x40) return i;
        if (s || error || n > sizeof tether.rx || tether.failed) return -1;
        if (!n) return i;
        rndis_receive(tether.rx, (unsigned)n);
    }
    return budget;
}
