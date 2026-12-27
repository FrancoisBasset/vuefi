#pragma once
#include "stack.h"
#include "../codec.h"
#include "../pci.h"

// UEFI 2.11 §24.1. All packet buffers belong to VueFI. A successful
// Transmit lends one buffer to SNP until GetStatus recycles it.
typedef struct {
    u32 state, addr_size, header, mtu, nv_size, nv_access;
    u32 supported, filters, max_multicast, multicast_count;
    u8 multicast[16][32], mac[32], broadcast[32], permanent[32];
    u8 type, mutable, many, sense, present;
} SnpMode;
typedef struct Snp Snp;
struct Snp {
    u64 revision;
    Status (*start)(Snp *);
    Status (*stop)(Snp *);
    Status (*init)(Snp *, u64, u64);
    void *reset;
    Status (*shutdown)(Snp *);
    Status (*filters)(Snp *, u32, u32, u8, u64, void *);
    void *station, *stats, *mcast, *nv;
    Status (*status)(Snp *, u32 *, void **);
    Status (*transmit)(Snp *, u64, u64, void *, void *, void *, void *);
    Status (*receive)(Snp *, u64 *, u64 *, void *, void *, void *, u16 *);
    Handle ready;
    SnpMode *mode;
};
_Static_assert(__builtin_offsetof(SnpMode, mac) == 552, "EFI_SIMPLE_NETWORK_MODE");
_Static_assert(__builtin_offsetof(Snp, mode) == 120, "EFI_SIMPLE_NETWORK_PROTOCOL");
static const Guid snp_id = {0xa19832b9, 0xac25, 0x11d3, {0x9a, 0x2d, 0, 0x90, 0x27, 0x3f, 0xc1, 0x4d}};
static const Guid random_id = {0x3152bca5, 0xeade, 0x433d, {0x86, 0x2e, 0xc0, 0x1c, 0xdc, 0x29, 0x1f, 0x44}};
typedef struct RandomProtocol RandomProtocol;
struct RandomProtocol {
    void *info;
    Status (*fill)(RandomProtocol *, const Guid *, u64, void *);
};

static int cpu_random(void) {
    u32 a = 1, b, c, d;
    __asm__ volatile("cpuid" : "+a"(a), "=b"(b), "=c"(c), "=d"(d) : "c"(0));
    return (c >> 30) & 1;
}

// Secure consumers must propagate a failure. Never seed TLS from the clock.
int vf_entropy(unsigned char *out, usize len) {
    RandomProtocol *rng = protocol(0, &random_id);
    if (rng && rng->fill && !rng->fill(rng, 0, len, out)) return 1;
    if (!cpu_random()) return 0;
    while (len) {
        u64 v;
        u8 ok = 0;
        for (int i = 0; i < 16 && !ok; i++)
            __asm__ volatile("rdrand %0; setc %1" : "=r"(v), "=qm"(ok)::"cc");
        if (!ok) return 0;
        usize n = len < 8 ? len : 8;
        memcpy(out, &v, n);
        out += n;
        len -= n;
    }
    return 1;
}
unsigned vf_net_random(void) {
    u32 v;
    // lwIP identifiers and ephemeral ports also work on legacy firmware.
    // These are not used by the transport security library.
    if (vf_entropy((u8 *)&v, sizeof v)) return v;
    static u32 state;
    state = (state ^ (u32)__builtin_ia32_rdtsc()) * 1664525u + 1013904223u;
    return state;
}

// A firmware taking the short USB boot path may not have bound its
// network driver yet. Ask it to connect just the network controllers.
static void network_drivers(int wireless) {
    if (!bs->connect || (!wireless && protocol(0, &snp_id))) return;
    Handle *list = 0;
    u64 count = 0;
    if (bs->handles(2, &pci_io_id, 0, &count, &list)) return;
    for (u64 i = 0; i < count; i++) {
        PciIo *io = protocol(list[i], &pci_io_id);
        u32 class;
        if (io && io->config && !io->config(io, 2, 8, 1, &class) && (class >> 24) == 2)
            bs->connect(list[i], 0, 0, 1);
    }
    bs->free(list);
}

#if NET_USB
#include "rndis.h"

int vf_net_send(const unsigned char *frame, unsigned bytes) {
    return rndis_send(frame, bytes);
}
static void adapter_close(void) {
    if (tether.ctrl) {
        vf_net_stop();
        rndis_close();
    }
}
static int adapter_connected(void) {
    return rndis_live() && !tether.failed;
}
static int adapter_poll(int budget) {
    return rndis_poll(budget);
}
#else
typedef struct {
    Snp *nic;
    Handle handle;
    u32 added;
    int started, initialized, borrowed, sent;
    struct {
        void *packet;
        int in_use;
    } tx[32];
    u8 rx[2048];
} EthernetAdapter;
static EthernetAdapter adapter;
#include "managed.h"
static int network_recycle(void) {
    EthernetAdapter *a = &adapter;
    for (int n = 0; n < COUNT(a->tx); n++) {
        void *done = 0;
        if (a->nic->status(a->nic, 0, &done)) return 0;
        if (!done) break;
        for (int i = 0; i < COUNT(a->tx); i++) {
            if (!a->tx[i].in_use || a->tx[i].packet != done) continue;
            a->tx[i].in_use = 0;
            a->borrowed--;
            break;
        }
    }
    return 1;
}

