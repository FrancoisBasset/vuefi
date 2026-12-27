#pragma once
// Prefer a private Managed Network child if firmware already owns the
// Simple Network driver. Polling SNP behind MNP can lose the response
// between two frames. Completion events never call into lwIP directly.
typedef struct ManagedNetwork ManagedNetwork;
typedef struct NetBinding NetBinding;
struct NetBinding {
    Status (*create)(NetBinding *, Handle *);
    Status (*destroy)(NetBinding *, Handle);
};
typedef struct {
    u32 receive_timeout, transmit_timeout;
    u16 protocol;
    u8 unicast, multicast, broadcast, promiscuous, flush, timestamps, manual;
} ManagedConfig;
typedef struct {
    Time timestamp;
    Handle recycle;
    u32 length, header_len, address_len, size;
    u8 broadcast, multicast, promiscuous;
    u16 protocol;
    void *destination, *source, *header, *body;
} ManagedRx;
typedef struct {
    void *destination, *source;
    u16 protocol;
    u32 size;
    u16 header_len, fragments;
    struct {
        u32 length;
        void *bytes;
    } part;
} ManagedTx;
typedef struct {
    Handle event;
    Status status;
    union {
        ManagedRx *rx;
        ManagedTx *tx;
    };
    volatile int done;
    int submitted;
} ManagedToken;
struct ManagedNetwork {
    Status (*mode)(ManagedNetwork *, ManagedConfig *, SnpMode *);
    Status (*configure)(ManagedNetwork *, ManagedConfig *);
    void *map;
    Status (*group)(ManagedNetwork *, u8, void *);
    Status (*transmit)(ManagedNetwork *, ManagedToken *);
    Status (*receive)(ManagedNetwork *, ManagedToken *);
    Status (*cancel)(ManagedNetwork *, ManagedToken *);
    Status (*poll)(ManagedNetwork *);
};
_Static_assert(__builtin_offsetof(ManagedRx, body) == 72, "EFI_MANAGED_NETWORK_RECEIVE_DATA");
_Static_assert(__builtin_offsetof(ManagedTx, part) == 32, "EFI_MANAGED_NETWORK_TRANSMIT_DATA");
static const Guid net_binding_id = {
    0xf36ff770, 0xa7e1, 0x42cf, {0x9e, 0xd2, 0x56, 0xf0, 0xf2, 0x71, 0xf4, 0x4c}};
static const Guid managed_id = {0x7ab33a91, 0xace5, 0x4326, {0xb5, 0x72, 0xe7, 0xee, 0x33, 0xd3, 0x9f, 0x16}};
static struct {
    NetBinding *factory;
    ManagedNetwork *nic;
    Handle child;
    ManagedToken input;
    struct {
        ManagedToken token;
        ManagedTx packet;
        u8 data[1536];
    } output[32];
} managed;
static void managed_notify(Handle event, void *context) {
    ((ManagedToken *)context)->done = 1;
}
static int managed_prepare(ManagedToken *token) {
    if (!token->event && bs->event(0x200, 8, managed_notify, token, &token->event)) return 0;
    token->done = 0;
    token->status = 0x8000000000000006ULL;
    return 1;
}
static int managed_request(void) {
    ManagedToken *token = &managed.input;
    if (!managed_prepare(token)) return 0;
    token->rx = 0;
    if (managed.nic->receive(managed.nic, token)) return 0;
    token->submitted = 1;
    return 1;
}
static void managed_release(ManagedToken *t, int input) {
    if (!t->event) return;
    if (t->submitted && !t->done) managed.nic->cancel(managed.nic, t);
    if (input && t->done && !t->status && t->rx && t->rx->recycle) bs->signal(t->rx->recycle);
    bs->close(t->event);
}
static void managed_close(void) {
    ManagedNetwork *s = managed.nic;
    if (s && s->cancel && s->configure) {
        s->cancel(s, 0);
        managed_release(&managed.input, 1);
        for (int i = 0; i < COUNT(managed.output); i++)
            managed_release(&managed.output[i].token, 0);
        s->configure(s, 0);
    }
    if (managed.child) managed.factory->destroy(managed.factory, managed.child);
    memset(&managed, 0, sizeof managed);
}
static int managed_open(Handle handle, Snp *nic) {
    NetBinding *factory = protocol(handle, &net_binding_id);
    if (!factory || !factory->create || !factory->destroy || !bs->signal) return 0;
    if (factory->create(factory, &managed.child)) return 0;
    managed.factory = factory;
    ManagedNetwork *m = managed.nic = protocol(managed.child, &managed_id);
    ManagedConfig config = {.receive_timeout = 20000000,
                            .transmit_timeout = 20000000,
                            .unicast = 1,
                            .multicast = 1,
                            .broadcast = 1,
                            .flush = 1};
    if (!m || !m->receive || !m->transmit || !m->poll || !m->cancel || !m->configure ||
        m->configure(m, &config) || !managed_request()) {
        managed_close();
        return 0;
    }
    if (m->group) {
        u8 all[32] = {0x33, 0x33, 0, 0, 0, 1};
        u8 solicited[32] = {0x33, 0x33, 0xff};
        memcpy(solicited + 3, nic->mode->mac + 3, 3);
        m->group(m, 1, all);
        m->group(m, 1, solicited);
    }
    return 1;
}
static int managed_send(const u8 *frame, unsigned bytes) {
    if (bytes < 14 || bytes > 1536) return 0;
    for (int i = 0; i < COUNT(managed.output); i++) {
        ManagedToken *t = &managed.output[i].token;
        if (t->submitted && !t->done) continue;
        if (!managed_prepare(t)) return 0;
        t->submitted = 0;
        ManagedTx *pkt = &managed.output[i].packet;
        memcpy(managed.output[i].data, frame, bytes);
        pkt->size = bytes - 14;
        pkt->header_len = 14;
        pkt->fragments = 1;
        pkt->part.length = bytes;
        pkt->part.bytes = managed.output[i].data;
        t->tx = pkt;
        if (managed.nic->transmit(managed.nic, t)) return 0;
        t->submitted = 1;
        return !t->done || !t->status;
    }
    return 0;
}
static int managed_poll(int budget, u8 *bytes) {
    ManagedToken *t = &managed.input;
    int handled = 0;
    while (handled < budget) {
        if (!t->done) managed.nic->poll(managed.nic);
        if (!t->done) break;
        t->submitted = 0;
        if (t->status || !t->rx) return -1;
        ManagedRx *pkt = t->rx;
        int valid = pkt->header_len == 14 && pkt->header && pkt->body && pkt->size <= 1522;
        unsigned length = 0;
        if (valid) {
            length = 14 + pkt->size;
            memcpy(bytes, pkt->header, 14);
            memcpy(bytes + 14, pkt->body, pkt->size);
        }
        if (pkt->recycle) bs->signal(pkt->recycle);
        t->rx = 0;
        if (!managed_request()) return -1;
        if (valid) vf_net_input(bytes, length);
        ++handled;
    }
    return handled;
}
