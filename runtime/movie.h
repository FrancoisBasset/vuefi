#pragma once
#include "avc.h"

// One track index per open movie. The audio and video use separate
// windows on the same file. Timestamps are converted once at open time.
#define MOVIE_FRAMES (VIDEO_MAX_FPS * MOVIE_SECONDS)
#define MOVIE_GROUP 250
typedef struct MovieStream {
    u64 *offsets, *start, period;
    u32 *sizes;
    u8 *back;
    u32 width, height, rate, scale, matrix, range;
    IsoBox config;
    void *state;
    u32 capacity;
    int decoded, active;
    AvcSurface surface;
} MovieStream;
_Static_assert(MOVIE_GROUP <= 256, "sync frame distance fits u8");
_Static_assert(_Alignof(Stream) >= _Alignof(MovieStream), "Movie storage follows Stream");
_Static_assert(_Alignof(MovieStream) >= _Alignof(AacStream), "AAC storage follows MovieStream");

static int movie_reserve(MovieStream *m, u32 bytes);

static int movie_packet(Stream *s, u32 id, u64 start, u32 size) {
    if (id >= MOVIE_FRAMES || size > MAX_FRAME_BYTES || size < 2) return 0;
    s->movie->offsets[id] = start;
    s->movie->sizes[id] = size;
    return 1;
}

// H.264 seeks start at the closest preceding IDR. Without stss every
// sample must be independently decodable. Never guess a sync position.
static int movie_keys(IsoMovie *iso, IsoTrack *t, MovieStream *m) {
    if (!m->config.start || !t->sync.start) {
        for (u32 j = 0; j < t->count; j++)
            m->back[j] = 0;
        return 1;
    }
    u32 count = iso_entries(iso, t->sync, 4), prev = 0;
    if (!count || count > t->count) return 0;
    for (u32 j = 0; j <= count; j++) {
        u32 next = t->count;
        if (j < count) {
            const u8 *p = iso_part(iso, t->sync, 8 + j * 4, 4);
            if (!p || !iso_u32(p) || iso_u32(p) > t->count) return 0;
            next = iso_u32(p) - 1;
        }
        if (!j) {
            if (next) return 0;
            continue;
        }
        if (next <= prev || next - prev > MOVIE_GROUP) return 0;
        for (u32 k = prev; k < next; k++)
            m->back[k] = (u8)(k - prev);
        prev = next;
    }
    return 1;
}

static u64 movie_gcd(u64 a, u64 b) {
    while (b) {
        u64 rem = a % b;
        a = b;
        b = rem;
    }
    return a;
}
static u64 movie_ticks(u64 time, u32 scale) {
    return time / scale * MEDIA_TICKS_SECOND + (time % scale * MEDIA_TICKS_SECOND + scale - 1) / scale;
}
// stts is enough for all supported pictures. Reordered presentation
// and multiple edits are rejected by iso_table and iso_edits.
static int movie_timing(IsoMovie *iso, IsoTrack *t, MovieStream *m) {
    u32 n = iso_entries(iso, t->times, 8), count = 0;
    if (!n || n > t->count || t->lead || t->skip) return 0;
    u64 sum = 0;
    for (u32 j = 0; j < n; j++) {
        const u8 *p = iso_part(iso, t->times, 8 + j * 8, 8);
        if (!p) return 0;
        u32 run = iso_u32(p), step = iso_u32(p + 4);
        if (!run || run > t->count - count || !step || (u64)step * VIDEO_MAX_FPS < t->scale ||
            sum + (u64)step * run > (u64)t->scale * MOVIE_SECONDS)
            return 0;
        for (u32 k = 0; k < run; k++) {
            m->start[count++] = movie_ticks(sum, t->scale);
            sum += step;
        }
    }
    if (count != t->count) return 0;
    if (t->duration) {
        u64 tolerance = (t->scale + iso->scale - 1) / iso->scale;
        if ((u64)t->duration + tolerance < sum || t->duration > sum + tolerance) return 0;
    }
    u64 rate = (u64)t->scale * count, g = movie_gcd(rate, sum);
    if (rate / g > 0x7fffffffu || sum / g > 0x7fffffffu) return 0;
    m->rate = rate / g;
    m->scale = sum / g;
    m->period = movie_ticks(sum, t->scale);
    return 1;
}
static int movie_frame(Stream *s, u64 phase) {
    int a = 0, b = s->clip.frames;
    while (a + 1 < b) {
        int mid = (a + b) / 2;
        if (phase < s->movie->start[mid])
            b = mid;
        else
            a = mid;
    }
    return a;
}
static int movie_geometry(IsoMovie *iso, IsoTrack *t, MovieStream *m, IsoBox extensions) {
    IsoBox tkhd, pasp;
    if (!iso_find(iso, t->track, "tkhd", &tkhd, 0) || !iso_find(iso, extensions, "pasp", &pasp, 1)) return 0;
    const u8 *p = iso_part(iso, tkhd, 0, 4);
    if (!p || p[0] > 1) return 0;
    p = iso_part(iso, tkhd, p[0] ? 52 : 40, 36);
    if (!p) return 0;
    // Refuse rotations, translations and non-square pixels here. The
    // normal src pipeline can rescale or rotate on the development host.
    for (int i = 0; i < 9; i++)
        if (iso_u32(p + 4 * i) != (i == 8 ? 0x40000000u : (i == 0 || i == 4) ? 65536u : 0)) return 0;
    if (pasp.start) {
        p = iso_part(iso, pasp, 0, 8);
        if (!p || !iso_u32(p) || iso_u32(p) != iso_u32(p + 4)) return 0;
    }
    return m->width && m->height && m->width <= VIDEO_MAX_EDGE && m->height <= VIDEO_MAX_EDGE &&
           m->width * m->height <= VIDEO_CAPACITY;
}
static int movie_description(IsoMovie *iso, IsoTrack *t, MovieStream *m) {
    const u8 *p = iso_part(iso, t->desc, 0, 78);
    if (!p) return 0;
    m->width = iso_u16(p + 24);
    m->height = iso_u16(p + 26);
    IsoBox ext = t->desc;
    ext.start += 78;
    if (!movie_geometry(iso, t, m, ext)) return 0;
    m->config = (IsoBox){0};
    m->matrix = m->range = 0;
    if (iso_is(t->codec, "jpeg")) return 1;
    if (iso_is(t->codec, "mp4v")) {
        IsoBox esds, decoder;
        if (!iso_find(iso, ext, "esds", &esds, 0) || !iso_decoder(iso, esds, &decoder)) return 0;
        p = iso_part(iso, decoder, 0, 13);
        return p && p[0] == 0x6c && p[1] == 0x11;
    }
    if (!iso_is(t->codec, "avc1") || !iso_find(iso, ext, "avcC", &m->config, 0) ||
        iso_length(m->config) > 4096)
        return 0;
    p = iso_part(iso, m->config, 0, 7);
    if (!p || p[0] != 1 || p[1] != 66) return 0;
    IsoBox color;
    if (!iso_find(iso, ext, "colr", &color, 1)) return 0;
    if (color.start) {
        p = iso_part(iso, color, 0, 10);
        if (!p) return 0;
        u32 type = iso_u32(p);
        if (iso_is(type, "nclc") || iso_is(type, "nclx")) {
            u32 matrix = iso_u16(p + 8);
            if (matrix != 1 && matrix != 2 && matrix != 5 && matrix != 6) return 0;
            if (matrix != 2) m->matrix = matrix;
            if (iso_is(type, "nclx")) {
                p = iso_part(iso, color, 10, 1);
                if (!p) return 0;
                m->range = 1 + (*p >> 7);
            }
        }
    }
    return 1;
}