int vf_net_send(const unsigned char *frame, unsigned bytes) {
    EthernetAdapter *a = &adapter;
    if (managed.nic) return managed_send(frame, bytes);
    if (!a->nic || bytes > 1536 || !network_recycle()) return 0;
    for (int i = 0; i < COUNT(a->tx); i++) {
        if (a->tx[i].in_use) continue;
        if (!a->tx[i].packet && bs->alloc(2, 1536, &a->tx[i].packet)) return 0;
        memcpy(a->tx[i].packet, frame, bytes);
        if (a->nic->transmit(a->nic, 0, bytes, a->tx[i].packet, 0, 0, 0)) return 0;
        a->tx[i].in_use = 1;
        a->borrowed++;
        a->sent = 1;
        return 1;
    }
    return 0;
}
static void adapter_close(void) {
    EthernetAdapter *a = &adapter;
    Snp *s = a->nic;
    if (!s) return;
    vf_net_stop();
    if (managed.nic) managed_close();
    for (int retry = 0; a->borrowed && retry < 100; retry++) {
        network_recycle();
        if (a->borrowed) bs->stall(500);
    }
    if (a->added) s->filters(s, 0, a->added, 0, 0, 0);
    int released = a->initialized && !s->shutdown(s);
    // If a non-cooperative firmware keeps a buffer, ownership stays
    // with the firmware. It must not be used by a future boot service.
    for (int i = 0; i < COUNT(a->tx); i++)
        if (a->tx[i].packet && (!a->tx[i].in_use || released)) bs->free(a->tx[i].packet);
    if (a->started) s->stop(s);
    memset(a, 0, sizeof(*a));
}
static int adapter_attach(Handle handle, Snp *s, const NetOptions *options) {
    EthernetAdapter *a = &adapter;
    a->nic = s;
    a->handle = handle;
    if (!s->mode || !s->status || !s->transmit || !s->receive || !s->filters) return 0;
    if (managed_open(handle, s)) {
        if (s->mode->header != 14 || s->mode->addr_size != 6 || s->mode->mtu < 1280) return 0;
        return vf_net_begin(s->mode->mac, s->mode->mtu, options);
    }
    if (!s->mode->state) {
        if (!s->start || !s->stop || s->start(s)) return 0;
        a->started = 1;
    }
    if (s->mode->state == 1) {
        if (!s->init || !s->shutdown || s->init(s, 0, 0)) return 0;
        a->initialized = 1;
    }
    if (s->mode->state != 2 || s->mode->header != 14 || s->mode->addr_size != 6 || s->mode->mtu < 1280)
        return 0;
    if (!network_recycle()) return 0;
    u32 enable = (5 | (s->mode->supported & 16)) & ~s->mode->filters;
    if (enable && s->filters(s, enable, 0, 0, 0, 0)) {
        enable &= 5;
        if (enable && s->filters(s, enable, 0, 0, 0, 0)) return 0;
    }
    a->added = enable;
    return vf_net_begin(s->mode->mac, s->mode->mtu, options);
}
static int adapter_connected(void) {
    Snp *s = adapter.nic;
    return s && s->mode && (!s->mode->sense || s->mode->present);
}
static int adapter_open(Handle target, const NetOptions *options) {
    // The application owns the SNP session until it exits. Some firmwares
    // leave the receive queue inert after a second Initialize on one handle.
    if (adapter.nic) {
        if ((!target || target == adapter.handle) && adapter_connected()) {
            SnpMode *m = adapter.nic->mode;
            return vf_net_begin(m->mac, m->mtu, options);
        }
        adapter_close();
    }
    Handle *list = 0;
    u64 count = 0;
    if (bs->handles(2, &snp_id, 0, &count, &list)) return 0;
    Handle fallback = 0;
    int ok = 0;
    for (u64 i = 0; i < count && !ok; i++) {
        if (target && list[i] != target) continue;
        Snp *s = protocol(list[i], &snp_id);
        if (!s) continue;
        if (adapter_attach(list[i], s, options)) {
            if (adapter_connected() || count == 1 || target) {
                ok = 1;
                break;
            }
            if (!fallback) fallback = list[i];
        }
        adapter_close();
    }
    if (!ok && fallback) {
        Snp *s = protocol(fallback, &snp_id);
        ok = s && adapter_attach(fallback, s, options);
        if (!ok) adapter_close();
    }
    bs->free(list);
    return ok;
}
static int adapter_poll(int budget) {
    EthernetAdapter *a = &adapter;
    Snp *s = a->nic;
    if (managed.nic) return managed_poll(budget, a->rx);
    if (!s || !network_recycle()) return -1;
    int extra = 0;
    for (int i = 0; i < budget; i++) {
        u64 bytes = sizeof a->rx;
        Status status = s->receive(s, 0, &bytes, a->rx, 0, 0, 0);
        if (status == 0x8000000000000006ULL) {
            // Some firmwares also run a network poller during WaitForEvent.
            // Drain the first response to an outgoing frame before sleeping.
            if (a->sent && extra++ < 4) {
                bs->stall(150);
                continue;
            }
            a->sent = 0;
            return i;
        }
        if (status || bytes > sizeof a->rx) return -1;
        vf_net_input(a->rx, bytes);
    }
    return budget;
}
#endif
