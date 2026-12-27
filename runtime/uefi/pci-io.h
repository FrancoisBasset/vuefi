#pragma once
// EFI_PCI_IO_PROTOCOL. All register accesses, DMA translations and
// attribute changes go through the PCI bus driver.
typedef struct PciIo PciIo;
typedef Status (*PciAccess)(PciIo *, u32, u8, u64, u64, void *);
struct PciIo {
    void *poll[2];
    PciAccess mem_read, mem_write;
    PciAccess read, write;
    Status (*config)(PciIo *, u32, u32, u64, void *);
    Status (*set_config)(PciIo *, u32, u32, u64, void *);
    void *copy_mem;
    Status (*map)(PciIo *, u32, void *, u64 *, u64 *, void **);
    Status (*unmap)(PciIo *, void *);
    Status (*alloc)(PciIo *, u32, u32, u64, void **, u64);
    Status (*free)(PciIo *, u64, void *);
    Status (*flush)(PciIo *);
    Status (*location)(PciIo *, u64 *, u64 *, u64 *, u64 *);
    Status (*attrs)(PciIo *, u32, u64, u64 *);
};
_Static_assert(__builtin_offsetof(PciIo, attrs) == 15 * 8, "PCI I/O ABI");
static const Guid pci_io_id = {0x4cf5b200, 0x68b8, 0x4ca5, {0x9e, 0xec, 0xb2, 0x3e, 0x3f, 0x50, 0x02, 0x9a}};
