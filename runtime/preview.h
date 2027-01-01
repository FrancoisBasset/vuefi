#pragma once
#if USE_DEVICES
static void detect_network_drivers(void) {
    sys.status = L"Preview only. Boot in UEFI to check drivers.";
}
#endif
#if USE_OUTPUTS
static void select_output(int index) {
    check(index == 0, L"Select an available output");
}
static void refresh_outputs(void) {
    init_outputs();
    output_add(L"System output", L"Web Audio", 48000, 0, 1, 1);
    ++audio_revision;
}
#endif
// Host simulator. It has no imports, and no access to the developer's filesystem.
static u32 screen[1920 * 1200];
#if USE_COMPOSITE
static int grow_layers(int need) {
    return 0; // The preview has a fixed, import-free memory.
}
#endif
#if BITMAP_COUNT
#if REMOTE_PICTURES || REMOTE_WALLS
#include "afterboot/arena.h"
// Keep the WebAssembly buffer stable for JS views. Decoded pixels, GIF
// state and restore rectangles share one arena, regardless of list length.
static AppRegion preview_images;
static void *preview_image_alloc(u32 bytes) {
    // Keep the span headers and alignment outside the decoded image budget.
    static _Alignas(16) u8 storage[REMOTE_BITMAP_BYTES + 2 * sizeof(PoolSpan) * COUNT(image_blocks)];
    if (!preview_images.base) region_init(&preview_images, storage, sizeof storage);
    return region_take(&preview_images, bytes);
}
#endif
static Gif *gif_storage_alloc(int id) {
    if ((u32)id >= BITMAP_COUNT) return 0;
#if REMOTE_BITMAP_FIRST
    static Gif animations[REMOTE_BITMAP_FIRST];
    if (id < REMOTE_BITMAP_FIRST) return animations + id;
#endif
#if REMOTE_PICTURES || REMOTE_WALLS
    return preview_image_alloc(sizeof(Gif));
#else
    return 0;
#endif
}
static u8 *bitmap_storage_alloc(int id, u32 bytes) {
    static u8 work[PHOTO_WORK_MAX];
    if (id == -1) return bytes <= sizeof(work) ? work : 0;
    if ((u32)id >= BITMAP_COUNT * 2 || bytes > BITMAP_PIXELS * 4) return 0;
#if REMOTE_BITMAP_FIRST
    // Local file pickers retain their own storage, including a separate
    // GIF restore surface identified by BITMAP_COUNT + id.
    static u8 room[2][REMOTE_BITMAP_FIRST][BITMAP_PIXELS * 4];
    if (id % BITMAP_COUNT < REMOTE_BITMAP_FIRST) return room[id / BITMAP_COUNT][id % BITMAP_COUNT];
#endif
#if REMOTE_PICTURES || REMOTE_WALLS
    return preview_image_alloc(bytes);
#else
    return 0;
#endif
}
static void bitmap_storage_free(const u8 *bytes) {
#if REMOTE_PICTURES || REMOTE_WALLS
    if ((usize)bytes - (usize)preview_images.base < preview_images.bytes)
        check(region_return(&preview_images, (void *)bytes), L"Invalid image buffer");
#endif
}
#endif
#include "memory_files.h"
#if USE_REPORT
static void export_report(int index) {
    sys.status = L"Preview only - no volume written";
}
#endif
#define EXPORT(name) __attribute__((export_name(#name)))
typedef struct {
    void *ptr;
    int size;
} Binding;
EXPORT(init) u32 *init(int width, int height) {
    pixels = screen;
#if USE_COMPOSITE
    static u32 room[2 * 1920 * 1200];
    layer_data = room;
    layer_space = 2 * clamp(width, 1, 1920) * clamp(height, 1, 1200);
#endif
    sys.width = clamp(width, 1, 1920);
    sys.height = clamp(height, 1, 1200);
    sys.vendor = L"VueFI Preview";
    sys.status = L"Ready";
    sys.path[0] = '\\';
    sys.memory = 192;
    sys.pointer = 1;
    sys.audio = 1;
    sys.audio_device = L"Web Audio";
    sys.usb_audio = L"USB audio unavailable in preview";
#if USE_OUTPUTS
    test_transfer_ms = -1;
    master_volume = 100;
    master_muted = 0;
    refresh_outputs();
#endif
#if USE_DEVICES
    num_pci_devices = device_limit = 0;
    Hardware *simulated = hw_add(0, 0, 0, L"Preview");
    simulated->driver = L"Web Audio";
    simulated->status = L"Simulated output";
    simulated->rate = 48000;
#endif
    copy(sys.version, L"2.10", COUNT(sys.version));
#if USE_VOLUMES
    scan_volumes();
#endif
#if USE_FILES
    read_dir();
#endif
    start_app();
    return pixels;
}
EXPORT(key) void key(int k) {
    keyboard(k);
}
EXPORT(key_event) void preview_key(int key, int modifiers, int phase) {
    key_event(key, modifiers & 15, phase);
}
EXPORT(release_keys) void preview_release(void) {
    release_keys(0);
}
EXPORT(unmount) void unmount(void) {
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
#endif
#if PICTURE_COUNT
    picture_shutdown();
#endif
#if USE_STREAM
    stream_close_all();
#endif
}
#if USE_MEDIA || USE_ANIMATION || USE_NETWORK
EXPORT(advance) int advance(int ms) {
    return pixels ? animate(clamp(ms, 0, 5000)) : 0;
}
#endif
#if USE_MEDIA
#if USE_AUDIO
EXPORT(audio_revision) int revision(void) {
    return audio_revision;
}
EXPORT(sound_clock) u32 sound_clock(void) {
    return audio_clock;
}
EXPORT(pcm) short *pcm(int frames, int offset) {
    static short sound[8192];
    if (fault || !audio_active() || frames < 1 || frames > 4096) return 0;
    audio_mix(sound, frames, clamp(offset, 0, 48000));
    return sound;
}
#endif
#endif
EXPORT(pointer) int pointer(int x, int y, int pressed, int wheel) {
    pointer_event(x, y, pressed, wheel);
    return cursor_kind();
}
EXPORT(pointer_input) int preview_pointer(int x, int y, int pressed, int wheel, int touch, int modifiers) {
    pointer_input(x, y, pressed, wheel, !!touch, modifiers);
    return cursor_kind();
}
EXPORT(event_time) void event_time(int ms) {
    event_timer(clamp(ms, 0, 1000));
    if (ms > 0) release_keys(clamp(ms, 1, 1000));
}
EXPORT(node_state) int node_state(int i, int field) {
    if (fault || i < 0 || i >= count) return -1;
    Node *n = nodes + i;
    return field == 0   ? focus == i
           : field == 1 ? n->hidden
           : field == 2 ? n->disabled
           : field == 3 ? n->field.checked
           : field == 4 ? n->state && n->state->invalid
           : field == 5 ? n->interactive
                        : n->field.type;
}
EXPORT(node_id) Text node_id(int i) {
    return !fault && i >= 0 && i < count ? nodes[i].id : 0;
}
EXPORT(exited) int exited(void) {
    return sys.exit_requested;
}
EXPORT(tick) int tick(int y, int m, int d, int h, int min, int sec, int step) {
#if USE_TIME
    set_clock(y, m, d, h, min, sec);
    if (step && !fault) app_tick();
    if (pixels) redraw();
    return 1;
#else
    return 0;
#endif
}
// Read-only inspection for integration tests and assistive text in the preview.
EXPORT(node_count) int node_count(void) {
    return fault ? 0 : count;
}
EXPORT(node_text) Text node_text(int i) {
    if (fault || i < 0 || i >= count || !nodes[i].font) return 0;
    return pool + nodes[i].start;
}
EXPORT(error_text) Text error_text(void) {
    return fault;
}
EXPORT(bounds) int bounds(int i, int field) {
    if (fault || i < 0 || i >= count) return -1;
    Node *n = &nodes[i];
    return field == 0 ? n->x : field == 1 ? n->y - scroll : field == 2 ? n->w : n->h;
}
#if USE_CURSOR_IMAGES
EXPORT(cursor_asset) int cursor_asset(int field) {
    Style *s = cursor_style();
    if (!s) return 0;
    const Image *im = s->cursor_image;
    switch (field) {
    case 0:
        return (int)(usize)im->rgba;
    case 1:
        return im->width;
    case 2:
        return im->height;
    case 3:
        return s->hot_x;
    default:
        return s->hot_y;
    }
}
#endif
