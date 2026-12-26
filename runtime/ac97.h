#pragma once
// Intel 82801AA AC'97 PCM out, 48 kHz stereo. No legacy port assumptions:
// firmware owns the BARs, DMA address translation and PCI attributes.
typedef struct PciIo PciIo;
typedef Status (*PciAccess)(PciIo *, u32, u8, u64, u64, void *);
struct PciIo {
    void *poll[2], *mem[2];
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
enum {
    AUDIO_PERIOD = 960,
    // Reserve half the ring. At 48 kHz this covers 320 ms of slow
    // synchronous file I/O or GOP blits. Control changes flush this queue.
    AUDIO_QUEUE = 16,
    DAC_BASE = 0x10,
    DAC_CURRENT = 0x14,
    DAC_LAST = 0x15,
    DAC_STATUS = 0x16,
    DAC_REMAIN = 0x18,
    DAC_CONTROL = 0x1b
};
typedef struct {
    struct {
        u32 address, samples;
    } descriptors[32];
    short samples[32][2 * AUDIO_PERIOD];
} AudioBuffer;
#define AUDIO_PAGES ((sizeof(AudioBuffer) + 4095) / 4096)
static struct {
    PciIo *io;
    Handle handle;
    AudioBuffer *ring;
    void *mapping;
    u64 address, previous;
    u32 mix[2], old_base;
    u32 next_sample;
    int stalled;
    int changed, mapped, owned, running, error, last;
} dac;
static u32 dac_read(int bar, int offset, int width) {
    u32 value = 0;
    if (dac.io->read(dac.io, width, bar, offset, 1, &value)) dac.error = 1;
    return value;
}
static void dac_write(int bar, int offset, int width, u32 value) {
    if (dac.io->write(dac.io, width, bar, offset, 1, &value)) dac.error = 1;
}
static void dac_stop(void) {
    if (!dac.running) return;
    dac_write(1, DAC_CONTROL, 0, 0);
    for (int i = 0; i < 50 && !(dac_read(1, DAC_STATUS, 1) & 1); i++)
        bs->stall(100);
    dac_write(1, DAC_CONTROL, 0, 2);
    dac.running = 0;
    dac.stalled = 0;
}
static void dac_close(void) {
    PciIo *io = dac.io;
    if (!io) return;
    if (dac.owned) {
        dac_stop();
        dac_write(1, DAC_BASE, 2, dac.old_base);
        dac_write(0, 0x18, 1, dac.mix[1]);
        dac_write(0, 0x02, 1, dac.mix[0]);
    }
    if (dac.changed) io->attrs(io, 1, dac.previous, 0);
    if (dac.mapped) io->unmap(io, dac.mapping);
    if (dac.ring) io->free(io, AUDIO_PAGES, dac.ring);
    if (dac.handle) bs->close_protocol(dac.handle, &pci_io_id, image_handle, dac.handle);
    memset(&dac, 0, sizeof(dac));
}
static int dac_claim(Handle handle) {
    PciIo *io = protocol(handle, &pci_io_id);
    u32 id = 0;
    if (!io || io->config(io, 2, 0, 1, &id) || id != 0x24158086) return 0;
    if (bs->open_protocol(handle, &pci_io_id, (void **)&io, image_handle, handle, 0x10)) return 0;
    dac.io = io;
    dac.handle = handle;
    if (io->attrs(io, 0, 0, &dac.previous) || io->attrs(io, 2, 0x100, 0)) return 0;
    dac.changed = 1;
    if (dac_read(1, DAC_CONTROL, 0) || dac_read(1, 0x0b, 0) || dac_read(1, 0x2b, 0)) return 0;
    dac.mix[0] = dac_read(0, 0x02, 1);
    dac.mix[1] = dac_read(0, 0x18, 1);
    dac.old_base = dac_read(1, DAC_BASE, 2);
    if (dac.error || io->alloc(io, 0, 4, AUDIO_PAGES, (void **)&dac.ring, 0)) return 0;
    u64 size = sizeof(AudioBuffer);
    if (io->map(io, 2, dac.ring, &size, &dac.address, &dac.mapping)) return 0;
    dac.mapped = 1;
    if (size < sizeof(AudioBuffer) || dac.address > 0x100000000ULL - size || (dac.address & 7)) return 0;
    for (int i = 0; i < 32; ++i) {
        dac.ring->descriptors[i].address =
            (u32)(dac.address + __builtin_offsetof(AudioBuffer, samples) + i * sizeof(dac.ring->samples[0]));
        dac.ring->descriptors[i].samples = 2 * AUDIO_PERIOD;
    }
    if (io->attrs(io, 2, 0x400, 0)) return 0;
    dac.owned = 1;
    dac_write(1, DAC_CONTROL, 0, 2);
    dac_write(0, 0x02, 1, 0x0808);
    dac_write(0, 0x18, 1, 0x0808);
    return !dac.error;
}
static int dac_open(void) {
    Handle *handles = 0;
    u64 n = 0;
    if (bs->handles(2, &pci_io_id, 0, &n, &handles)) return 0;
    for (u64 i = 0; i < n; ++i) {
        if (dac_claim(handles[i])) break;
        dac_close();
    }
    bs->free(handles);
    return dac.owned;
}
// Fill a small window ahead of the playback head. Never change a descriptor
// owned by the controller. Moving LVI also restarts a starved engine.
#if USE_MEDIA
static int dac_delay(int *pending) {
    int now = dac_read(1, DAC_CURRENT, 0) & 31;
    int left = min_i(dac_read(1, DAC_REMAIN, 1) / 2, AUDIO_PERIOD);
    int halted = dac_read(1, DAC_STATUS, 1) & 1;
    *pending = halted ? 0 : ((dac.last - now) & 31) + 1;
    return *pending ? (*pending - 1) * AUDIO_PERIOD + left : 0;
}
// When sound is playing, clock the video from samples consumed by the device.
// Fall back to the firmware clock if there is no device or it stops advancing.
static int dac_elapsed(int wall) {
    if (!dac.running) return wall;
    int pending, delay = dac_delay(&pending);
    int elapsed = (int)(dac.next_sample - audio_clock) - delay;
    if (elapsed >= 48 && elapsed <= AUDIO_PERIOD * AUDIO_QUEUE + 48) {
        dac.stalled = 0;
        return elapsed / 48;
    }
    if ((dac.stalled += wall) < 300) return 0;
    dac.error = 1;
    return wall;
}
static void dac_pump(void) {
    if (!dac.owned) return;
    int delay = 0, pending = 0;
    if (dac.running) {
        delay = dac_delay(&pending);
        if (pending > AUDIO_QUEUE) return;
    } else {
        dac_write(1, DAC_BASE, 2, (u32)dac.address);
        dac.last = 31;
    }
    if (pending == AUDIO_QUEUE) return;
    // Keep successive blocks sample-contiguous. The frame clock is in whole
    // milliseconds and GOP transfer time varies from one refresh to another.
    if (!dac.running) dac.next_sample = audio_clock + delay;
    for (int i = pending; i < AUDIO_QUEUE; i++) {
        dac.last = (dac.last + 1) & 31;
        audio_mix(dac.ring->samples[dac.last], AUDIO_PERIOD, (int)(dac.next_sample - audio_clock));
        dac.next_sample += AUDIO_PERIOD;
    }
    __asm__ volatile("" ::: "memory");
    dac_write(1, DAC_LAST, 0, dac.last);
    if (!dac.running) {
        dac.running = 1;
        dac_write(1, DAC_CONTROL, 0, 1);
    }
}
#endif
