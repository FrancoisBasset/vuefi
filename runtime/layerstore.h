#pragma once
#include "buffers.h"
// Retain the largest surface needed so far, and keep the backdrop of
// each parent intact if a nested group grows the working buffer.
static void release_layers(void) {
    if (layer_data) buffer_free(layer_data);
    layer_data = 0;
    layer_space = 0;
}
static int grow_layers(int need) {
    const int limit = min_i(2 * sys.width * sys.height, 8388608);
    if (need > limit) return 0;
    // Round up to 64 KiB, with spare capacity for animated size changes.
    int space = min_i(limit, (max_i(need, layer_space + layer_space / 2) + 16383) & ~16383);
    if (!layer_used) release_layers();
    void *room = 0;
    if (buffer_alloc((u64)space * 4, &room)) {
        // The extra scanout frame is optional. Prefer correct rendering.
        release_back_buffer();
        if (buffer_alloc((u64)need * 4, &room)) return 0;
        space = need;
    }
    if (layer_used) copy_pixels(room, layer_data, layer_used);
    release_layers();
    layer_data = room;
    layer_space = space;
    return 1;
}
