#pragma once
// Intel 82801AA AC'97 PCM out, 48 kHz stereo. No legacy port assumptions:
// firmware owns the BARs, DMA address translation and PCI attributes.
#include "pci.h"
enum {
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
    int changed, mapped, owned, activated, running, error, last;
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
    int idle = 1;
    if (dac.activated) {
        dac_stop();
        dac.error = 0;
        idle = !(dac_read(1, DAC_CONTROL, 0) & 1) && !dac.error;
        dac_write(1, DAC_BASE, 2, dac.old_base);
        dac_write(0, 0x18, 1, dac.mix[1]);
        dac_write(0, 0x02, 1, dac.mix[0]);
    }
    release_audio_dma(io, dac.handle, dac.changed, dac.previous, idle, dac.mapped, dac.mapping, AUDIO_PAGES,
                      dac.ring);
    memset(&dac, 0, sizeof(dac));
}
static int dac_claim(Handle handle) {
    PciIo *io = protocol(handle, &pci_io_id);
    u32 id = 0;
    if (!io || io->config(io, 2, 0, 1, &id) || id != 0x24158086) return 0;
    AUDIO_STAGE(handle, L"AC97", L"PCI handle in use");
    if (bs->open_protocol(handle, &pci_io_id, (void **)&io, image_handle, handle, 0x10)) return 0;
    dac.io = io;
    dac.handle = handle;
    AUDIO_STAGE(handle, L"AC97", L"Cannot enable I/O");
    if (io->attrs(io, 0, 0, &dac.previous) || io->attrs(io, 2, 0x100, 0)) return 0;
    dac.changed = 1;
    AUDIO_STAGE(handle, L"AC97", L"Controller busy");
    if (dac_read(1, DAC_CONTROL, 0) || dac_read(1, 0x0b, 0) || dac_read(1, 0x2b, 0)) return 0;
    AUDIO_STAGE(handle, L"AC97", L"Cannot initialize PCM / DMA");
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
    AUDIO_STAGE(handle, L"AC97", L"Ready");
#if USE_DEVICES
    Hardware *dev = hardware(handle);
    if (dev) dev->rate = 48000;
#endif
    return 1;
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
    if (!dac.owned || dac.error) return;
    if (!dac.activated) {
        dac.activated = 1;
        dac_write(1, DAC_CONTROL, 0, 2);
        dac_write(0, 0x02, 1, 0x0808);
        dac_write(0, 0x18, 1, 0x0808);
        if (dac.error) return;
    }
    int delay = 0, pending = 0;
    if (dac.running) {
        delay = dac_delay(&pending);
        if (pending > AUDIO_QUEUE) return;
    } else {
        dac_write(1, DAC_BASE, 2, (u32)dac.address);
        dac.last = 31;
    }
    if (dac.error || pending == AUDIO_QUEUE) return;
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
    if (!dac.running && !dac.error) {
        dac.running = 1;
        dac_write(1, DAC_CONTROL, 0, 1);
    }
}
#endif
