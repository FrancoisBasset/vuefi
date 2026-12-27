#pragma once
// Append one MEDIA_FILEPATH_DEVICE_PATH node. Firmware performs path resolution,
// image verification and loading. Never read or map executable bytes ourselves.
static Status load_local_image(Handle source, Text path, Handle *child) {
    u8 *base = source ? protocol(source, &path_id) : 0;
    *child = 0;
    if (!base) return 0x800000000000000eULL;
    static u8 full[4096];
    int n = 0;
    while (base[n] != 0x7f) {
        int step = base[n + 2] | (base[n + 3] << 8);
        if (step < 4 || n + step > (int)sizeof(full) - 8) return 0x8000000000000002ULL;
        n += step;
    }
    int len = 4 + 2 * (length(path) + 1);
    if (n + len + 4 > (int)sizeof(full)) return 0x8000000000000004ULL;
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
    Status status = bs->load(0, image_handle, full, 0, 0, child);
    if (status && *child) {
        bs->unload(*child);
        *child = 0;
    }
    return status;
}
