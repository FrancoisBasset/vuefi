#pragma once
// A GIF's next frame can overwrite only a small rectangle and leave the
// rest untouched. The reader keeps the displayed RGBA pixels and, only
// for disposal 3, a snapshot of the rectangle about to be overwritten.
typedef struct Gif {
    Reader reader;
    wuffs_gif__decoder decoder;
    wuffs_base__pixel_buffer output;
    wuffs_base__io_buffer input;
    wuffs_base__frame_config shown, next;
    u8 window[65536];
    u8 *data, *save;
    u32 capacity, width, height, passes;
    int id, animated, paused, ended, wait, last;
} Gif;
static Gif *gif_alloc(int id);
static const u16 bad_gif[] = L"Invalid or unsupported GIF";
static void gif_close(Gif *g) {
    if (g->reader.handle) reader_close(&g->reader);
    if (g->save) bitmap_free(g->save);
    g->save = 0;
    g->capacity = 0;
}
static void gif_destroy(Gif *g) {
    if (!g) return;
    gif_close(g);
    bitmap_free((const u8 *)g);
}
static Text gif_prepare(Gif *g) {
    g->next = wuffs_base__null_frame_config();
    for (;;) {
        wuffs_base__status s = wuffs_gif__decoder__decode_frame_config(&g->decoder, &g->next, &g->input);
        if (s.repr == wuffs_base__note__end_of_data) {
            g->last = 1;
            return 0;
        }
        if (!s.repr) break;
        if (s.repr != wuffs_base__suspension__short_read || !photo_more(&g->reader, &g->input))
            return bad_gif;
    }
    wuffs_base__rect_ie_u32 r = wuffs_base__frame_config__bounds(&g->next);
    if (r.max_excl_x > g->width || r.max_excl_y > g->height || r.min_incl_x >= r.max_excl_x ||
        r.min_incl_y >= r.max_excl_y)
        return bad_gif;
    g->last = 0;
    return 0;
}
static Text gif_rect(Gif *g, int id, const wuffs_base__frame_config *frame, int save) {
    int disposal = wuffs_base__frame_config__disposal(frame);
    int previous = disposal == WUFFS_BASE__ANIMATION_DISPOSAL__RESTORE_PREVIOUS;
    if (!previous && (save || disposal != WUFFS_BASE__ANIMATION_DISPOSAL__RESTORE_BACKGROUND)) return 0;
    wuffs_base__rect_ie_u32 r = wuffs_base__frame_config__bounds(frame);
    u32 stride = 4 * (r.max_excl_x - r.min_incl_x), bytes = stride * (r.max_excl_y - r.min_incl_y);
    if (previous && bytes > g->capacity) {
        if (!save) return bad_gif;
        if (g->save) bitmap_free(g->save);
        g->save = bitmap_alloc(BITMAP_COUNT + id, bytes);
        g->capacity = g->save ? bytes : 0;
        if (!g->save) return L"GIF restore buffer unavailable";
    }
    for (u32 y = r.min_incl_y; y < r.max_excl_y; y++) {
        u8 *line = g->data + 4 * (y * g->width + r.min_incl_x);
        u32 offset = (y - r.min_incl_y) * stride;
        if (save)
            memcpy(g->save + offset, line, stride);
        else if (previous)
            memcpy(line, g->save + offset, stride);
        else
            memset(line, 0, stride);
    }
    return 0;
}
static Text gif_frame(Gif *g, int id) {
    Text error = gif_rect(g, id, &g->next, 1);
    if (error) return error;
    for (;;) {
        wuffs_base__status s = wuffs_gif__decoder__decode_frame(&g->decoder, &g->output, &g->input,
                                                                WUFFS_BASE__PIXEL_BLEND__SRC_OVER,
                                                                wuffs_base__empty_slice_u8(), 0);
        if (!s.repr) break;
        if (s.repr != wuffs_base__suspension__short_read || !photo_more(&g->reader, &g->input))
            return bad_gif;
    }
    g->shown = g->next;
    int ms = (int)(wuffs_base__frame_config__duration(&g->shown) / WUFFS_BASE__FLICKS_PER_MILLISECOND);
    g->wait += ms < 20 ? 100 : ms;
    return gif_prepare(g);
}
static Text gif_first(Gif *g, int id, Text path) {
    if (!g->reader.handle && !reader_open(&g->reader, path)) return L"Image file missing";
    if (g->reader.size > 16u * 1024 * 1024) return L"Image exceeds 16 MiB";
    wuffs_base__status status =
        wuffs_gif__decoder__initialize(&g->decoder, sizeof(g->decoder), WUFFS_VERSION, 0);
    if (status.repr) return bad_gif;
    g->input = wuffs_base__ptr_u8__writer(g->window, sizeof(g->window));
    wuffs_base__image_config config = wuffs_base__null_image_config();
    if (!photo_more(&g->reader, &g->input)) return bad_gif;
    for (;;) {
        status = wuffs_gif__decoder__decode_image_config(&g->decoder, &config, &g->input);
        if (!status.repr) break;
        if (status.repr != wuffs_base__suspension__short_read || !photo_more(&g->reader, &g->input))
            return bad_gif;
    }
    u32 w = wuffs_base__pixel_config__width(&config.pixcfg),
        h = wuffs_base__pixel_config__height(&config.pixcfg);
    if (!w || !h || w > 4096 || h > 4096 || w * h > BITMAP_PIXELS) return L"Image dimensions too large";
    if (g->data && (w != g->width || h != g->height)) return L"GIF dimensions changed";
    if (!g->data) g->data = bitmap_alloc(id, 4 * w * h);
    if (!g->data) return L"Image buffer unavailable";
    g->width = w;
    g->height = h;
    memset(g->data, 0, 4 * w * h);
    wuffs_base__pixel_config dest = wuffs_base__null_pixel_config();
    wuffs_base__pixel_config__set(&dest, WUFFS_BASE__PIXEL_FORMAT__RGBA_NONPREMUL,
                                  WUFFS_BASE__PIXEL_SUBSAMPLING__NONE, w, h);
    g->output = wuffs_base__null_pixel_buffer();
    status = wuffs_base__pixel_buffer__set_interleaved(
        &g->output, &dest, wuffs_base__make_table_u8(g->data, 4 * w, h, 4 * w), wuffs_base__empty_slice_u8());
    if (status.repr) return bad_gif;
    Text error = gif_prepare(g);
    if (error || g->last) return bad_gif;
    error = gif_frame(g, id);
    if (error) return error;
    g->animated = !g->last;
    if (!g->animated) gif_close(g);
    return 0;
}
static Text gif_next(Gif *g, int id, Text path) {
    if (g->last) {
        u32 plays = wuffs_gif__decoder__num_animation_loops(&g->decoder);
        if (plays && ++g->passes >= plays) {
            g->ended = 1;
            gif_close(g);
            return 0;
        }
        return gif_first(g, id, path);
    }
    Text error = gif_rect(g, id, &g->shown, 0);
    return error ? error : gif_frame(g, id);
}
