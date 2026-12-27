#pragma once
// Host simulator. It has no imports, and no access to the developer's filesystem.
static u32 screen[1920 * 1200];
#if USE_COMPOSITE
static int grow_layers(int need) {
    return 0; // The preview has a fixed, import-free memory.
}
#endif
#if BITMAP_COUNT
static Gif *gif_alloc(int id) {
    static Gif animations[BITMAP_COUNT];
    return (u32)id < BITMAP_COUNT ? animations + id : 0;
}
static u8 *bitmap_alloc(int id, u32 bytes) {
    // GIF can request one additional surface for restore-previous.
    static u8 room[BITMAP_COUNT * 2][BITMAP_PIXELS * 4];
    static u8 work[PHOTO_WORK_MAX];
    if (id == -1) return bytes <= sizeof(work) ? work : 0;
    if ((u32)id >= COUNT(room) || bytes > sizeof(room[0])) return 0;
    return room[id];
}
static void bitmap_free(const u8 *bytes) {}
#endif
static int same_name(Text a, Text b) {
    for (; *a && *b; a++, b++) {
        int p = *a, q = *b;
        if (p >= 'a' && p <= 'z') p -= 32;
        if (q >= 'a' && q <= 'z') q -= 32;
        if (p != q) return 0;
    }
    return *a == *b;
}
static int reader_open(Reader *r, Text path) {
#if USE_PACKAGED
    if (path[0] != '\\' && path_volume(&path) != 0) return 0;
    for (const Packaged *f = packaged; f->path; f++)
        if (same_name(f->path, path)) {
            r->handle = (void *)f->data;
            r->size = f->size;
            return 1;
        }
#endif
    return 0;
}
static int reader_read(Reader *r, u32 offset, u32 bytes, void *out) {
    if (offset > r->size || bytes > r->size - offset) return 0;
    memcpy(out, (const u8 *)r->handle + offset, bytes);
    return 1;
}
static void reader_close(Reader *r) {
    r->handle = 0;
}
#if USE_STREAM
#if USE_MOVIE
// Reserve one slot per possible file-backed movie. Other media, including
// converted films, never need this memory.
static MovieStream movies[MOVIE_COUNT];
static int movie_reserve(MovieStream *m, u32 bytes) {
    static u64 workspace[MOVIE_COUNT][AVC_MAX_BYTES / 8];
    if (bytes > AVC_MAX_BYTES) return 0;
    m->state = workspace[m - movies];
    return 1;
}
#endif
static Stream *file_open(Player *p, Text path, int format, int *error) {
    static Stream streams[PLAYER_COUNT];
    Stream *s = &streams[p - players];
    if (!reader_open(&s->source, path)) return 0;
#if USE_MOVIE
    s->movie = 0;
    if (format == STREAM_MOVIE) {
        for (int idx = 0; idx < MOVIE_COUNT; idx++) {
            if (!movies[idx].active) {
                s->movie = &movies[idx];
                s->movie->active = 1;
                break;
            }
        }
        if (!s->movie) {
            reader_close(&s->source);
            *error = NO_SPACE;
            return 0;
        }
    }
#endif
    // A player can only have one active source. Reuse its decoder
    // storage on a track switch, just as the firmware reuses its pool.
#if USE_AAC || USE_MP3 || USE_VORBIS || USE_AVI
    static union {
#if USE_AAC
        AacStream aac;
#endif
#if USE_MP3
        struct Mp3Stream mp3;
#endif
#if USE_VORBIS
        VorbisStream vorbis;
#endif
#if USE_AVI
        struct AviStream avi;
#endif
    } decoders[PLAYER_COUNT];
    int i = (int)(p - players);
#if USE_AAC
    s->aac = stream_uses_aac(format) ? &decoders[i].aac : 0;
#endif
#if USE_MP3
    s->mp3 = format == STREAM_MP3 ? &decoders[i].mp3 : 0;
#endif
#if USE_VORBIS
    s->vorbis = format == STREAM_VORBIS ? &decoders[i].vorbis : 0;
    if (s->vorbis) s->vorbis->input = s->source.handle;
#endif
#if USE_AVI
    s->avi = format == STREAM_AVI ? &decoders[i].avi : 0;
#endif
#endif
    return s;
}
static void file_close(Stream *s) {
#if USE_MOVIE
    if (s->movie) s->movie->active = 0;
#endif
    reader_close(&s->source);
}
#endif
static void scan_volumes(void) {
    static int boot, extra;
    sys.volume_count = 0;
    volume_add(&boot, L"VUEFI", 1, 1, 16, 8);
    volume_add(&extra, L"EXTRAS", 0, 1, 64, 42);
}
static void read_dir(void) {
    sys.status = L"Preview volume";
    sys.more_files = 0;
    if (sys.volume == 1) {
        sys.file_count = 2;
        copy(sys.files[0].name, L"NOTES.TXT", TEXT_CAP);
        sys.files[0].size = 120;
        sys.files[0].directory = 0;
        copy(sys.files[1].name, L"BACKUP.EFI", TEXT_CAP);
        sys.files[1].size = 32768;
        sys.files[1].directory = 0;
        return;
    }
    sys.file_count = 2;
    if (!sys.path[1]) {
        copy(sys.files[0].name, L"EFI", TEXT_CAP);
        sys.files[0].directory = 1;
        sys.files[0].size = 0;
        sys.files[1].directory = 0;
        copy(sys.files[1].name, L"README.TXT", TEXT_CAP);
        sys.files[1].size = 745;
    } else {
        sys.file_count = 1;
        copy(sys.files[0].name, L"DEMO.EFI", TEXT_CAP);
        sys.files[0].directory = 0;
        sys.files[0].size = 98304;
#if USE_PACKAGED
        for (const Packaged *f = packaged; f->path && sys.file_count < FILE_CAP; f++) {
            FileEntry *e = sys.files + sys.file_count++;
            copy(e->name, f->path + 5, TEXT_CAP);
            e->size = f->size;
            e->directory = 0;
        }
#endif
    }
}
static void open_entry(int i) {
    if (fault) return;
    if (i < 0 || i >= sys.file_count) {
        sys.status = L"Entry not found";
        return;
    }
    if (!sys.volume && i == 0 && !sys.path[1]) {
        copy(sys.path, L"\\EFI", COUNT(sys.path));
        read_dir();
    } else
        sys.status = L"Select a directory";
}
static void parent_dir(void) {
    sys.path[1] = 0;
    read_dir();
}
static void launch(Text path) {
    (void)path;
    sys.status = L"Test image launch in QEMU";
}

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
#if PICTURE_COUNT
    picture_begin();
    picture_end();
#endif
#if USE_STREAM
    stream_close_all();
#endif
}
#if USE_MEDIA || USE_ANIMATION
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
