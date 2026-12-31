#pragma once
#include "pci.h"
// Intel HD Audio 1.0a. Poll one output stream on an idle controller.
// Command DMA and stream DMA share one mapped, page-aligned buffer.
enum {
    HD_CAP = 0,
    HD_GCTL = 8,
    HD_STATE = 14,
    HD_INT = 32,
    HD_CORB = 0x4c,
    HD_RIRB = 0x5c,
    HD_POS = 0x70,
    HD_SD = 0x80,
    HD_STRIDE = 32,
    SD_POS = 4,
    SD_LENGTH = 8,
    SD_LAST = 12,
    SD_FORMAT = 18,
    SD_LOW = 24,
    SD_HIGH = 28,
    HD_SLOTS = 32,
    HD_FRAMES = AUDIO_PERIOD * HD_SLOTS
};
typedef struct {
    struct {
        u64 address;
        u32 bytes, flags;
    } entries[HD_SLOTS];
    volatile u32 commands[256];
    volatile u64 responses[256];
    short samples[HD_SLOTS][2 * AUDIO_PERIOD];
} HdRing;
_Static_assert(__builtin_offsetof(HdRing, samples) % 128 == 0 && AUDIO_PERIOD * 4 % 128 == 0,
               "HD Audio BDL alignment");
#define HD_PAGES ((sizeof(HdRing) + 4095) / 4096)
#include "hdapath.h"
static struct {
    Route route, paths[HD_MAX_ROUTES];
    int routes, selected, wide_dma, command_mask, response_mask, response_slot, vendor;
    PciIo *io;
    Handle handle;
    HdRing *ring;
    void *mapping;
    u64 address, attributes;
    u32 original, undo[180], scheduled, stream_tags, converter_tags;
    int tag;
    Text power_error;
    u8 stream_flags;
    int commands, immediate, slot, response_count, format, period, activated, old_format, old_last;
    int changed, mapped, awake, prepared, running, first_poll, stream, codec, undo_count, next, stalled,
        error;
} hd;
static u32 hd_read(int reg, int width) {
    u32 value = 0;
    if (hd.io->mem_read(hd.io, width, 0, reg, 1, &value)) hd.error = 1;
    return value;
}
static void hd_write(int reg, int width, u32 value) {
    if (hd.io->mem_write(hd.io, width, 0, reg, 1, &value)) hd.error = 1;
}
static int hd_wait(int reg, int width, u32 mask, u32 target) {
    for (int i = 0; i < 200; i++) {
        if ((hd_read(reg, width) & mask) == target) return 1;
        bs->stall(10);
    }
    hd.error = 1;
    return 0;
}
#include "hdaverbs.h"
#include "hdacodec.h"

