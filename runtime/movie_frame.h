#pragma once
// The codec consumes each NAL in place. A backward seek refreshes the
// input window via movie_reset. Ahead of the cursor all bytes are intact.
static u8 *movie_data(Stream *s, u32 frame) {
    u64 start = s->movie->offsets[frame];
    u32 size = s->movie->sizes[frame];
    if (packed.owner != s || start < packed.offset || start + size > packed.offset + packed.bytes) {
        packed.owner = 0;
        packed.offset = start;
        packed.bytes = max_i(size, 256 * 1024);
#if USE_REMOTE_MEDIA
        if (s->source.remote) packed.bytes = size;
#endif
        if (packed.bytes > s->source.size - start) packed.bytes = s->source.size - start;
        if (packed.bytes > sizeof(packed.data) || !file_read(s, start, packed.bytes, packed.data)) return 0;
        packed.owner = s;
    }
    return packed.data + (start - packed.offset);
}
static int movie_decode(Stream *s, int frame) {
    MovieStream *m = s->movie;
    if (!m->config.start) {
        u8 *data = movie_data(s, frame);
        return data && jpeg_frame(video_frame, m->width, m->height, data, m->sizes[frame]);
    }
    if (m->decoded != frame) {
        int key = frame - m->back[frame];
        if (m->decoded > frame || m->decoded + 1 < key) {
            if (!movie_reset(s)) return 0;
            m->decoded = key - 1;
        }
        while (m->decoded < frame) {
            int id = m->decoded + 1;
            u8 *data = movie_data(s, id);
            if (!data || !avc_decode(m->state, data, m->sizes[id], id, !m->back[id], &m->surface)) return 0;
            m->decoded = id;
        }
    }
    return avc_rgb(&m->surface, video_frame, m->matrix, m->range);
}
