// Hardware-independent checks for the real ring producer and cleanup paths.
// Only the transport below is a test double. No host audio device is opened.
#include <assert.h>
#include "base.h"
#include "efi.h"
#define USE_MEDIA 1
static u32 audio_clock;
static void audio_mix(short *dst, int frames, int delay) {
    for (int i = 0; i < frames; i++) {
        int value = (audio_clock + delay + i) % 20000;
        dst[i * 2] = (short)value;
        dst[i * 2 + 1] = (short)-value;
    }
}
#include "output.h"
static u8 registers[4096];
static int writes, stalls, fail_access;
static Status read_reg(PciIo *io, u32 width, u8 bar, u64 reg, u64 n, void *out) {
    assert(width <= 2 && n == 1 && reg + 4 <= sizeof(registers) && !bar);
    if (fail_access) return 3;
    memcpy(out, registers + reg, 1 << width);
    return 0;
}
static Status write_reg(PciIo *io, u32 width, u8 bar, u64 reg, u64 n, void *in) {
    assert(width <= 2 && n == 1 && reg + 4 <= sizeof(registers) && !bar);
    writes++;
    if (reg == hd.stream + 3)
        registers[reg] &= ~*(u8 *)in;
    else
        memcpy(registers + reg, in, 1 << width);
    return 0;
}
static Status nap(u64 count) {
    assert(count && count <= 1000);
    stalls++;
    return 0;
}

static void busy(void) {
    registers[0] = 1;
    registers[1] = 0x44;
    assert(hd_idle() && hd.stream == 256);
    int flags[] = {HD_CORB, HD_RIRB, HD_INT, HD_POS, HD_SD, HD_SD + HD_STRIDE, hd.stream, hd.stream + SD_LOW};
    for (int i = 0; i < COUNT(flags); i++) {
        registers[flags[i]] = 3;
        assert(!hd_idle());
        registers[flags[i]] = 0;
    }
    assert(!writes);
    fail_access = 1;
    assert(!hd_idle() && hd.error);
    fail_access = hd.error = 0;
    assert(!hd_wait(HD_STATE, 1, 1, 1));
    assert(stalls == 200 && hd.error);
    hd.error = 0;
}
static HdRing ring;
static void stream(int period) {
    hd.ring = &ring;
    hd.period = period;
    hd.format = period == 882 ? 0x4011 : 0x11;
    hd.activated = hd.prepared = 1;
    hd.address = 0x10000;
    audio_clock = 0;
    hd_pump();
    assert(hd.running && !hd.error && hd.next == 16);
    assert(hd_read(hd.stream + SD_LENGTH, 2) == period * HD_SLOTS * 4);
    for (int i = 0; i < 96; i++) {
        short *p = ring.samples[i % HD_SLOTS];
        assert(p[0] == i * AUDIO_PERIOD % 20000 && p[1] == -p[0]);
        for (int j = 0; j < period; j++) {
            int value = (i * AUDIO_PERIOD + j * AUDIO_PERIOD / period) % 20000;
            if (value < 19999) assert(p[2 * j] == value && p[2 * j + 1] == -value);
        }
        hd_write(hd.stream + SD_POS, 2, (i + 1) % HD_SLOTS * period * 4);
        int ms = hd_elapsed(20);
        assert(ms == 20);
        audio_clock += ms * 48;
        hd_pump();
        assert(!hd.error && hd.running);
    }
    assert(hd_elapsed(710) == 710 && !hd.running);
    hd_write(hd.stream + SD_POS, 2, 0);
    hd_pump();
    assert(hd.running);
    hd_write(hd.stream + SD_POS, 2, period * HD_SLOTS * 4 + 10);
    hd_elapsed(20);
    assert(hd.error);
    hd_stop();
    assert(!hd.running);
    hd.error = 0;
    hd_write(hd.stream + SD_POS, 2, 0);
}
static int fail_disable, fail_unmap, unmapped, freed;
static Status attrs(PciIo *io, u32 op, u64 mask, u64 *out) {
    assert((op == 1 && !(mask & 0x400)) || (op == 3 && mask == 0x400));
    return fail_disable;
}
static Status unmap(PciIo *io, void *token) {
    assert(token == &ring);
    unmapped++;
    return fail_unmap;
}
static Status release(PciIo *io, u64 pages, void *memory) {
    assert(memory == &ring && pages == HD_PAGES && unmapped > freed);
    freed++;
    return 0;
}
static void cleanup(PciIo *io) {
    release_audio_dma(io, 0, 1, 0x600, 0, 1, &ring, HD_PAGES, &ring);
}
int main(void) {
    static Boot boot = {.stall = nap};
    static PciIo io = {
        .mem_read = read_reg, .mem_write = write_reg, .attrs = attrs, .unmap = unmap, .free = release};
    bs = &boot;
    hd.io = &io;
    busy();
    stream(882);
    stream(960);
    fail_disable = 1;
    cleanup(&io);
    assert(!unmapped && !freed);
    fail_disable = 0;
    fail_unmap = 1;
    cleanup(&io);
    assert(unmapped == 1 && !freed);
    fail_unmap = 0;
    cleanup(&io);
    assert(unmapped == 2 && freed == 1);
    return 0;
}
