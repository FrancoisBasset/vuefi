#pragma once
// Only the volume that supplied the running image is accessed. All opens are read-only.
static void read_dir(void) {
    sys.file_count = 0;
    sys.status = L"Cannot open the application volume";
    Volume *volume = device ? protocol(device, &volume_id) : 0;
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
        if (sys.file_count == FILE_CAP) {
            sys.status = L"Showing first 128 entries";
            break;
        }
        if (length(info.name) >= TEXT_CAP) {
            sys.status = L"Long name skipped";
            continue;
        }
        FileEntry *entry = &sys.files[sys.file_count++];
        copy(entry->name, info.name, TEXT_CAP);
        entry->directory = !!(info.attributes & 16);
        entry->size = info.size > 2147483647 ? -1 : (int)info.size;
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
    read_dir();
}
static void parent_dir(void) {
    int i = length(sys.path) - 1;
    while (i > 0 && sys.path[i] != '\\')
        --i;
    sys.path[max_i(1, i)] = 0;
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
    dac_close();
#endif
    status = bs->start(child, 0, 0);
#if USE_AUDIO
    open_audio();
#endif
#if USE_MEDIA
    clock_begin();
#endif
    sys.status = status ? L"Application returned an error" : L"Application finished";
    if (mode != display->mode->index && display->set(display, mode)) sys.exit_requested = 1;
    if (st->output) st->output->show(st->output, 0);
    pointers();
}

#if USE_STREAM
// Firmware file positions are absolute. Seek to the end once to measure
// the actual file, then reject all partial reads, including device removal.
static Stream *file_open(Player *p, Text path, int *error) {
    Volume *volume = device ? protocol(device, &volume_id) : 0;
    File *root = 0, *f = 0;
    if (!volume || volume->root(volume, &root)) return 0;
    Status result = root->open(root, &f, path, 1, 0);
    root->close(root);
    if (result) return 0;
    u64 size = 0;
    if (!f->seek || !f->position || f->seek(f, ~0ULL) || f->position(f, &size) || size > 0xffffffffu) {
        f->close(f);
        *error = BAD_MEDIA;
        return 0;
    }
    void *buffer = 0;
    if (bs->alloc(2, sizeof(Stream), &buffer)) {
        f->close(f);
        *error = NO_SPACE;
        return 0;
    }
    Stream *s = buffer;
    s->handle = f;
    s->size = (u32)size;
    s->pcm_bytes = s->pcm_offset = 0;
    return s;
}
static int file_read(Stream *s, u32 offset, u32 bytes, void *out) {
    File *f = s->handle;
    u64 got = bytes;
    return offset <= s->size && bytes <= s->size - offset && !f->seek(f, offset) && !f->read(f, &got, out) &&
           got == bytes;
}
static void file_close(Stream *s) {
    File *f = s->handle;
    f->close(f);
    bs->free(s);
}
#endif
