#pragma once
// Development-only file access and fixed storage for the native readers.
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
    if (!stream_reader(s, p, path)) return 0;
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
            close_reader(s);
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
    close_reader(s);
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
