#pragma once
// Paths without a volume prefix always resolve against the boot device.
// The FS numbers belong to this session. They need not match a shell's map.
static void volume_add(void *handle, Text label, int boot, int readonly, int capacity, int available) {
    if (sys.volume_count >= VOLUME_CAP) return;
    int index = sys.volume_count++;
    VolumeEntry *entry = sys.volumes + index;
    entry->handle = handle;
    entry->boot = boot;
    entry->read_only = readonly;
    entry->capacity = capacity;
    entry->available = available;
    u16 *p = entry->prefix;
    *p++ = 'F';
    *p++ = 'S';
    if (index >= 10) *p++ = '0' + index / 10;
    *p++ = '0' + index % 10;
    *p++ = ':';
    *p = 0;
    int n = 0;
    while (label[n] && n + 1 < COUNT(entry->label)) {
        u16 c = label[n];
        entry->label[n++] = c < 32 ? ' ' : c;
    }
    while (n && entry->label[n - 1] == ' ')
        --n;
    entry->label[n] = 0;
    int start = length(entry->prefix);
    copy(entry->name, entry->prefix, COUNT(entry->name));
    entry->name[start++] = ' ';
    copy(entry->name + start, n ? entry->label : boot ? L"Boot" : L"Volume", COUNT(entry->name) - start);
}
static int path_volume(Text *path) {
    Text s = *path;
    if (!s || s[0] != 'F' || s[1] != 'S' || s[2] < '0' || s[2] > '9') return -1;
    int i = 3, id = s[2] - '0';
    if (s[i] >= '0' && s[i] <= '9') id = id * 10 + s[i++] - '0';
    if (s[i] != ':' || s[i + 1] != '\\' || id >= sys.volume_count) return -1;
    *path = s + i + 1;
    return id;
}
static Text directory_path(void) {
#if USE_VOLUMES
    if (sys.volume_count && !sys.volumes[sys.volume].boot)
        return concat(sys.volumes[sys.volume].prefix, sys.path);
#endif
    return sys.path;
}
static Text entry_path(Text name) {
    Text base = directory_path();
    if (sys.path[1]) base = concat(base, L"\\");
    return concat(base, name);
}
static void choose_volume(int id) {
    if (fault) return;
    if (id < 0 || id >= sys.volume_count) {
        sys.status = L"Volume not available";
        return;
    }
    sys.volume = id;
    sys.file_page = 0;
    sys.path[1] = 0;
    read_dir();
}
static void refresh_files(void) {
#if USE_VOLUMES
    void *current = sys.volume_count ? sys.volumes[sys.volume].handle : 0;
    scan_volumes();
    int next = -1;
    for (int i = 0; i < sys.volume_count; i++)
        if (sys.volumes[i].handle == current) next = i;
    if (next < 0) {
        sys.path[1] = 0;
        sys.file_page = 0;
        next = 0;
    }
    sys.volume = next;
#endif
    read_dir();
}
static void page_files(int step) {
    if (fault || (step > 0 && !sys.more_files) || (step < 0 && !sys.file_page)) return;
    sys.file_page += step;
    read_dir();
}

static int valid_file(Text path, Text extension) {
    if (!path || length(path) >= TEXT_CAP || (path[0] != '\\' && path_volume(&path) < 0)) return 0;
    int n = length(path), suffix = length(extension), dot = n - suffix - 1;
    if (dot < 2 || path[dot] != '.' || path[dot - 1] == '\\') return 0;
    for (int i = 0; i < suffix; i++)
        if ((path[dot + 1 + i] | 32) != extension[i]) return 0;
    for (int i = 1; i < n; i++)
        if (path[i] == '/' || path[i] == ':' || path[i] < 32 ||
            (path[i - 1] == '\\' &&
             (path[i] == '\\' || (path[i] == '.' && (path[i + 1] == '\\' || path[i + 1] == '.')))))
            return 0;
    return 1;
}
