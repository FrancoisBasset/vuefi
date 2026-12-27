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
#if USE_HOST_FILES
__attribute__((import_module("vuefi"), import_name("read"))) int host_file_read(int id, u64 offset, u32 bytes,
                                                                                void *target);
#if HOST_PROBE
static int probe_id;
static u64 probe_size;
#endif
#endif
static int reader_open(Reader *r, Text path) {
#if USE_REMOTE
    r->remote = 0;
#endif
#if USE_HOST_FILES && HOST_PROBE
    if (probe_id) {
        r->handle = 0;
        r->size = probe_size;
        r->range_id = probe_id;
        return 1;
    }
#endif
#if USE_PACKAGED
    if (path[0] != '\\' && path_volume(&path) != 0) return 0;
    for (const Packaged *f = packaged; f->path; f++)
        if (same_name(f->path, path)) {
            r->handle = (void *)f->data;
            r->size = f->size;
#if USE_HOST_FILES
            r->range_id = f->range_id;
#endif
            return 1;
        }
#endif
    return 0;
}
static int reader_read(Reader *r, u64 offset, u32 bytes, void *out) {
#if USE_REMOTE
    if (r->remote) return remote_read(r->remote, offset, bytes, out);
#endif
    if (offset > r->size || bytes > r->size - offset) return 0;
#if USE_HOST_FILES
    if (r->range_id) return host_file_read(r->range_id, offset, bytes, out);
#endif
    memcpy(out, (const u8 *)r->handle + offset, bytes);
    return 1;
}
static void reader_close(Reader *r) {
#if USE_REMOTE
    if (r->remote) return;
#endif
    r->handle = 0;
}
#if USE_STREAM
#if USE_AAC
// Avoid tying a fixed per-player reservation to the length of the
// longest possible movie. Pages are shared across the development VM.
#if USE_M4A
enum { INDEX_PAGE = 16384, INDEX_PAGES = 3072 };
#else
enum { INDEX_PAGE = 16384, INDEX_PAGES = PLAYER_COUNT * 16 };
#endif
static u64 table_pages[INDEX_PAGES][INDEX_PAGE / 8];
static u8 table_used[INDEX_PAGES];
static void *track_index(Stream *s, int slot, u32 bytes) {
    if (!bytes || s->index[slot]) return 0;
    int need = (bytes + INDEX_PAGE - 1) / INDEX_PAGE;
    for (int i = 0, free = 0; i < INDEX_PAGES; ++i) {
        free = table_used[i] ? 0 : free + 1;
        if (free < need) continue;
        int start = i + 1 - need;
        memset(table_used + start, 1, need);
        s->index_bytes[slot] = bytes;
        return s->index[slot] = table_pages[start];
    }
    return 0;
}
#endif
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
#if USE_VORBIS && USE_REMOTE_MEDIA
#define REMOTE_OGG_COUNT (PLAYER_COUNT > 2 ? 2 : PLAYER_COUNT)
static Stream *ogg_owner[REMOTE_OGG_COUNT];
static u8 ogg_data[REMOTE_OGG_COUNT][OGG_MAX_BYTES];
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
    if (s->vorbis) {
#if USE_REMOTE_MEDIA
        if (s->source.remote) {
            int slot = 0;
            while (slot < REMOTE_OGG_COUNT && ogg_owner[slot])
                slot++;
            if (slot == REMOTE_OGG_COUNT || s->source.size > OGG_MAX_BYTES ||
                !reader_read(&s->source, 0, (u32)s->source.size, ogg_data[slot])) {
                *error = NO_SPACE;
                close_reader(s);
                return 0;
            }
            s->vorbis->input = ogg_data[slot];
            ogg_owner[slot] = s;
        } else
#endif
            s->vorbis->input = s->source.handle;
    }
#endif
#if USE_AVI
    s->avi = format == STREAM_AVI ? &decoders[i].avi : 0;
#endif
#endif
    return s;
}
static void file_close(Stream *s) {
#if USE_VORBIS && USE_REMOTE_MEDIA
    for (int i = 0; i < REMOTE_OGG_COUNT; i++)
        if (ogg_owner[i] == s) ogg_owner[i] = 0;
#endif
#if USE_AAC
    for (int i = 0; i < 2; ++i)
        if (s->index[i]) {
            usize start = ((usize)s->index[i] - (usize)table_pages) / INDEX_PAGE;
            memset(table_used + start, 0, (s->index_bytes[i] + INDEX_PAGE - 1) / INDEX_PAGE);
            s->index[i] = 0;
        }
#endif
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
            e->size = f->size > 2147483647 ? -1 : (int)f->size;
            e->size_mib = (int)(f->size >> 20);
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
