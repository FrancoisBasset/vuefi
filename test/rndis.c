// The control and bulk channels emulate just one USB transaction at a time.
// The real descriptor walker and Remote NDIS framing run without a host NIC.
#include <assert.h>
#include "base.h"
#include "efi.h"
#include "net/stack.h"
#include "net/rndis.h"

static Usb command, data;
static int missing, reply_type, reply_id, reply_bytes, sent, frames;
static u32 transfer_error;
static Status completion;
static Status locate(Handle h, const Guid *id, void **result) {
    assert(id == &usb_id);
    if (missing) return 1;
    *result = h;
    return 0;
}
static Status control(Usb *io, UsbRequest *r, u32 dir, u32 timeout, void *buffer, u64 n, u32 *error) {
    u32 *words = buffer;
    assert(io == &command && n == r->length && r->index == 1);
    if (r->type == 0x21) {
        assert(dir == 1 && r->request == 0 && n == 12 && words[0] == RNDIS_KEEPALIVE);
        *error = 0;
        return 0;
    }
    assert(dir == 0 && r->type == 0xa1 && r->request == 1 && n == 1024);
    words[0] = 0x80000000u | reply_type;
    words[1] = reply_bytes;
    words[2] = tether.serial + reply_id;
    words[3] = 0;
    *error = transfer_error;
    return completion;
}
static Status notify(Usb *io, u8 ep, void *data, u64 *n, u64 timeout, u32 *error) {
    assert(io == &command && ep == 0x81 && *n == 8);
    *(u32 *)data = 1;
    *error = 0;
    return 0;
}
static Status bulk(Usb *io, u8 ep, void *bytes, u64 *n, u64 timeout, u32 *error) {
    assert(io == &data && ep == 2 && *n == 65);
    const u32 *w = bytes;
    assert(w[0] == 1 && w[1] == 64 && w[2] == 36 && w[3] == 20 && !((u8 *)bytes)[64]);
    assert(((u8 *)bytes)[44] == 73);
    *error = 0;
    ++sent;
    return 0;
}
void vf_net_input(const void *frame, unsigned bytes) {
    assert(bytes == 20 && *(const u8 *)frame == 73);
    ++frames;
}
static void check_descriptors(void) {
    u8 config[] = {9, 2, 23, 0, 2, 1, 0, 0x80, 50, 9, 4, 0, 0, 1, 2, 2, 255, 0, 5, 0x24, 6, 0, 1};
    assert(rndis_data_index(config, 23, 0) == 1);
    assert(rndis_data_index(config, 23, 2) < 0);
    for (int i = 0; i < 23; i++)
        assert(rndis_data_index(config, i, 0) < 0);
    config[18] = 7;
    assert(rndis_data_index(config, 23, 0) < 0);
    config[18] = 0;
    assert(rndis_data_index(config, 23, 0) < 0);
    config[18] = 5;
    config[22] = 0;
    assert(rndis_data_index(config, 23, 0) < 0);
    u8 a[] = {3, 5, 6, 0, 2, 0, 127, 255, 4, 0}, b[] = {3, 5, 6, 0, 2, 1, 127, 255, 4, 0};
    assert(rndis_pair(a, b, 0, 1) && !rndis_pair(b, a, 0, 1));
    b[4] = 3;
    assert(!rndis_pair(a, b, 0, 1));
    b[2] = 0;
    assert(!rndis_pair(a, b, 0, 1));
}
int main(void) {
    check_descriptors();
    Boot boot = {.protocol = locate};
    bs = &boot;
    command.control = control;
    command.interrupt = notify;
    data.bulk = bulk;
    tether.ctrl = tether.control_handle = &command;
    tether.data = tether.data_handle = &data;
    tether.notification = 0x81;
    tether.index = 1;
    tether.out = 2;
    tether.packet_size = 64;
    tether.limit = 1600;
    tether.initialized = 1;
    reply_type = 8;
    reply_bytes = 16;
    assert(rndis_tick(3999) && !tether.serial && rndis_tick(1) && tether.serial == 1);
    // EDK II short control response. Every transport error, bad
    // transaction ID, wrong reply kind and oversized reply still fails.
    completion = 0x8000000000000007ULL;
    assert(rndis_tick(4000));
    transfer_error = 0x40;
    assert(!rndis_tick(4000));
    transfer_error = 0;
    reply_id = 1;
    assert(!rndis_tick(4000));
    reply_id = 0;
    reply_type = 4;
    assert(!rndis_tick(4000));
    reply_type = 8;
    reply_bytes = 1025;
    assert(!rndis_tick(4000));
    reply_bytes = 15;
    assert(!rndis_tick(4000));
    reply_bytes = 16;
    completion = 0x8000000000000012ULL;
    assert(!rndis_tick(4000));

    u8 frame[20] = {73};
    assert(!rndis_send(frame, 13) && !rndis_send(frame, 1515));
    assert(rndis_send(frame, 20) && sent == 1);
    memcpy(tether.tx + 16, tether.tx, 64);
    rndis_receive(tether.tx, 128);
    assert(frames == 2);
    for (unsigned i = 0; i < 64; i++)
        rndis_receive(tether.tx, i);
    assert(frames == 2);
    for (int i = 0; i < 4; i++) {
        u32 value = tether.tx[i];
        tether.tx[i] = 0xffffffffu;
        rndis_receive(tether.tx, 128);
        tether.tx[i] = 0;
        rndis_receive(tether.tx, 128);
        tether.tx[i] = value;
    }
    assert(frames == 2);
    missing = 1;
    assert(!rndis_live() && !rndis_send(frame, 20) && rndis_poll(2) < 0 && sent == 1);
    return 0;
}
