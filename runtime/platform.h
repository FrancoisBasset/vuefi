#pragma once
static void two(u16 *to, int n) {
    to[0] = (u16)('0' + (n / 10) % 10);
    to[1] = (u16)('0' + n % 10);
}
static void set_clock(int year, int month, int day, int hour, int minute, int second) {
    copy(sys.clock, L"00:00:00", COUNT(sys.clock));
    two(sys.clock, hour);
    two(sys.clock + 3, minute);
    two(sys.clock + 6, second);
    copy(sys.date, L"0000-00-00", COUNT(sys.date));
    two(sys.date, year / 100);
    two(sys.date + 2, year);
    two(sys.date + 5, month);
    two(sys.date + 8, day);
}

#ifdef PREVIEW
#include "preview.h"
#else
#include "efi.h"
static int translate(Key key) {
    switch (key.scan) {
    case 1:
        return KEY_UP;
    case 2:
        return KEY_DOWN;
    case 3:
        return KEY_RIGHT;
    case 4:
        return KEY_LEFT;
    case 5:
        return KEY_HOME;
    case 6:
        return KEY_END;
    case 7:
        return KEY_INSERT;
    case 8:
        return KEY_DELETE;
    case 9:
        return 65541;
    case 10:
        return 65542;
    case 23:
        return KEY_ESCAPE;
    default:
        if (key.scan >= 11 && key.scan <= 22) return KEY_F1 + key.scan - 11;
        return key.character == 27 ? KEY_ESCAPE : key.character;
    }
}
// Production Acer apps can keep running under boot services if the
// companion declines the ACPI handoff. Share the ordinary input loop.
#if !NET_ACER_APP || !VUEFI_DEV
#include "pointer.h"
#if USE_DEVICES
#include "devices.h"
#endif
#if USE_AUDIO
#include "output.h"
#endif

#if USE_MEDIA || USE_ANIMATION || USE_NETWORK
// x86-64 timestamp counter calibrated against firmware Stall. Periodic
// events can coalesce while the GOP is transferring a large frame.
static u64 ticks_per_ms, last_frame;
static void clock_begin(void) {
    ticks_per_ms = ~0ULL;
    for (int i = 0; i < 5; ++i) {
        u64 t = __builtin_ia32_rdtsc();
        bs->stall(5000);
        last_frame = __builtin_ia32_rdtsc();
        u64 sample = (last_frame - t) / 5;
        if (sample < ticks_per_ms) ticks_per_ms = sample;
    }
    if (ticks_per_ms < 10000 || ticks_per_ms > 20000000) ticks_per_ms = 0;
}
static int elapsed_ms(void) {
    u64 now = __builtin_ia32_rdtsc();
    if (!ticks_per_ms || now < last_frame) {
        last_frame = now;
        return 20;
    }
    u64 delta = (now - last_frame) / ticks_per_ms;
    last_frame += delta * ticks_per_ms;
    return delta > 5000 ? 20 : (int)delta;
}
#endif

