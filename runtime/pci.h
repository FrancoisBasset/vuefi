#pragma once
#include "uefi/pci-io.h"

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
