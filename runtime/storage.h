#pragma once
// Use only filesystems already exposed by firmware. No disk driver binding,
// partition parsing or writes. The loaded image retains its own boot device.
static int volume_mib(u64 bytes) {
    u64 amount = bytes >> 20;
    return amount > 2147483647 ? -1 : (int)amount;
}
static void add_handle(Handle handle) {
    if (!handle || sys.volume_count == VOLUME_CAP) return;
    for (int i = 0; i < sys.volume_count; i++)
        if (sys.volumes[i].handle == handle) return;
    Volume *v = protocol(handle, &volume_id);
    File *root = 0;
    if (!v || v->root(v, &root)) return;
    VolumeInfo info = {0};
    u64 size = sizeof(info);
    if (root->info && !root->info(root, &volume_info_id, &size, &info) && size >= 38 &&
        size <= sizeof(info)) {
        info.label[min_i(COUNT(info.label) - 1, (size - 38) / 2)] = 0;
        volume_add(handle, info.label, handle == device, !!info.readonly, volume_mib(info.capacity),
                   volume_mib(info.available));
    } else
        volume_add(handle, L"", handle == device, 1, -1, -1);
    root->close(root);
}
static void scan_volumes(void) {
    sys.volume_count = 0;
    add_handle(device);
    Handle *list = 0;
    u64 count = 0;
    if (bs->handles && !bs->handles(2, &volume_id, 0, &count, &list)) {
        for (u64 i = 0; i < count && sys.volume_count < VOLUME_CAP; i++)
            add_handle(list[i]);
        if (list) bs->free(list);
    }
}
static Handle path_handle(Text *path) {
    if (*path && **path == '\\') return device;
    int index = path_volume(path);
    return index < 0 ? 0 : sys.volumes[index].handle;
}
static void read_dir(void) {
    sys.file_count = sys.more_files = 0;
    sys.status = L"Cannot open the volume";
    Handle current = device;
#if USE_VOLUMES
    if (sys.volume_count) current = sys.volumes[sys.volume].handle;
#endif
    Volume *volume = current ? protocol(current, &volume_id) : 0;
    int skip = sys.file_page * FILE_CAP;
    File *root, *dir;
    if (!volume || volume->root(volume, &root)) return;
    if (sys.path[1]) {
        Status status = root->open(root, &dir, sys.path, 1, 0);
        root->close(root);
        if (status) {
            sys.status = L"Cannot open directory";
            return;
        }
    } else
        dir = root;
    sys.status = L"Read only";
    for (;;) {
        FileInfo info;
        u64 size = sizeof(info);
        if (dir->read(dir, &size, &info)) {
            sys.status = L"Directory read failed";
            break;
        }
        if (!size) break;
        if (size < 82 || size > sizeof(info)) {
            sys.status = L"Invalid directory record";
            break;
        }
        info.name[(size - 82) / 2] = 0;
        if (equal(info.name, L".") || equal(info.name, L"..")) continue;

        if (length(info.name) >= TEXT_CAP) {
            sys.status = L"Long name skipped";
            continue;
        }
        if (skip > 0) {
            --skip;
            continue;
        }
        if (sys.file_count == FILE_CAP) {
            sys.status = L"More entries on the next page";
            sys.more_files = 1;
            break;
        }
        FileEntry *entry = &sys.files[sys.file_count++];
        copy(entry->name, info.name, TEXT_CAP);
        entry->directory = !!(info.attributes & 16);
        entry->size = info.size > 2147483647 ? -1 : (int)info.size;
        entry->size_mib = (info.size >> 20) > 2147483647 ? -1 : (int)(info.size >> 20);
    }
    dir->close(dir);
}
static void open_entry(int index) {
    if (fault) return;
    if (index < 0 || index >= sys.file_count) {
        sys.status = L"Entry not found";
        return;
    }
    FileEntry *entry = &sys.files[index];
    if (!entry->directory) {
        sys.status = L"Select a directory";
        return;
    }
    int n = length(sys.path);
    if (n + 1 + length(entry->name) >= COUNT(sys.path)) {
        sys.status = L"Path too long";
        return;
    }
    if (n > 1) sys.path[n++] = '\\';
    copy(sys.path + n, entry->name, COUNT(sys.path) - n);
    sys.file_page = 0;
    read_dir();
}
static void parent_dir(void) {
    int i = length(sys.path) - 1;
    while (i > 0 && sys.path[i] != '\\')
        --i;
    sys.path[max_i(1, i)] = 0;
    sys.file_page = 0;
    read_dir();
}

