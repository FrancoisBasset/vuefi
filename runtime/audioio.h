#pragma once
// EFI_AUDIO_IO_PROTOCOL revision 4 (OpenCorePkg, AudioIo.h). The provider
// owns the controller and DMA. Never mix PCI programming with its calls.
typedef struct AudioIo AudioIo;
typedef struct {
    u32 type, bits, rates, device, location, surface;
} AudioPort;
typedef void (*PlaybackDone)(AudioIo *, void *);
struct AudioIo {
    u64 revision;
    Status (*ports)(AudioIo *, AudioPort **, u64 *);
    void *gain;
    Status (*setup)(AudioIo *, u64, signed char, u32, u32, u8, u64);
    void *play;
    Status (*submit)(AudioIo *, void *, u64, u64, PlaybackDone, void *);
    Status (*stop)(AudioIo *);
};
_Static_assert(sizeof(AudioPort) == 24 && __builtin_offsetof(AudioIo, stop) == 48, "EFI Audio I/O ABI");
static const Guid audio_io_id = {
    0x22266891, 0x2032, 0x4bae, {0xb7, 0xb5, 0x43, 0x74, 0xe7, 0x32, 0x09, 0x49}};
enum { IO_BITS16 = 2, IO_44 = 32, IO_48 = 64, IO_FRAMES = AUDIO_PERIOD * 75, IO_GUARD = 512 * 1024 };
typedef struct {
    int index, kind, rate;
} FirmwarePort;
static struct {
    AudioIo *driver;
    Handle handle;
    FirmwarePort ports[16];
    int count, selected, running, configured, error, lead;
    short *pcm;
    u32 deadline;
} firmware_audio;
static int firmware_restart;
static Text firmware_output_name(int kind) {
    switch (kind) {
    case 0:
        return L"Line out";
    case 1:
        return L"Speakers";
    case 2:
        return L"Headphones";
    case 3:
        return L"Digital audio";
    case 5:
        return L"HDMI";
    default:
        return L"Firmware output";
    }
}
static void firmware_stop(void) {
    if (!firmware_audio.driver || !firmware_audio.running) return;
    if (firmware_audio.driver->stop(firmware_audio.driver)) {
        firmware_audio.error = 1;
        return;
    }
    firmware_audio.running = 0;
    firmware_audio.lead = 0;
}
static void firmware_close(void) {
    firmware_stop();
    // A provider that rejected Stop may still have the pointer. Neither
    // recycle its PCM memory nor give it callbacks into an unloaded image.
    if (firmware_audio.pcm && !firmware_audio.running) bs->free(firmware_audio.pcm);
    if (firmware_audio.handle)
        bs->close_protocol(firmware_audio.handle, &audio_io_id, image_handle, firmware_audio.handle);
    memset(&firmware_audio, 0, sizeof firmware_audio);
}
static int firmware_configure(int slot) {
    AudioIo *io = firmware_audio.driver;
    FirmwarePort port = firmware_audio.ports[slot];
    firmware_stop();
    if (firmware_audio.error) return 0;
    u32 frequency = port.rate == 48000 ? IO_48 : IO_44;
    if (io->setup(io, 1ull << port.index, -12, frequency, IO_BITS16, 2, 0)) return 0;
    firmware_audio.selected = slot;
    firmware_audio.configured = 1;
    return 1;
}
static int firmware_claim(Handle handle) {
    AudioIo *io = 0;
    if (bs->open_protocol(handle, &audio_io_id, (void **)&io, image_handle, handle, 0x10)) return 0;
    firmware_audio.handle = handle;
    firmware_audio.driver = io;
    if (!io || io->revision != 4 || !io->ports || !io->setup || !io->submit || !io->stop) return 0;
    AudioPort *ports = 0;
    u64 count = 0;
    if (io->ports(io, &ports, &count) || !ports) return 0;
    // Prefer a fixed analog output to a jack or a digital display. Do
    // not infer jack presence when the protocol cannot report it.
    const int priorities[] = {1, 2, 0, 5, 3, 6};
    for (int k = 0; k < COUNT(priorities); k++) {
        for (u64 i = 0; i < count && i < 64 && firmware_audio.count < COUNT(firmware_audio.ports); i++) {
            AudioPort p = ports[i];
            if (p.type || p.device != priorities[k] || !(p.bits & IO_BITS16) || !(p.rates & (IO_48 | IO_44)))
                continue;
            firmware_audio.ports[firmware_audio.count++] =
                (FirmwarePort){i, p.device, (p.rates & IO_48) ? 48000 : 44100};
        }
    }
    bs->free(ports);
    if (!firmware_audio.count) return 0;
#if USE_MEDIA
    void *buf = 0;
    if (bs->alloc(2, IO_FRAMES * 4 + IO_GUARD, &buf)) return 0;
    firmware_audio.pcm = buf;
#endif
    return 1;
}
static int firmware_open(void) {
    Handle *list = 0;
    u64 count = 0;
    if (!bs->handles || bs->handles(2, &audio_io_id, 0, &count, &list)) return 0;
    int ok = 0;
    for (u64 i = 0; i < count && !ok; i++) {
        ok = firmware_claim(list[i]);
        if (!ok) firmware_close();
    }
    if (list) bs->free(list);
    return ok;
}
#if USE_MEDIA
static void firmware_pump(void) {
    // The protocol exposes a finite buffer and no DMA cursor. Use the
    // monotonic mixer clock for handoffs and keep the input until Stop.
    AudioIo *io = firmware_audio.driver;
    int lead = firmware_restart && !firmware_audio.lead;
    if (firmware_audio.running) {
        if ((int)(audio_clock - firmware_audio.deadline) < 0) return;
        firmware_stop();
    }
    if (firmware_audio.error) return;
    if (!firmware_audio.configured && !firmware_configure(firmware_audio.selected)) {
        firmware_audio.error = 1;
        return;
    }
    short *stereo = firmware_audio.pcm;
    // A provider can retain the previous DMA position while a virtual
    // controller restarts at zero. Limit the first handoff after a stop
    // to two periods. That also bounds any stale offset before
    // starting the main buffer. Both submissions carry the actual mix.
    int period = lead ? 2 * AUDIO_PERIOD : IO_FRAMES;
    int frames = period;
    audio_mix(stereo, frames, 0);
    if (firmware_audio.ports[firmware_audio.selected].rate == 44100) {
        frames = frames * 147 / 160;
        compact_44100(stereo, frames);
    }
    // Some virtual HDA controllers reset the DMA position on every run.
    // AudioDxe counts that jump as a wrap of its 512 KiB ring and can
    // signal end-of-buffer at the first poll. Reserve one silent lap
    // after the payload. The explicit stop above still uses media time.
    int bytes = frames * 4;
    memset((u8 *)stereo + bytes, 0, IO_GUARD);
    if (io->submit(io, stereo, bytes + IO_GUARD, 0, 0, 0)) {
        firmware_audio.error = 1;
        return;
    }
    firmware_audio.running = 1;
    firmware_audio.lead = lead;
    firmware_audio.deadline = audio_clock + period;
    firmware_restart = 1;
}
#endif
