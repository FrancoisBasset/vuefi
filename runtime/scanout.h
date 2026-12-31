#pragma once
#include "damage.h"
#if NET_ACER_APP
static Status blit_session(Region r) {
    for (int y = r.y; y < r.y + r.h; ++y) {
        const u32 *src = pixels + y * sys.width + r.x;
        volatile u32 *dst = session->base + y * session->stride + r.x;
        for (int x = 0; x < r.w; ++x) {
            u32 rgb = src[x];
            dst[x] =
                session->swap ? (rgb & 255) << 16 | (rgb & 0xff00) | ((rgb >> 16) & 255) : rgb & 0xffffff;
        }
    }
    return 0;
}
#endif
static Status blit_region(Region r) {
#if NET_ACER_APP
    // The production fallback still owns boot services and uses GOP.
    if (session) return blit_session(r);
#endif
    return display->blit(display, pixels + r.y * sys.width + r.x, 2, 0, 0, r.x, r.y, r.w, r.h, sys.width * 4);
}
static Status present_frame(Region old_cursor) {
    Region screen = {0, 0, sys.width, sys.height};
    if (!retained || !spare || retained == pixels) {
        retained = pixels;
        return blit_region(screen);
    }
    Region acc = {0};
    for (int y = 0; y < sys.height; y += BAND_HEIGHT) {
        Region dirty = dirty_band(y, old_cursor);
        if (!dirty.w) continue;
        if (acc.w) {
            if (join_bands(&acc, dirty)) continue;
            Status status = blit_region(acc);
            if (status) return status;
        }
        acc = dirty;
    }
    retained = pixels;
    return acc.w ? blit_region(acc) : 0;
}