// Append one MEDIA_FILEPATH_DEVICE_PATH node. Firmware performs path resolution,
// image verification and loading. Never read or map executable bytes ourselves.
static void launch(Text path) {
    u8 *base = device ? protocol(device, &path_id) : 0;
    sys.status = L"No device path";
    if (!base) return;
    static u8 full[4096];
    int n = 0;
    while (base[n] != 0x7f) {
        int step = base[n + 2] | (base[n + 3] << 8);
        if (step < 4 || n + step > (int)sizeof(full) - 8) return;
        n += step;
    }
    int len = 4 + 2 * (length(path) + 1);
    if (n + len + 4 > (int)sizeof(full)) {
        sys.status = L"Path too long";
        return;
    }
    memcpy(full, base, n);
    full[n] = 4;
    full[n + 1] = 4;
    full[n + 2] = (u8)len;
    full[n + 3] = (u8)(len >> 8);
    memcpy(full + n + 4, path, len - 4);
    n += len;
    full[n] = 0x7f;
    full[n + 1] = 0xff;
    full[n + 2] = 4;
    full[n + 3] = 0;
    Handle child = 0;
    Status status = bs->load(0, image_handle, full, 0, 0, &child);
    if (status) {
        if (child) bs->unload(child);
        sys.status = L"Image missing or refused by firmware";
        return;
    }
    u32 mode = display->mode->index;
#if USE_AUDIO
    close_audio();
#endif
    // A child owns the screen until it returns. Drop the retained frame
    // and force a full presentation even if the child used the same mode.
    release_back_buffer();
#if USE_COMPOSITE
    release_layers();
#endif
    status = bs->start(child, 0, 0);
    reserve_back_buffer();
#if USE_AUDIO
    open_audio();
#endif
#if USE_MEDIA || USE_ANIMATION
    clock_begin();
#endif
    sys.status = status ? L"Application returned an error" : L"Application finished";
    if (mode != display->mode->index && display->set(display, mode)) sys.exit_requested = 1;
    if (st->output) st->output->show(st->output, 0);
    pointers();
}

