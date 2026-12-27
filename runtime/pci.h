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
    void *set_config, *copy_mem;
    Status (*map)(PciIo *, u32, void *, u64 *, u64 *, void **);
    Status (*unmap)(PciIo *, void *);
    Status (*alloc)(PciIo *, u32, u32, u64, void **, u64);
    Status (*free)(PciIo *, u64, void *);
    void *flush, *location;
    Status (*attrs)(PciIo *, u32, u64, u64 *);
};
_Static_assert(__builtin_offsetof(PciIo, attrs) == 15 * 8, "PCI I/O ABI");
static const Guid pci_io_id = {0x4cf5b200, 0x68b8, 0x4ca5, {0x9e, 0xec, 0xb2, 0x3e, 0x3f, 0x50, 0x02, 0x9a}};
#if USE_DEVICES
#define AUDIO_STAGE(handle, driver, stage) hw_stage((handle), (driver), (stage))
#else
#define AUDIO_STAGE(handle, driver, stage) ((void)0)
#endif
enum {
    AUDIO_PERIOD = 960,
    // Reserve half the ring. At 48 kHz this covers 320 ms of slow
    // synchronous file I/O or GOP blits. Control changes flush this queue.
    AUDIO_QUEUE = 16
};

// Compact a multiple of 160 stereo frames from 48 to 44.1 kHz.
static void compact_44100(short *stereo, int frames) {
    for (int j = 0; j < frames; j++) {
        int whole = j * 160 / 147, rem = j * 160 % 147;
        for (int c = 0; c < 2; c++) {
            int a = stereo[whole * 2 + c], b = stereo[whole * 2 + c + 2];
            stereo[j * 2 + c] = (short)((a * (147 - rem) + b * rem) / 147);
        }
    }
}

// Treat a failed stop as still running. In that case disable bus mastering
// before unmapping. If both operations fail the firmware must retain the
// mapping rather than recycle memory still visible to a device.
static void release_audio_dma(PciIo *io, Handle handle, int changed, u64 attributes, int idle, int mapped,
                              void *token, u64 pages, void *ring) {
    if (!idle) attributes &= ~0x400ULL;
    int safe = idle;
    if (changed && !io->attrs(io, 1, attributes, 0)) safe = 1;
    if (!safe && !io->attrs(io, 3, 0x400, 0)) safe = 1;
    if (safe && mapped && io->unmap(io, token)) safe = 0;
    if (safe && ring) io->free(io, pages, ring);
    if (handle) bs->close_protocol(handle, &pci_io_id, image_handle, handle);
}
