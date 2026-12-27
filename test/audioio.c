// Revision negotiation and lifetime of asynchronous firmware buffers.
#include <assert.h>
#include "base.h"
#include "efi.h"
#define USE_MEDIA 1
static u32 audio_clock;
static void audio_mix(short *dst, int frames, int delay) {
    for (int i = 0; i < frames; i++) {
        dst[i * 2] = (short)i;
        dst[i * 2 + 1] = (short)-i;
    }
}
#include "output.h"
static short samples[IO_FRAMES * 2 + IO_GUARD / 2];
static AudioPort ports[] = {{1, IO_BITS16, IO_48, 4}, // microphone
                            {0, IO_BITS16, IO_48, 5},
                            {0, IO_BITS16, IO_44, 1},
                            {0, 1, IO_44, 0}, // 8-bit only
                            {0, IO_BITS16, IO_48 | IO_44, 2}};
static int closes, freed_pcm, freed_ports, running, refuse, rate, submits;
static Status list(AudioIo *io, AudioPort **out, u64 *count) {
    *out = ports;
    *count = COUNT(ports);
    return 0;
}
static Status setup(AudioIo *io, u64 mask, signed char gain, u32 freq, u32 bits, u8 n, u64 delay) {
    assert(!running && gain < 0 && bits == IO_BITS16 && n == 2);
    assert(mask == (1ull << 2) ? freq == IO_44 : (mask == (1ull << 4) && freq == IO_48));
    rate = freq;
    return 0;
}
static Status submit(AudioIo *io, void *data, u64 length, u64 off, PlaybackDone cb, void *ctx) {
    assert(!running && data == samples && !off && !cb && !ctx);
    int input = submits == 0 ? IO_FRAMES : 2 * AUDIO_PERIOD;
    assert(length == (rate == IO_44 ? input * 147 / 160 : input) * 4 + IO_GUARD);
    assert(samples[294] == (rate == IO_44 ? 160 : 147));
    ++submits;
    running = 1;
    return 0;
}
static Status stop(AudioIo *io) {
    assert(running);
    if (refuse) return 3;
    running = 0;
    return 0;
}
static AudioIo provider = {.revision = 3, .ports = list, .setup = setup, .submit = submit, .stop = stop};
static Status open(Handle h, const Guid *g, void **out, Handle agent, Handle owner, u32 flags) {
    assert(h == owner && h == &provider && flags == 0x10 && g == &audio_io_id);
    *out = h;
    return 0;
}
static Status close(Handle h, const Guid *g, Handle agent, Handle owner) {
    assert(h == owner && h == &provider);
    ++closes;
    return 0;
}
static Status alloc(u32 type, u64 bytes, void **out) {
    assert(type == 2 && bytes == sizeof samples);
    *out = samples;
    return 0;
}
static Status release(void *p) {
    if (p == ports)
        ++freed_ports;
    else {
        assert(p == samples && !running);
        ++freed_pcm;
    }
    return 0;
}
int main(void) {
    static Boot boot = {.open_protocol = open, .close_protocol = close, .alloc = alloc, .free = release};
    bs = &boot;
    assert(!firmware_claim(&provider));
    firmware_close();
    assert(closes == 1 && !freed_ports && !freed_pcm);
    provider.revision = 4;
    assert(firmware_claim(&provider));
    assert(firmware_audio.count == 3 && firmware_audio.ports[0].index == 2);
    assert(firmware_audio.ports[1].index == 4 && firmware_audio.ports[2].index == 1);
    audio_clock = ~0u - 100;
    pump_audio();
    assert(rate == IO_44 && submits == 1 && running);
    audio_clock += IO_FRAMES - 1;
    pump_audio();
    assert(submits == 1);
    assert(firmware_configure(1) && rate == IO_48 && !running);
    pump_audio();
    assert(submits == 2 && running);
    firmware_close();
    assert(closes == 2 && freed_ports == 1 && freed_pcm == 1);
    assert(firmware_claim(&provider));
    pump_audio();
    refuse = 1;
    firmware_close();
    assert(closes == 3 && freed_ports == 2 && freed_pcm == 1 && running);
    return 0;
}
