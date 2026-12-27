#pragma once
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
    Status (*reset)(Snp *, u8);
    Status (*shutdown)(Snp *);
    Status (*filters)(Snp *, u32, u32, u8, u64, void *);
    Status (*station)(Snp *, u8, void *);
    Status (*stats)(Snp *, u8, u64 *, void *);
    Status (*mcast)(Snp *, u8, void *, void *);
    Status (*nv)(Snp *, u8, u64, u64, void *);
    Status (*status)(Snp *, u32 *, void **);
    Status (*transmit)(Snp *, u64, u64, void *, void *, void *, void *);
    Status (*receive)(Snp *, u64 *, u64 *, void *, void *, void *, u16 *);
    Handle ready;
    SnpMode *mode;
};
_Static_assert(__builtin_offsetof(SnpMode, mac) == 552, "EFI_SIMPLE_NETWORK_MODE");
_Static_assert(__builtin_offsetof(Snp, mode) == 120, "EFI_SIMPLE_NETWORK_PROTOCOL");
static const Guid random_id = {0x3152bca5, 0xeade, 0x433d, {0x86, 0x2e, 0xc0, 0x1c, 0xdc, 0x29, 0x1f, 0x44}};
typedef struct RandomProtocol RandomProtocol;
struct RandomProtocol {
    void *info;
    Status (*fill)(RandomProtocol *, const Guid *, u64, void *);
};