// Firmware file positions are absolute. Seek to the end once to measure
// the actual file, then reject all partial reads, including device removal.
static int disk_open(Reader *r, Text path) {
    Handle target = path_handle(&path);
    Volume *volume = target ? protocol(target, &volume_id) : 0;
    File *root = 0, *f = 0;
    if (!volume || volume->root(volume, &root)) return 0;
    Status result = root->open(root, &f, path, 1, 0);
    root->close(root);
    if (result) return 0;
    u64 size = 0;
    if (!f->seek || !f->position || f->seek(f, ~0ULL) || f->position(f, &size) || size > (128ULL << 30)) {
        f->close(f);
        return 0;
    }
    r->handle = f;
    r->size = size;
    return 1;
}
static int disk_read(Reader *r, u64 offset, u32 bytes, void *out) {
    File *f = r->handle;
    u64 got = bytes;
    return offset <= r->size && bytes <= r->size - offset && !f->seek(f, offset) && !f->read(f, &got, out) &&
           got == bytes;
}
static void reader_close(Reader *r) {
#if USE_REMOTE
    if (r->remote) return;
#endif
    File *f = r->handle;
    if (f) f->close(f);
    r->handle = 0;
}
static int reader_open(Reader *r, Text path) {
#if USE_REMOTE
    r->remote = 0;
#endif
    if (!disk_open(r, path)) return 0;
#if USE_MOVIE || USE_M4A
    r->part_bytes = 0;
    if (valid_file(path, L"vfs")) {
        // The manifest carries dimensions only. Every part is a sibling
        // sharing the stem, so it cannot redirect reads to another path.
        struct {
            u8 magic[8];
            u64 total;
            u32 bytes, count;
        } manifest;
        int valid = r->size == sizeof(manifest) && disk_read(r, 0, sizeof(manifest), &manifest);
        reader_close(r);
        if (!valid || memcmp(manifest.magic, "VUEFIFS1", 8) || !manifest.total ||
            manifest.bytes != (1u << 30) || !manifest.count || manifest.count > 128 ||
            (manifest.total - 1) / manifest.bytes + 1 != manifest.count)
            return 0;
        r->size = manifest.total;
        r->current_part = ~0u;
        r->part_bytes = manifest.bytes;
        copy(r->part_name, path, TEXT_CAP);
    }
#endif
    return 1;
}
static int reader_read(Reader *r, u64 offset, u32 bytes, void *out) {
#if USE_REMOTE
    if (r->remote) return remote_read(r->remote, offset, bytes, out);
#endif
#if USE_MOVIE || USE_M4A
    if (r->part_bytes) {
        if (offset > r->size || bytes > r->size - offset) return 0;
        while (bytes) {
            u32 part = offset / r->part_bytes, at = offset % r->part_bytes;
            u32 take = min_i(bytes, r->part_bytes - at);
            if (!r->handle || part != r->current_part) {
                reader_close(r);
                int n = length(r->part_name);
                r->part_name[n - 3] = 'V';
                r->part_name[n - 2] = L"0123456789ABCDEF"[part >> 4];
                r->part_name[n - 1] = L"0123456789ABCDEF"[part & 15];
                Reader file = {0};
                if (!disk_open(&file, r->part_name)) return 0;
                u64 remaining = r->size - (u64)part * r->part_bytes;
                if (file.size != (remaining < r->part_bytes ? remaining : r->part_bytes)) {
                    reader_close(&file);
                    return 0;
                }
                r->handle = file.handle;
                r->current_part = part;
            }
            if (!disk_read(r, at, take, out)) return 0;
            offset += take;
            bytes -= take;
            out = (u8 *)out + take;
        }
        return 1;
    }
#endif
    return disk_read(r, offset, bytes, out);
}
#if USE_AAC
static void *track_index(Stream *s, int slot, u32 bytes) {
    void *array = 0;
    if (!bytes || s->index[slot] || bs->alloc(2, bytes, &array)) return 0;
    s->index_bytes[slot] = bytes;
    s->index[slot] = array;
    return array;
}
#endif
#if USE_STREAM
#if USE_MOVIE
static int movie_reserve(MovieStream *m, u32 bytes) {
    void *state = 0;
    if (bs->alloc(2, bytes, &state)) return 0;
    m->state = state;
    return 1;
}
#endif
#if USE_VORBIS
static int vorbis_read(Stream *s) {
    void *input = 0;
    if (s->source.size > OGG_MAX_BYTES || s->source.size < 58) return BAD_OGG;
#if USE_DIRECT
    if (s->memory) {
        s->vorbis->input = s->memory;
        return 0;
    }
#endif
    if (bs->alloc(2, s->source.size, &input)) return NO_SPACE;
    if (!reader_read(&s->source, 0, s->source.size, input)) {
        bs->free(input);
        return READ_FAILED;
    }
    s->vorbis->input = input;
    return 0;
}
#endif
static Stream *file_open(Player *p, Text path, int format, int *error) {
    void *buffer = 0;
    usize bytes = sizeof(Stream);
#if USE_MOVIE
    if (format == STREAM_MOVIE) bytes += sizeof(MovieStream);
#endif
#if USE_AAC
    if (stream_uses_aac(format)) bytes += sizeof(AacStream);
#endif
#if USE_MP3
    if (format == STREAM_MP3) bytes += sizeof(struct Mp3Stream);
#endif
#if USE_VORBIS
    if (format == STREAM_VORBIS) bytes += sizeof(VorbisStream);
#endif
#if USE_AVI
    if (format == STREAM_AVI) bytes += sizeof(struct AviStream);
#endif
    if (bs->alloc(2, bytes, &buffer)) {
        *error = NO_SPACE;
        return 0;
    }
    Stream *s = buffer;
#if USE_AAC
    s->index[0] = s->index[1] = 0;
#endif
    if (!stream_reader(s, p, path)) {
        bs->free(buffer);
        return 0;
    }
#if USE_MP3
    s->mp3 = format == STREAM_MP3 ? (struct Mp3Stream *)(s + 1) : 0;
#endif
#if USE_AAC
    s->aac = stream_uses_aac(format) ? (AacStream *)(s + 1) : 0;
#endif
#if USE_VORBIS
    s->vorbis = format == STREAM_VORBIS ? (VorbisStream *)(s + 1) : 0;
    if (s->vorbis) {
        int failure = vorbis_read(s);
        if (failure) {
            *error = failure;
            close_reader(s);
            bs->free(s);
            return 0;
        }
    }
#endif
#if USE_MOVIE
    s->movie = format == STREAM_MOVIE ? (MovieStream *)(s + 1) : 0;
    if (s->movie) {
        s->movie->state = 0;
        s->aac = (AacStream *)(s->movie + 1);
    }
#endif
#if USE_AVI
    s->avi = format == STREAM_AVI ? (struct AviStream *)(s + 1) : 0;
#endif
    return s;
}
static void file_close(Stream *s) {
#if USE_AAC
    for (int i = 0; i < 2; ++i)
        if (s->index[i]) bs->free(s->index[i]);
#endif
#if USE_MOVIE
    if (s->movie && s->movie->state) bs->free(s->movie->state);
#endif
#if USE_VORBIS
    if (s->vorbis && s->vorbis->input != s->source.handle) bs->free((void *)s->vorbis->input);
#endif
    close_reader(s);
    bs->free(s);
}
#endif
