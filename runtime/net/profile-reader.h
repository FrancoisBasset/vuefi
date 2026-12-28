// SPDX-License-Identifier: MIT
#pragma once
#include "profile.h"
static int wifi_read(WirelessProfile *profile) {
    net_clear(profile, sizeof(*profile));
    Loaded *app = protocol(image_handle, &loaded_id);
    Volume *v = app && app->device ? protocol(app->device, &volume_id) : 0;
    File *root = 0, *f = 0;
    if (!v || v->root(v, &root)) return 0;
    Status status = root->open(root, &f, L"\\EFI\\WIFI.CFG", 1, 0);
    root->close(root);
    if (status) return 0;
    u8 data[257] = {0};
    // A firmware file read may be short. Do not accept a valid-looking
    // prefix of a longer profile or a password truncated by an I/O error.
    u64 length = 0;
    while (length < sizeof data) {
        u64 n = sizeof data - length;
        status = f->read(f, &n, data + length);
        if (status || !n) break;
        if (n > sizeof data - length) {
            length = sizeof data;
            break;
        }
        length += n;
    }
    int ok = !status && length < sizeof data && wifi_parse(profile, data, (int)length);
    f->close(f);
    net_clear(data, sizeof data);
    if (!ok) net_clear(profile, sizeof(*profile));
    return ok;
}
