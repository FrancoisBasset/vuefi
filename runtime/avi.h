#pragma once
// Classic AVI with a self-contained JPEG per frame and optional PCM.
// Walk RIFF lists in file order. Do not rely on third-party idx1 offsets.
// Retain packet positions, not the demultiplexed tracks.
#define AVI_ID(a, b, c, d) ((u32)(a) | ((u32)(b) << 8) | ((u32)(c) << 16) | ((u32)(d) << 24))
typedef struct {
    u32 start, pos;
} AudioPacket;
struct AviStream {
    u32 rate, scale, period;
    u32 sizes[VIDEO_MAX_FPS * MEDIA_SECONDS];
    u32 packet_count, current;
    AudioPacket packets[32768];
};
typedef struct {
    u32 pos, size, kind, list;
} AviChunk;
typedef struct {
    u32 entries, streams, declared_streams, declared_frames, declared_audio;
    u32 width, height, video_id, audio_id;
    u32 frames, audio_bytes;
} AviIndex;

static int avi_read(Stream *s, u32 pos, u32 size, void *out) {
    const u8 *ptr = audio_window(s, pos, size);
    if (!ptr) return 0;
    memcpy(out, ptr, size);
    return 1;
}

// The enclosing RIFF end has already been checked against the file limit.
// The even-byte padding belongs to the enclosing list, not the payload.
static int avi_chunk(Stream *s, AviIndex *idx, u32 *at, u32 end, AviChunk *chunk) {
    u32 pair[2];
    if (++idx->entries > 65536 || end - *at < 8 || !avi_read(s, *at, 8, pair)) return 0;
    u32 pos = *at + 8, n = pair[1];
    if (n > end - pos || n + (n & 1) > end - pos) return 0;
    *at = pos + n + (n & 1);
    *chunk = (AviChunk){pos, n, pair[0], 0};
    if (chunk->kind == AVI_ID('L', 'I', 'S', 'T')) {
        if (n < 4 || !avi_read(s, pos, 4, &chunk->list)) return 0;
        chunk->pos += 4;
        chunk->size -= 4;
    }
    return 1;
}

// Use the order of strl lists for packet IDs. Both 00dc / 01wb and
// 00wb / 01dc are valid. Reject delayed, disabled and compressed audio.
static int avi_track(Stream *s, AviIndex *idx, u32 pos, u32 end) {
    u32 header[14], format = 0, n = 0;
    int seen = 0;
    if (idx->streams >= 2) return 0;
    while (pos < end) {
        AviChunk c;
        if (!avi_chunk(s, idx, &pos, end, &c)) return 0;
        if (c.kind == AVI_ID('s', 't', 'r', 'h')) {
            if (seen || c.size < 56 || !avi_read(s, c.pos, 56, header)) return 0;
            seen = 1;
        } else if (c.kind == AVI_ID('s', 't', 'r', 'f')) {
            if (format) return 0;
            format = c.pos;
            n = c.size;
        }
    }
    if (!seen || !format || (header[2] & 1) || header[7] || !header[8]) return 0;
    u32 scale = header[5], rate = header[6], id = AVI_ID('0', '0' + idx->streams++, 0, 0);
    if (!scale || !rate) return 0;
    if (header[0] == AVI_ID('v', 'i', 'd', 's')) {
        u32 bitmap[10];
        if (idx->video_id || n < 40 || !avi_read(s, format, 40, bitmap) || bitmap[0] < 40 || bitmap[0] > n ||
            bitmap[1] != idx->width || bitmap[2] != idx->height || (bitmap[3] & 65535) != 1 ||
            bitmap[4] != AVI_ID('M', 'J', 'P', 'G') || scale > 1000000 || rate < scale ||
            rate > VIDEO_MAX_FPS * scale || header[8] != idx->declared_frames ||
            (u64)header[8] * scale > (u64)rate * MEDIA_SECONDS)
            return 0;
        s->avi->rate = rate;
        s->avi->scale = scale;
        idx->video_id = id;
    } else if (header[0] == AVI_ID('a', 'u', 'd', 's')) {
        if (idx->audio_id || !pcm_format(s, format, n) || (u64)scale * s->source_rate != rate ||
            header[8] > s->source_rate * MEDIA_SECONDS || header[11] != s->channels * s->byte_width)
            return 0;
        idx->declared_audio = header[8] * header[11];
        idx->audio_id = id;
    } else
        return 0;
    return 1;
}

static int avi_description(Stream *s, AviIndex *idx, u32 pos, u32 end) {
    while (pos < end) {
        AviChunk c;
        if (!avi_chunk(s, idx, &pos, end, &c)) return 0;
        if (c.kind == AVI_ID('a', 'v', 'i', 'h')) {
            u32 fields[14];
            if (idx->declared_streams || c.size < 56 || !avi_read(s, c.pos, 56, fields)) return 0;
            idx->declared_streams = fields[6];
            idx->declared_frames = fields[4];
            idx->width = fields[8];
            idx->height = fields[9];
            if ((fields[3] & 0x20) || !idx->declared_streams || idx->declared_streams > 2 ||
                !idx->declared_frames || idx->declared_frames > COUNT(s->offsets) || !idx->width ||
                !idx->height || idx->width > VIDEO_MAX_EDGE || idx->height > VIDEO_MAX_EDGE ||
                idx->width * idx->height > VIDEO_CAPACITY)
                return 0;
        } else if (c.list == AVI_ID('s', 't', 'r', 'l')) {
            if (!idx->declared_streams || !avi_track(s, idx, c.pos, c.pos + c.size)) return 0;
        }
    }
    return idx->video_id && idx->streams == idx->declared_streams;
}

