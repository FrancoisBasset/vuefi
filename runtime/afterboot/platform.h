// SPDX-License-Identifier: MIT
#pragma once
#include "../buffers.h"
#include "../local-image.h"
#include "../pointer.h"
#include "../cursor.h"

// No firmware file handles survive the transfer. Static assets were linked
// at build time. Readers opened by the image decoders can only read HTTP.
static int reader_open(Reader *r, Text path) {
    return 0;
}
static void reader_close(Reader *r) {}
static int reader_read(Reader *r, u64 offset, u32 bytes, void *out) {
#if USE_REMOTE
    if (r->remote) return remote_read(r->remote, offset, bytes, out);
#endif
    return 0;
}
static void storage_unavailable(void) {
    sys.status = L"No filesystem after ACPI handoff";
}
static void open_entry(int index) {
    storage_unavailable();
}
static void parent_dir(void) {
    storage_unavailable();
}
static void read_dir(void) {
    storage_unavailable();
}
static void scan_volumes(void) {
    storage_unavailable();
}
static void launch(Text path) {
    storage_unavailable();
}

#if BITMAP_COUNT
static u8 *bitmap_storage_alloc(int id, u32 bytes) {
    void *p = 0;
    return buffer_alloc(bytes, &p) ? 0 : p;
}
static void bitmap_storage_free(const u8 *bytes) {
    buffer_free((void *)bytes);
}
static Gif *gif_storage_alloc(int id) {
    return (Gif *)bitmap_storage_alloc(id, sizeof(Gif));
}
#endif
static void release_back_buffer(void) {
    if (spare) buffer_free(spare);
    spare = retained = 0;
}
#if USE_COMPOSITE
#include "../layerstore.h"
#endif

static void app_clock(void) {
    Time t;
    if (session_time(&t))
        set_clock(t.year, t.month, t.day, t.hour, t.minute, t.second);
    else
        copy(sys.clock, L"--:--:--", COUNT(sys.clock));
}

// The station owns the hardware. Only relative reports cross the handoff.
static Cursor app_cursor;
static PointDevice app_mouse;
static int wait_for_release;
static void reset_app_mouse(SessionMouse mouse) {
    int x = app_cursor.visible ? app_cursor.x : sys.width / 2;
    int y = app_cursor.visible ? app_cursor.y : sys.height / 2;
    sys.pointer = !!mouse.connected;
    app_cursor = (Cursor){.x = x, .y = y, .visible = sys.pointer};
    app_mouse = (PointDevice){0};
    pointer_x = sys.pointer ? x : -1;
    pointer_y = sys.pointer ? y : -1;
    // A button held before entering the app is not a new press.
    wait_for_release = mouse.left || mouse.right || mouse.side;
}
static void cancel_app_mouse(void) {
    if (app_cursor.down || app_cursor.right) pointer_input(app_cursor.x, app_cursor.y, 5, 0, 0, 0);
    last_click = 0;
}
static int poll_app_mouse(SessionMouse mouse, int *changed) {
    if (!!mouse.connected != sys.pointer) {
        if (!mouse.connected) cancel_app_mouse();
        reset_app_mouse(mouse);
        redraw();
        *changed = 1;
    }
    if (!sys.pointer) return 0;
    if (wait_for_release) {
        wait_for_release = mouse.left || mouse.right || mouse.side;
        mouse.left = mouse.right = mouse.side = 0;
    }
    Sample sample = {.x = mouse.dx,
                     .y = mouse.dy,
                     .wheel = mouse.wheel,
                     .left = mouse.left,
                     .right = mouse.right,
                     .side = mouse.side};
    Cursor *c = &app_cursor;
    if (!update_cursor(c, &app_mouse, sample)) return 0;
    *changed |= pointer_input(c->x, c->y, cursor_button(c), c->wheel, 0, 0);
    return 1;
}

static int session_app(const SessionLink *link, int state, Key key, u32 mods) {
    static u32 tick, frame, second;
#if VUEFI_DEV
    static int hidden;
#endif
    if (state == SESSION_ENTER) {
        // Mount immediately after handoff. Re-entering from the picker
        // preserves all component state and never replays onMounted.
#if VUEFI_DEV
        hidden = 0;
#endif
        int first = !session;
        bs = 0;
        st = 0;
        image_handle = 0;
        session = link;
        retained = 0;
        reset_app_mouse(link->mouse);
        if (first) {
            civil_time = link->clock;
            app_clock();
            start_app();
        } else {
            network_connect();
            network_update(0);
            app_clock();
            redraw();
        }
        if (VUEFI_DEV || !fault) present(&app_cursor, 1);
        tick = frame = second = session->millis();
#if VUEFI_DEV
    } else if (state == SESSION_PAUSE) {
        cancel_app_mouse();
        // Abort even a queued request before switching networks. No POST
        // or other request can be sent on the next access point.
        network_failed(L"Wi-Fi disconnected");
#if USE_WEB
        web_poll(0);
#endif
        return SESSION_PAUSE;
#endif
    } else if (state == SESSION_RUN) {
        int changed = 0;
#if VUEFI_DEV
        // F8 only lends the display to the station. In particular, keep
        // servicing network requests and timers without a pause or remount.
        if (hidden != link->mouse_info) {
            hidden = link->mouse_info;
            if (hidden) {
                cancel_app_mouse();
                release_keys(0);
            }
            reset_app_mouse(link->mouse);
            if (!hidden) {
                retained = 0;
                redraw();
                changed = 1;
            }
        }
#endif
        u32 now = session->millis();
        if (now - tick >= 20) {
            int ms = min_i((int)(now - tick), 1000);
            event_timer(ms);
            changed |= release_keys(ms);
            tick = now;
        }
        if (now - frame >= 4) {
            changed |= animate(min_i((int)(now - frame), 5000));
            frame = now;
        }
        if (now - second >= 1000) {
            app_clock();
#if USE_TIME
            if (!fault) app_tick();
            redraw();
            changed = 1;
#endif
            second = now;
        }
#if VUEFI_DEV
        if (hidden) return sys.exit_requested ? SESSION_STOP : SESSION_RUN;
#endif
        int input = translate(key);
        if (input) {
            key_event(input, mods, 3);
            changed = 1;
        }
        int moved = poll_app_mouse(link->mouse, &changed);
        if ((changed || moved) && !sys.exit_requested) present(&app_cursor, changed);
    } else {
        if (!fault) app_unmount();
#if PICTURE_COUNT
        picture_shutdown();
#endif
#if USE_REMOTE
        remote_shutdown();
#endif
#if USE_WEB
        web_shutdown();
#endif
        network_disconnect();
        return SESSION_STOP;
    }
    return sys.exit_requested ? SESSION_STOP : SESSION_RUN;
}

