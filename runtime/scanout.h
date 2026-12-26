#pragma once
#include "damage.h"
static Status blit_region(Region r) {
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