#if !NET_ACER_APP
static int conventional_memory(void);
static void reserve_back_buffer(void) {
    // At most a second 4K frame. Leave room for another application,
    // a streaming cache and firmware allocations. Blt also works without it.
    int size = sys.width * sys.height * 4;
    if (size > 32 * 1024 * 1024 || conventional_memory() < 32 + size / (1024 * 1024)) return;
    void *room = 0;
    if (!bs->alloc(2, size, &room)) spare = room;
}
static void release_back_buffer(void) {
    if (spare) bs->free(spare);
    spare = retained = 0;
}
#if USE_COMPOSITE
#include "layerstore.h"
#endif
#include "storage.h"
#if BITMAP_COUNT
static u8 *bitmap_storage_alloc(int id, u32 bytes) {
    void *room = 0;
    if (bs->alloc(2, bytes, &room)) return 0;
    return room;
}
static void bitmap_storage_free(const u8 *bytes) {
    bs->free((void *)bytes);
}
static Gif *gif_storage_alloc(int id) {
    return (Gif *)bitmap_storage_alloc(id, sizeof(Gif));
}
#endif
#endif
static void refresh_clock(void) {
    Time t;
    if (st->runtime && st->runtime->time && !st->runtime->time(&t, 0))
        set_clock(t.year, t.month, t.day, t.hour, t.minute, t.second);
    else
        copy(sys.clock, L"--:--:--", COUNT(sys.clock));
}
#if !NET_ACER_APP
static int conventional_memory(void) {
    u64 size = 0, stride = 0, key;
    u32 version;
    bs->map(&size, 0, &key, &stride, &version);
    if (!size || size > 16 * 1024 * 1024) return -1;
    size += 4096;
    void *buffer = 0;
    if (bs->alloc(2, size, &buffer)) return -1;
    int result = -1;
    if (!bs->map(&size, buffer, &key, &stride, &version) && stride >= sizeof(MemoryRange)) {
        u64 pages = 0;
        for (u64 pos = 0; pos + stride <= size; pos += stride) {
            MemoryRange *range = (MemoryRange *)((u8 *)buffer + pos);
            if (range->type == 7) pages += range->pages;
        }
        result = (int)(pages / 256);
    }
    bs->free(buffer);
    return result;
}
#endif
#include "cursor.h"
static Status run(void) {
    InputEx *extended = st->input_handle ? protocol(st->input_handle, &input_ex_id) : 0;
    if (extended && (!extended->read || !extended->ready)) extended = 0;
    Handle events[2] = {0, extended ? extended->ready : st->input->ready};
    int timer = !bs->event(0x80000000u, 0, 0, 0, &events[0]);
    if (timer && bs->timer(events[0], 1, 200000)) {
        bs->close(events[0]);
        timer = 0;
    }
    Cursor c = {.x = sys.width / 2, .y = sys.height / 2};
    int ticks = 0, burst = 0;
    Handle connected = watch_pointers();
    start_app();
    Status result = VUEFI_DEV || !fault ? present(&c, 1) : 0;
#if USE_MEDIA || USE_ANIMATION || USE_NETWORK
    clock_begin();
#if USE_AUDIO && USE_MEDIA
    int revision = audio_revision;
    if (!fault && audio_active()) pump_audio();
#endif
#endif
    while (!result && !sys.exit_requested) {
        u64 which = 0;
        // Drain queued movement and short clicks promptly, then go back to
        // sleeping. Check the periodic event even during sustained motion.
        if (timer && burst)
            which = bs->check(events[0]) != 0;
        else if (timer) {
#if USE_AUDIO && USE_MEDIA
            if (!uac.selected || !usb_audio_wait(events, &which))
#endif
                result = bs->wait(events[1] ? 2 : 1, events, &which);
            if (result) break;
        } else
            bs->stall(20000);
        int changed = 0;
        if (which == 0) {
            event_timer(20);
            changed |= release_keys(20);
        }
#if USE_MEDIA || USE_ANIMATION || USE_NETWORK
        int elapsed = which ? 0 : elapsed_ms();
#if USE_AUDIO && USE_MEDIA
        if (!which) elapsed = device_elapsed(elapsed);
#endif
        changed |= animate(elapsed);
#endif
        if (which == 0 && ++ticks >= 50) {
            ticks = 0;
#if USE_TIME
            refresh_clock();
            if (!fault) app_tick();
            redraw();
            changed = 1;
#endif
        }
        ExtendedKey k = {0};
        Status read = extended ? extended->read(extended, &k) : st->input->read(st->input, &k.key);
        if (!read && translate(k.key)) {
            u32 mask = k.shift & 0x80000000u ? k.shift : 0;
            int mods = (mask & 3 ? MOD_SHIFT : 0) | (mask & 12 ? MOD_CTRL : 0) | (mask & 48 ? MOD_ALT : 0) |
                       (mask & 192 ? MOD_META : 0);
            key_event(translate(k.key), mods, 3);
            changed = 1;
        } else if (extended && read && read != 0x8000000000000006ULL) {
            extended = 0;
            events[1] = st->input->ready;
        }
        if (connected && !bs->check(connected)) pointers();
        int moved = read_mouse(&c);
        burst = moved && burst < 4 ? burst + 1 : 0;
        if (moved)
            changed |= pointer_input(c.x, c.y,
                                     c.context   ? 3
                                     : c.right   ? 4
                                     : c.pressed ? 1
                                     : c.down    ? 2
                                                 : 0,
                                     c.wheel, c.absolute, 0);
#if USE_AUDIO && USE_MEDIA
        if (revision != audio_revision || fault || !audio_active()) {
            stop_audio();
            revision = audio_revision;
        }
        if (!fault && audio_active()) pump_audio();
        if (uac.error || firmware_audio.error || dac.error || hd.error) {
            if (uac.error)
                sys.audio_failure = sys.usb_audio;
            else if (firmware_audio.error)
                sys.audio_failure = L"UEFI Audio I/O playback failed";
            else if (hd.error)
                sys.audio_failure = hd.power_error ? hd.power_error : L"HD Audio setup or DMA stalled";
            else
                sys.audio_failure = L"AC97 DMA stalled";
            sys.status = sys.audio_failure;
#if USE_DEVICES
            if (hd.error) hw_stage(hd.handle, L"HD Audio", sys.audio_failure);
            if (dac.error) hw_stage(dac.handle, L"AC97", L"Output DMA stalled");
#endif
            close_audio();
            sys.audio = 0;
            sys.audio_device = L"Unavailable";
            redraw();
            changed = 1;
        }
#endif
        if ((changed || moved) && !sys.exit_requested) result = present(&c, changed);
    }
    if (connected) bs->close(connected);
    if (timer) bs->close(events[0]);
#if !VUEFI_DEV
    if (fault && !result) return 0x8000000000000015ULL; // EFI_ABORTED
#endif
    return result;
}
#endif
#if NET_ACER_APP
#include "afterboot/platform.h"
#else
Status efi_main(Handle handle, System *system) {
    st = system;
    bs = st->boot;
    image_handle = handle;
    display = st->output_handle ? protocol(st->output_handle, &graphics_id) : 0;
    if (!display) display = protocol(0, &graphics_id);
    if (!display || !display->mode || !display->mode->info || !st->input) {
#if VUEFI_DEV
        if (st->output) st->output->print(st->output, L"VueFI requires GOP graphics and keyboard input.\r\n");
#endif
        return 0x8000000000000003ULL;
    }
    sys.width = display->mode->info->width;
    sys.height = display->mode->info->height;
    if (sys.width <= 0 || sys.width > 8192 || sys.height <= 0 || sys.height > 8192)
        return 0x8000000000000003ULL;
    void *buffer = 0;
    Status result = bs->alloc(2, (u64)sys.width * sys.height * 4, &buffer);
    if (result) return result;
    pixels = buffer;
    reserve_back_buffer();
    bs->watchdog(0, 0, 0, 0);
    if (st->output) {
        st->output->clear(st->output);
        st->output->show(st->output, 0);
    }
    sys.vendor = st->vendor ? st->vendor : L"Unknown";
    sys.status = L"Ready";
    copy(sys.version, L"0.00", COUNT(sys.version));
    sys.version[0] = (u16)('0' + (st->header.revision >> 16));
    two(sys.version + 2, st->header.revision & 0xffff);
    pointers();
#if USE_STORAGE || USE_STREAM
    Loaded *loaded = protocol(handle, &loaded_id);
    if (loaded) device = loaded->device;
    sys.path[0] = '\\';
#if USE_VOLUMES
    scan_volumes();
#endif
#if USE_FILES
    read_dir();
#endif
#endif
#if USE_MEMORY
    sys.memory = conventional_memory();
#endif
#if USE_TIME
    refresh_clock();
#endif
#if USE_DEVICES
    scan_hardware();
#endif
#if USE_AUDIO
    open_audio();
#endif
    result = run();
    if (!fault) app_unmount();
#if USE_NETWORK
#if USE_WEB
#if USE_REMOTE
    remote_shutdown();
#endif
#if USE_RADIO
    station_stop();
#endif
#if USE_DOWNLOAD
    download_cancel();
#endif
    web_shutdown();
#endif
    network_disconnect();
    adapter_close();
#if NET_WIFI
    wifi_shutdown();
#endif
#endif
#if PICTURE_COUNT
    picture_shutdown();
#endif
#if USE_STREAM
    stream_close_all();
#endif
#if USE_AUDIO
    close_audio();
#endif
#if USE_COMPOSITE
    release_layers();
#endif
    release_back_buffer();
    bs->free(pixels);
    if (st->output) {
        st->output->clear(st->output);
        st->output->show(st->output, 1);
    }
    return result;
}
#endif
#endif