// LoaderData, not BootServicesData. Keep the original addresses to release
// every reservation if the user cancels or the final hardware check fails.
static void *backing[COUNT(app_regions)], *front;
static int prepare_app(u32 width, u32 height) {
    if (front || width < 640 || width > 8192 || height < 480 || height > 8192) return 0;
    sys.width = width;
    sys.height = height;
    usize bytes = 4ull * width * height;
    if (bs->alloc(2, bytes, &front)) return 0;
    pixels = front;
    for (int i = 0; i < COUNT(app_regions); i++) {
        usize size = (32u << 20) + 32;
        if (bs->alloc(2, size, &backing[i]) || !region_init(app_regions + i, backing[i], size)) return 0;
    }
    if (bytes <= (32u << 20)) {
        void *room;
        if (!buffer_alloc(bytes, &room)) spare = room;
    }
    return 1;
}

static SessionClient client = {SESSION_ABI, sizeof(SessionClient), 0, prepare_app, session_app};
static Status startup_error(Text message) {
#if VUEFI_DEV
    if (st->output && st->output->print) st->output->print(st->output, message);
#endif
    return 0x8000000000000003ULL;
}
static Status start_companion(Handle handle) {
    Loaded *app = protocol(handle, &loaded_id);
    if (!app || load_local_image(app->device, L"\\EFI\\VNET9560.EFI", &client.child))
        return startup_error(L"VueFI: copy all of EFI, including EFI/VNET9560.EFI.\r\n");
    if (bs->install(&handle, &session_id, 0, &client)) {
        bs->unload(client.child);
        return startup_error(L"VueFI: cannot register the Wi-Fi session.\r\n");
    }
    Status result = bs->start(client.child, 0, 0);
    // Only cancellation or refusal BEFORE ExitBootServices can return here.
    bs->uninstall(handle, &session_id, &client);
    return result;
}
static void release_app(void) {
    for (int i = 0; i < COUNT(backing); ++i) {
        if (backing[i]) bs->free(backing[i]);
        backing[i] = 0;
        app_regions[i] = (AppRegion){0};
    }
    if (front) bs->free(front);
    front = pixels = spare = retained = 0;
}
#if !VUEFI_DEV
// Without a valid profile or a qualifying board, never silently request
// ACPI or take over DMA. Use the ordinary firmware loop for the same app.
// The absent session reports a network failure instead of queuing forever.
static Status run_offline(void) {
    if (!bs->locate || !bs->event || !bs->timer || !bs->wait || !bs->check || !bs->close || !bs->notify ||
        !bs->stall || !bs->handles || !st->input || !st->input->read)
        return startup_error(0);
    display = st->output_handle ? protocol(st->output_handle, &graphics_id) : 0;
    if (!display) display = protocol(0, &graphics_id);
    if (!display || !display->blit || !display->mode || !display->mode->info ||
        !prepare_app(display->mode->info->width, display->mode->info->height))
        return startup_error(0);
    if (st->output && st->output->show) st->output->show(st->output, 0);
    pointers();
    refresh_clock();
    Status result = run();
    session_app(0, SESSION_STOP, (Key){0}, 0);
    return result;
}
#endif
Status efi_main(Handle handle, System *system) {
    static u16 vendor[128];
    image_handle = handle;
    st = system;
    bs = st->boot;
    if (!bs || !bs->load || !bs->start || !bs->install || !bs->uninstall || !bs->unload || !bs->protocol ||
        !bs->alloc || !bs->free)
        return startup_error(L"VueFI: missing loader services.\r\n");
    copy(vendor, st->vendor ? st->vendor : L"Unknown", COUNT(vendor));
    sys.vendor = vendor;
    sys.status = L"Ready";
    copy(sys.version, L"0.00", COUNT(sys.version));
    sys.version[0] = (u16)('0' + (st->header.revision >> 16));
    two(sys.version + 2, st->header.revision & 0xffff);
    if (bs->watchdog) bs->watchdog(0, 0, 0, 0);
    Status result = start_companion(handle);
    release_app();
#if !VUEFI_DEV
    result = run_offline();
    release_app();
#endif
    if (st->output && st->output->show) st->output->show(st->output, 1);
    return result;
}
