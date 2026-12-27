#pragma once
#include "uefi/services.h"

static Boot *bs;
static System *st;
static Graphics *display;
static Handle image_handle, device;
static void *protocol(Handle handle, const Guid *id) {
    void *p = 0;
    if (handle) {
        if (bs->protocol(handle, id, &p)) return 0;
    } else if (bs->locate(id, 0, &p))
        return 0;
    return p;
}