static int movie_reset(Stream *s) {
    MovieStream *m = s->movie;
    u64 n = iso_length(m->config);
    // h264bsd removes emulation-prevention bytes in place. Invalidate
    // the whole packed window before revisiting a group of pictures.
    packed.owner = 0;
    m->decoded = -1;
    return file_read(s, m->config.start, n, packed.data) &&
           avc_start(m->state, m->capacity, m->width, m->height, packed.data, n);
}
static int movie_header(Stream *s) {
    MovieStream *m = s->movie;
    IsoMovie iso = {0};
    IsoTrack t = {0};
    if (!iso_movie(&iso, s)) return BAD_MOVIE;
    int found = iso_track(&iso, &t, "vide", MOVIE_FRAMES);
    if (found < 0) return BAD_MOVIE;
    if (!found || !movie_description(&iso, &t, m)) return BAD_VIDEO_TRACK;
    // A six-hour 50 fps track needs at most 21.7 MiB. Short clips
    // reserve only their own table, even on a large data volume.
    m->offsets = track_index(s, 0, t.count * (2 * sizeof(u64) + sizeof(u32) + sizeof(u8)));
    if (!m->offsets) return NO_SPACE;
    m->start = m->offsets + t.count;
    m->sizes = (u32 *)(m->start + t.count);
    m->back = (u8 *)(m->sizes + t.count);
    if (!movie_timing(&iso, &t, m) || !movie_keys(&iso, &t, m) || !iso_index(&iso, &t, movie_packet))
        return BAD_VIDEO_TRACK;
    s->base = s->source_bytes = 0;
    s->channels = s->byte_width = 2;
    s->source_rate = 48000;
    int sound = iso_aac_track(&iso);
    if (!sound) return BAD_SOUND_TRACK;
    if (sound < 0) s->aac = 0;
    u32 samples = sound > 0 ? s->clip.samples : 0;
    if (sound > 0) {
        u64 audio = movie_ticks(s->source_bytes / (s->channels * s->byte_width), s->source_rate);
        if (audio > m->period) m->period = audio;
    }
    if (m->config.start) {
        u32 blocks = ((m->width + 15) / 16) * ((m->height + 15) / 16);
        if (blocks > AVC_MAX_BLOCKS) return BAD_VIDEO_TRACK;
        m->capacity = AVC_RESERVE(blocks);
        if (!movie_reserve(m, m->capacity)) return NO_SPACE;
        if (!movie_reset(s)) return BAD_VIDEO_TRACK;
    }
    s->clip = (Clip){.bytes = s->source.size,
                     .width = m->width,
                     .height = m->height,
                     .fps = (m->rate + m->scale / 2) / m->scale,
                     .frames = t.count,
                     .samples = samples,
                     .duration = (m->period + MEDIA_TICKS_MS - 1) / MEDIA_TICKS_MS};
    return 0;
}