static int hd_idle(void) {
    u32 cap = hd_read(HD_CAP, 1);
    hd.wide_dma = cap & 1;
    int in = (cap >> 8) & 15, out = cap >> 12, both = (cap >> 3) & 31;
    if (!out || in + out + both > 30 || hd.error) return 0;
    AUDIO_STAGE(hd.handle, L"HD Audio", L"Command rings in use");
    if ((hd_read(HD_CORB, 0) & 2) || (hd_read(HD_RIRB, 0) & 2)) return 0;
    AUDIO_STAGE(hd.handle, L"HD Audio", L"Controller interrupts enabled");
    if (hd_read(HD_INT, 2)) return 0;
    AUDIO_STAGE(hd.handle, L"HD Audio", L"DMA position buffer in use");
    if (hd_read(HD_POS, 2) & 1) return 0;
    AUDIO_STAGE(hd.handle, L"HD Audio", L"Stream already running");
    hd.stream_tags = 0;
    for (int i = 0; i < in + out + both; i++) {
        u32 control = hd_read(HD_SD + i * HD_STRIDE, 2);
        if (hd.error || (control & 2)) return 0;
        // A stopped controller can still have other output or
        // bidirectional streams reserved by firmware (HDA 3.3.35).
        if (i >= in) hd.stream_tags |= 1u << ((control >> 20) & 15);
    }
    AUDIO_STAGE(hd.handle, L"HD Audio", L"No free output stream");
    // Firmware can leave a boot chime assigned to the first stream.
    // Only borrow a dedicated, unassigned output. DIR and TP can be
    // hardwired on dedicated streams (HDA 3.3.35), so preserve them.
    for (int i = 0; i < out && !hd.error; i++) {
        int stream = HD_SD + (in + i) * HD_STRIDE;
        u32 control = hd_read(stream, 2);
        if ((control & 0xf3ffff) || hd_read(stream + SD_LOW, 2) || hd_read(stream + SD_HIGH, 2) ||
            hd_read(stream + SD_LENGTH, 2))
            continue;
        hd.stream = stream;
        hd.stream_flags = (control >> 16) & 12;
        return !hd.error;
    }
    return 0;
}
static void hd_stop(void) {
    if (!hd.running) return;
    hd_write(hd.stream, 0, 0);
    hd_wait(hd.stream, 0, 2, 0);
    hd.running = hd.stalled = 0;
}
static void hd_reset_stream(void) {
    hd_write(hd.stream, 0, 1);
    hd_wait(hd.stream, 0, 1, 1);
    bs->stall(50);
    hd_write(hd.stream, 0, 0);
    hd_wait(hd.stream, 0, 1, 0);
    hd_write(hd.stream + 3, 0, 0x1c);
}
static void hd_close(void) {
    PciIo *io = hd.io;
    if (!io) return;
    int checked = hd.commands || hd.activated;
    if (hd.activated) {
        hd_stop();
        hd_reset_stream();
        hd_write(hd.stream + SD_LOW, 2, 0);
        hd_write(hd.stream + SD_HIGH, 2, 0);
        hd_write(hd.stream + SD_LENGTH, 2, 0);
        hd_write(hd.stream + SD_LAST, 1, hd.old_last);
        hd_write(hd.stream + SD_FORMAT, 1, hd.old_format);
        hd_write(hd.stream + 2, 0, hd.stream_flags);
    }
    hd_restore();
    hd_halt_commands();
    int idle = 1;
    if (checked) {
        hd.error = 0;
        idle = !(hd_read(HD_CORB, 0) & 2) && !(hd_read(HD_RIRB, 0) & 2) && !(hd_read(hd.stream, 0) & 2) &&
               !hd.error;
    }
    if (hd.awake) {
        hd_write(HD_GCTL, 2, hd.original);
        hd_wait(HD_GCTL, 2, 1, 0);
    }
    release_audio_dma(io, hd.handle, hd.changed, hd.attributes, idle, hd.mapped, hd.mapping, HD_PAGES,
                      hd.ring);
    memset(&hd, 0, sizeof(hd));
}
static void hd_select(int index) {
    if (index < 0 || index >= hd.routes) return;
    if (hd.activated) hd_stop();
    hd_restore();
    if (hd.error) return;
    hd.selected = index;
    Route route = hd.route = hd.paths[index];
    hd.format = route.format;
    hd.period = hd.format & 0x4000 ? 882 : AUDIO_PERIOD;
    for (int i = 0; i < HD_SLOTS; i++) {
        hd.ring->entries[i].address =
            hd.address + __builtin_offsetof(HdRing, samples) + i * sizeof(hd.ring->samples[0]);
        hd.ring->entries[i].bytes = hd.period * 4;
    }
#if USE_DEVICES
    Hardware *dev = hardware(hd.handle);
    if (dev) {
        hw_id(dev->codec, route.vendor >> 16, route.vendor);
        dev->rate = hd.period * 50;
        dev->pin = route.pin;
        dev->dac = route.dac;
        dev->mixer = route.count ? route.path[0].node : 0;
    }
#endif
    if (hd.activated) hd_connect(route);
}
static int hd_claim(Handle handle) {
    PciIo *io = protocol(handle, &pci_io_id);
    u32 id = 0, class = 0;
    if (!io || io->config(io, 2, 0, 1, &id) || io->config(io, 2, 8, 1, &class) || (class >> 16) != 0x0403)
        return 0;
    AUDIO_STAGE(handle, L"HD Audio", L"Unsupported controller");
    // PCI class 04:03, standard HDA programming interface. Only touch
    // analog-capable Intel and AMD controllers. DSP-only cards stay idle.
    u32 vendor = id & 65535;
    if ((vendor != 0x8086 && vendor != 0x1022) || (class >> 8) != 0x040300) return 0;
    hd.vendor = vendor;
    AUDIO_STAGE(handle, L"HD Audio", L"PCI handle in use");
    if (bs->open_protocol(handle, &pci_io_id, (void **)&io, image_handle, handle, 0x10)) return 0;
    hd.io = io;
    hd.handle = handle;
    AUDIO_STAGE(handle, L"HD Audio", L"Cannot enable MMIO");
    if (io->attrs(io, 0, 0, &hd.attributes) || io->attrs(io, 2, 0x200, 0)) return 0;
    hd.changed = 1;
    AUDIO_STAGE(handle, L"HD Audio", L"Global control or reset");
    hd.original = hd_read(HD_GCTL, 2);
    if (hd.error || (hd.original & ~0x101u)) return 0;
    if (!(hd.original & 1)) {
        bs->stall(110);
        hd.awake = 1;
        hd_write(HD_GCTL, 2, hd.original | 1);
        if (!hd_wait(HD_GCTL, 2, 1, 1)) return 0;
        bs->stall(1000);
    }
    AUDIO_STAGE(handle, L"HD Audio", L"No dedicated output stream");
    if (!hd_idle()) return 0;
    u32 present = hd_read(HD_STATE, 1);
    AUDIO_STAGE(handle, L"HD Audio", L"No codec presence bits");
#if USE_DEVICES
    Hardware *dev = hardware(handle);
    if (dev) hw_hex(dev->state, present, 4);
#endif
    if (hd.error) return 0;
    // STATESTS is write-one-to-clear. An earlier firmware enumeration
    // may have acknowledged the bits while leaving an idle link awake.
    if (!(present & 0x7fff) && !hd.awake) present = 1;
    if (!(present & 0x7fff)) return 0;
    AUDIO_STAGE(handle, L"HD Audio", L"Cannot map DMA buffer");
    if (io->alloc(io, 0, 4, HD_PAGES, (void **)&hd.ring, 0)) return 0;
    u64 size = sizeof(HdRing);
    if (io->map(io, 2, hd.ring, &size, &hd.address, &hd.mapping)) return 0;
    hd.mapped = 1;
    if (size < sizeof(HdRing) || hd.address > ~0ULL - size ||
        (!hd.wide_dma && hd.address > 0x100000000ULL - size) || (hd.address & 127))
        return 0;
    memset(hd.ring, 0, sizeof(HdRing));
    AUDIO_STAGE(handle, L"HD Audio", L"Cannot enable DMA");
    if (io->attrs(io, 2, 0x400, 0)) return 0;
    AUDIO_STAGE(handle, L"HD Audio", L"No safe codec command interface");
    if (!hd_commands() && !hd_pio_start()) return 0;
    AUDIO_STAGE(handle, L"HD Audio", L"Codec command timeout");
    Route route = hd_route(present);
    if (!hd.error)
        AUDIO_STAGE(handle, L"HD Audio", hd.tag ? L"No compatible analog path" : L"No free output tag");
    if (!route.pin || hd.error) return 0;
    hd_select(0);
    AUDIO_STAGE(handle, L"HD Audio", L"Cannot read output registers");
    hd.old_last = hd_read(hd.stream + SD_LAST, 1);
    hd.old_format = hd_read(hd.stream + SD_FORMAT, 1);
    if (hd.error) return 0;
    hd.prepared = 1;
    AUDIO_STAGE(handle, L"HD Audio", hd.immediate ? L"Ready (immediate commands)" : L"Ready");
    return 1;
}
static int hd_open(void) {
    Handle *handles = 0;
    u64 n = 0;
    if (bs->handles(2, &pci_io_id, 0, &n, &handles)) return 0;
    for (u64 i = 0; i < n; i++) {
        if (hd_claim(handles[i])) break;
        hd_close();
    }
    bs->free(handles);
    return hd.prepared;
}
#if USE_MEDIA
static int hd_queued(void) {
    u32 pos = hd_read(hd.stream + SD_POS, 2);
    if (pos > (u32)hd.period * HD_SLOTS * 4 || (hd_read(hd.stream + 3, 0) & 0x18)) {
        hd.error = 1;
        return 0;
    }
    int frames = (int)(pos / 4) * AUDIO_PERIOD / hd.period;
    return (hd.next * AUDIO_PERIOD + HD_FRAMES - frames) % HD_FRAMES;
}
static int hd_elapsed(int wall) {
    if (!hd.running) return wall;
    int first = hd.first_poll;
    hd.first_poll = 0;
    int queued = hd_queued();
    if (hd.error) return wall;
    int played = (int)(hd.scheduled - audio_clock) - queued;
    if (queued > AUDIO_QUEUE * AUDIO_PERIOD || wall >= HD_FRAMES / 48 || played >= HD_FRAMES) {
        // The cyclic reader caught up during a long synchronous operation.
        hd_stop();
        return wall;
    }
    // The queue limit bounds the lead, not consumption. A slow network
    // frame can refill the queue between two clock samples. The device
    // can then advance by more than half a ring without an underrun.
    if (played >= 48) {
        hd.stalled = 0;
        return played / 48;
    }
    // The first wall interval includes work done before DMA was started.
    if (first) return 0;
    if ((hd.stalled += wall) < 300) return 0;
    hd.error = 1;
    return wall;
}
static void hd_pump(void) {
    if (!hd.prepared || hd.error) return;
    if (!hd.activated) {
        hd_connect(hd.route);
        if (hd.error) return;
        hd.activated = 1;
    }
    int queued = hd.running ? hd_queued() : 0;
    if (hd.error || queued > AUDIO_PERIOD * AUDIO_QUEUE) return;
    if (!hd.running) {
        hd_reset_stream();
        int sd = hd.stream;
        hd_write(sd + SD_LOW, 2, (u32)hd.address);
        hd_write(sd + SD_HIGH, 2, hd.address >> 32);
        hd_write(sd + SD_LENGTH, 2, hd.period * HD_SLOTS * 4);
        hd_write(sd + SD_LAST, 1, HD_SLOTS - 1);
        hd_write(sd + SD_FORMAT, 1, hd.format);
        hd_write(sd + 2, 0, (hd.tag << 4) | hd.stream_flags);
        hd.scheduled = audio_clock;
        hd.next = 0;
        if (hd.error) return;
    }
    // Leave half the hardware ring free. The first empty period is silent
    // even if a slow disk read briefly starves the producer.
    while (queued <= (AUDIO_QUEUE - 1) * AUDIO_PERIOD) {
        short *stereo = hd.ring->samples[hd.next];
        audio_mix(stereo, AUDIO_PERIOD, (int)(hd.scheduled - audio_clock));
        // A 20 ms period has exactly 960 frames at 48 kHz or 882 at
        // 44.1 kHz. Compact it in place, keeping the mixer in one timebase.
        if (hd.period != AUDIO_PERIOD) compact_44100(stereo, hd.period);
        hd.scheduled += AUDIO_PERIOD;
        hd.next = (hd.next + 1) % HD_SLOTS;
        queued += AUDIO_PERIOD;
    }
    memset(hd.ring->samples[hd.next], 0, sizeof(hd.ring->samples[0]));
    __asm__ volatile("" ::: "memory");
    if (!hd.running) {
        hd.running = hd.first_poll = 1;
        hd_write(hd.stream, 0, 2);
        hd_wait(hd.stream, 0, 2, 2);
    }
}
#endif