static int avi_packets(Stream *s, AviIndex *idx, u32 pos, u32 end, int record) {
    struct AviStream *a = s->avi;
    while (pos < end) {
        AviChunk c;
        if (!avi_chunk(s, idx, &pos, end, &c)) return 0;
        if (c.list == AVI_ID('r', 'e', 'c', ' ')) {
            if (record || !avi_packets(s, idx, c.pos, c.pos + c.size, 1)) return 0;
            continue;
        }
        u32 id = c.kind & 65535, kind = c.kind & 0xffff0000u;
        if (id == idx->video_id && (kind == AVI_ID(0, 0, 'd', 'c') || kind == AVI_ID(0, 0, 'd', 'b'))) {
            u32 i = idx->frames;
            if (i >= idx->declared_frames || c.size > idx->width * idx->height * 3 + 4096) return 0;
            if (!c.size) {
                // An empty video packet holds the last image for one tick.
                if (!i) return 0;
                s->offsets[i] = s->offsets[i - 1];
                a->sizes[i] = a->sizes[i - 1];
            } else {
                if (c.size < 4) return 0;
                s->offsets[i] = c.pos;
                a->sizes[i] = c.size;
            }
            idx->frames++;
        } else if (idx->audio_id && id == idx->audio_id && kind == AVI_ID(0, 0, 'w', 'b')) {
            if (!c.size) continue;
            if (a->packet_count >= COUNT(a->packets) || c.size > idx->declared_audio - idx->audio_bytes ||
                c.size % (s->channels * s->byte_width))
                return 0;
            a->packets[a->packet_count++] = (AudioPacket){idx->audio_bytes, c.pos};
            idx->audio_bytes += c.size;
        } else if (c.kind != AVI_ID('J', 'U', 'N', 'K'))
            return 0;
    }
    return 1;
}

static int avi_header(Stream *s) {
    u32 riff[3];
    u32 end = s->source.size;
    if (end < 12 || end > 256u * 1024 * 1024 || !avi_read(s, 0, 12, riff) ||
        riff[0] != AVI_ID('R', 'I', 'F', 'F') || riff[1] != end - 8 || riff[2] != AVI_ID('A', 'V', 'I', ' '))
        return 0;
    AviIndex idx = {0};
    struct AviStream *a = s->avi;
    a->packet_count = a->current = 0;
    s->base = 0;
    s->source_rate = 48000;
    s->channels = s->byte_width = 2;
    u32 pos = 12;
    int header = 0, movie = 0;
    while (pos < end) {
        AviChunk c;
        if (!avi_chunk(s, &idx, &pos, end, &c)) return 0;
        if (c.list == AVI_ID('h', 'd', 'r', 'l')) {
            if (header || !avi_description(s, &idx, c.pos, c.pos + c.size)) return 0;
            header = 1;
        } else if (c.list == AVI_ID('m', 'o', 'v', 'i')) {
            if (!header || movie || !avi_packets(s, &idx, c.pos, c.pos + c.size, 0)) return 0;
            movie = 1;
        }
    }
    if (!movie || idx.frames != idx.declared_frames || idx.audio_bytes != idx.declared_audio) return 0;
    s->source_bytes = idx.audio_bytes;
    u32 samples = idx.audio_bytes / (s->channels * s->byte_width);
    u32 sound = ((u64)samples * MEDIA_TICKS_SECOND + s->source_rate - 1) / s->source_rate;
    u32 film = ((u64)idx.frames * a->scale * MEDIA_TICKS_SECOND + a->rate - 1) / a->rate;
    a->period = max_i(sound, film);
    s->clip = (Clip){0,
                     end,
                     s->offsets,
                     idx.width,
                     idx.height,
                     (a->rate + a->scale / 2) / a->scale,
                     idx.frames,
                     (sound + 99) / 100,
                     (a->period + MEDIA_TICKS_MS - 1) / MEDIA_TICKS_MS,
                     0,
                     VFM_JPEG};
    return 1;
}

// Map an uncompressed PCM byte position to the original interleaved file.
// Sequential calls reuse the packet cursor. Seeking uses a binary search.
static u32 avi_audio_offset(struct AviStream *a, u32 at) {
    u32 i = a->current;
    if (at < a->packets[i].start || (i + 1 < a->packet_count && at >= a->packets[i + 1].start)) {
        u32 lo = 0, hi = a->packet_count;
        while (lo + 1 < hi) {
            u32 mid = (lo + hi) / 2;
            if (a->packets[mid].start <= at)
                lo = mid;
            else
                hi = mid;
        }
        i = a->current = lo;
    }
    return a->packets[i].pos + at - a->packets[i].start;
}
#undef AVI_ID
