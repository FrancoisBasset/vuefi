#pragma once
// The display shares a single packed image window. Each active player
// owns a directory and an input window for PCM or compressed audio.
#define MAX_FRAME_BYTES (VIDEO_CAPACITY * 3 + (USE_MJPEG ? 4096 : 8))
enum {
    STREAM_UNKNOWN,
    STREAM_VFM,
    STREAM_WAVE,
    STREAM_MP3,
    STREAM_AVI,
    STREAM_VORBIS,
    STREAM_AAC,
    STREAM_M4A,
    STREAM_MOVIE
};
static int stream_uses_aac(int format) {
    return format == STREAM_AAC || format == STREAM_M4A || format == STREAM_MOVIE;
}
struct Stream {
    Reader source;
#if USE_DIRECT
    const u8 *memory;
#endif
    u64 window_offset, source_bytes;
    u32 base, window_bytes, source_rate, channels, byte_width;
#if USE_AAC
    void *index[2];
    u32 index_bytes[2];
#endif
    u16 pcm_mask, pcm_float;
    Clip clip;
    u32 offsets[VIDEO_MAX_FPS * MEDIA_SECONDS];
    u8 window[65536];
#if USE_MP3
    struct Mp3Stream *mp3;
#endif
#if USE_AAC
    struct AacStream *aac;
#endif
#if USE_VORBIS
    struct VorbisStream *vorbis;
#endif
#if USE_AVI
    struct AviStream *avi;
#endif
#if USE_MOVIE
    struct MovieStream *movie;
#endif
};
static Stream *file_open(Player *p, Text path, int format, int *error);
// A direct source may be stored in .rdata or on a volume. The decoder
// receives identical, bounded reads without exposing a synthetic volume.
static int stream_reader(Stream *s, Player *p, Text path) {
#if USE_DIRECT
    s->memory = p->source ? p->source->data : 0;
    if (s->memory) {
        s->source = (Reader){(void *)s->memory, p->source->bytes};
        return 1;
    }
#endif
#if USE_REMOTE_MEDIA
    if (p->remote) return remote_prepare(p->remote, &s->source, 0);
#endif
    return reader_open(&s->source, path);
}
static void close_reader(Stream *s) {
#if USE_DIRECT
    if (s->memory) return;
#endif
    reader_close(&s->source);
}
static int file_read(Stream *s, u64 offset, u32 bytes, void *out) {
#if USE_DIRECT
    if (s->memory) {
        if (offset > s->source.size || bytes > s->source.size - offset) return 0;
        memcpy(out, s->memory + offset, bytes);
        return 1;
    }
#endif
    return reader_read(&s->source, offset, bytes, out);
}
// Keep the preceding samples on a miss, so interpolation across a page
// boundary or a short backward seek doesn't cause repeated disk reads.
static const u8 *audio_window(Stream *s, u64 offset, u32 bytes) {
    if (offset > s->source.size || bytes > s->source.size - offset) return 0;
    if (offset < s->window_offset || offset + bytes > s->window_offset + s->window_bytes) {
        s->window_bytes = 0;
        s->window_offset = offset < 4096 ? 0 : (offset - 4096) & ~4095ULL;
        u64 available = s->source.size - s->window_offset;
        u32 size = available > sizeof(s->window) ? sizeof(s->window) : available;
#if USE_REMOTE_MEDIA
        if (s->source.remote) {
            // A small header or sample at a page edge must not pull the
            // preceding page or a speculative window from an unrelated box.
            s->window_offset = offset;
            size = max_i(min_i(sizeof(s->window), 65536 - (offset & 65535)), bytes);
            if (size > s->source.size - offset) size = s->source.size - offset;
            if (size > sizeof(s->window)) return 0;
        }
#endif
        if (offset - s->window_offset + bytes > size || !file_read(s, s->window_offset, size, s->window))
            return 0;
        s->window_bytes = size;
    }
    return s->window + (offset - s->window_offset);
}
static void file_close(Stream *s);
static int stream_dirty;
#if USE_VIDEO
static struct {
    Stream *owner;
    u64 offset;
    u32 bytes;
    u8 data[MAX_FRAME_BYTES];
} packed;
#endif

static void stream_close(Player *p) {
#if USE_REMOTE_MEDIA
    remote_release(p->remote);
    p->remote = 0;
#endif
    if (p->stream) {
#if USE_VIDEO
        if (packed.owner == p->stream) packed.owner = 0;
#endif
        file_close(p->stream);
        p->stream = 0;
    }
}
static void stream_close_all(void) {
    for (int i = 0; i < PLAYER_COUNT; i++)
        stream_close(players + i);
}
static void stream_error(Player *p, int code) {
#if USE_REMOTE_MEDIA
    if (p->remote && remote_waiting(p->remote)) {
        media_buffer(p, 1);
        stream_dirty = 1;
        return;
    }
    if (p->online && remote_error(p->remote)) code = NETWORK_READ;
    p->loading = p->buffering = p->seeking = 0;
#endif
    p->playing = 0;
    p->error = code;
    ++audio_revision;
    media_event(p, EV_ERROR);
    stream_dirty = 1;
}
// All integer fields and RGB565 words are little endian on x86-64 and wasm.
// Check the directory against the actual file size before exposing the clip.
static int stream_header(Stream *s, int video) {
    u32 head[8];
    if (s->source.size < sizeof(head) || !file_read(s, 0, sizeof(head), head)) return 0;
    u32 bytes = head[1], width = head[2], height = head[3], fps = head[4], frames = head[5],
        samples = head[6], ms = head[7];
    int encoding;
    if (head[0] == 0x314d4656u)
        encoding = VFM_PLAIN;
    else if (head[0] == 0x324d4656u)
        encoding = VFM_ADAPTIVE;
    else if (head[0] == 0x334d4656u && frames && (!video || USE_MJPEG))
        encoding = VFM_JPEG;
    else
        return 0;
    if (!bytes || (bytes & 1) || bytes > 256u * 1024 * 1024 || !fps || fps > VIDEO_MAX_FPS ||
        frames > fps * MEDIA_SECONDS || samples > 48000 * MEDIA_SECONDS || !ms || ms > 1000 * MEDIA_SECONDS ||
        (video ? !frames : !samples) || width > VIDEO_MAX_EDGE || height > VIDEO_MAX_EDGE ||
        width * height > VIDEO_MAX_PIXELS || (video && width * height > VIDEO_CAPACITY) ||
        (frames ? !width || !height : width || height) || samples * 4 > bytes ||
        (!frames && bytes != samples * 4))
        return 0;
    if (ms != (u32)max_i((samples + 47) / 48, (frames * 1000 + fps - 1) / fps)) return 0;
    s->base = sizeof(head) + frames * 4;
    if (s->base + bytes != s->source.size) return 0;
    if (frames) {
        if (!file_read(s, sizeof(head), frames * 4, s->offsets) || s->offsets[0] != samples * 4) return 0;
        int depth = 0;
        for (u32 i = 0; i < frames; i++) {
            u32 entry = s->offsets[i];
            u32 here = entry & ~1u, next = i + 1 < frames ? s->offsets[i + 1] : bytes;
            if (here >= bytes || (encoding != VFM_ADAPTIVE && (entry & 1))) return 0;
            // Only complete duplicates may share a disk position.
            if (!i || entry != s->offsets[i - 1]) {
                depth = (entry & 1) ? depth + 1 : 0;
                if (depth > VFM_MAX_PATCHES) return 0;
            }
            if (next == entry) continue;
            next &= ~1u;
            if (next <= here || next - here > width * height * 3 + (encoding == VFM_JPEG ? 4096 : 8))
                return 0;
        }
    }
    s->clip = (Clip){0, bytes, s->offsets, width, height, fps, frames, samples, ms, 0, encoding};
    s->source_bytes = 4 * samples;
    s->source_rate = 48000;
    s->channels = s->byte_width = 2;
    return 1;
}
#include "wave.h"
#if USE_AVI
#include "avi.h"
#endif
#if USE_MP3 || USE_AAC
#include "codec.h"
// Both Layer III and ADTS streams may have an initial ID3v2 tag.
// Reject invalid synchsafe integers before looking for the first frame.
static u32 id3_start(Stream *s) {
    const u8 *tag = audio_window(s, 0, 10);
    if (!tag) return s->source.size;
    if (memcmp(tag, "ID3", 3)) return 0;
    if (tag[3] < 2 || tag[3] > 4 || tag[4] == 255 || ((tag[6] | tag[7] | tag[8] | tag[9]) & 128))
        return s->source.size;
    u32 pos = 10 + (tag[6] << 21) + (tag[7] << 14) + (tag[8] << 7) + tag[9];
    if (tag[3] == 4 && (tag[5] & 16)) pos += 10;
    return pos;
}
#endif
#if USE_AAC
// Metadata grows with packet count, never with the size of the mdat box.
#define MOVIE_SECONDS (6 * 60 * 60)
static void *track_index(Stream *s, int slot, u32 bytes);
#include "aac.h"
#endif
#if USE_M4A
#include "m4a.h"
#endif
#if USE_MOVIE
#include "movie.h"
#endif
#if USE_MP3
#include "mp3.h"
#endif
#if USE_VORBIS
#include "vorbis.h"
#endif
static int stream_format(Text path, const FilePolicy *policy) {
    // All external sources chosen at build time are VFM, even when
    // mixed with players reading other formats from a volume.
    if (!policy) {
#if USE_MOVIE
        if (valid_file(path, L"mp4") || valid_file(path, L"vfs")) return STREAM_MOVIE;
#endif
        return valid_file(path, L"vfm") ? STREAM_VFM : STREAM_UNKNOWN;
    }
    for (int i = 0; i < policy->count; i++) {
        if (valid_file(path, policy->types[i].extension)) return policy->types[i].format;
        if ((policy->types[i].format == STREAM_MOVIE || policy->types[i].format == STREAM_M4A) &&
            valid_file(path, L"vfs"))
            return policy->types[i].format;
    }
    return STREAM_UNKNOWN;
}
static int read_track(Stream *s, int format, int video) {
    if (format != STREAM_MOVIE && format != STREAM_M4A && s->source.size > 0xffffffffu) return BAD_MEDIA;
    s->pcm_float = 0;
    s->pcm_mask = 65535;
    switch (format) {
#if USE_WAVE
    case STREAM_WAVE:
        return wave_header(s) ? 0 : BAD_WAVE;
#endif
#if USE_AVI
    case STREAM_AVI:
        return avi_header(s) ? 0 : BAD_AVI;
#endif
#if USE_MP3
    case STREAM_MP3:
        return mp3_header(s) ? 0 : BAD_MP3;
#endif
#if USE_VORBIS
    case STREAM_VORBIS:
        return vorbis_header(s) ? 0 : BAD_OGG;
#endif
#if USE_M4A
    case STREAM_M4A:
        return m4a_header(s) ? 0 : BAD_M4A;
#endif
#if USE_AAC
    case STREAM_AAC:
        return aac_header(s) ? 0 : BAD_AAC;
#endif
#if USE_MOVIE
    case STREAM_MOVIE:
        return movie_header(s);
#endif
    case STREAM_VFM:
        return stream_header(s, video) ? 0 : BAD_MEDIA;
    default:
        return BAD_PATH;
    }
}

static const Clip empty = {.width = 320, .height = 180};
#if USE_REMOTE_MEDIA
static int url_format(Text url, const FilePolicy *policy) {
    if (!policy) return STREAM_UNKNOWN;
    if (policy->count == 1) return policy->types[0].format;
    int dot = -1, end = 0;
    for (; url[end] && url[end] != '?' && url[end] != '#'; end++) {
        if (url[end] == '/') dot = -1;
        if (url[end] == '.') dot = end;
    }
    if (dot < 0) return STREAM_UNKNOWN;
    for (int i = 0; i < policy->count; i++) {
        Text ext = policy->types[i].extension;
        if (length(ext) != end - dot - 1) continue;
        int j = 0;
        for (; ext[j]; ++j) {
            int ch = url[dot + 1 + j];
            if (ch >= 'A' && ch <= 'Z') ch += 32;
            if (ch != ext[j]) break;
        }
        if (!ext[j]) return policy->types[i].format;
    }
    return STREAM_UNKNOWN;
}
#endif
static const Clip *stream_open(Player *p, Text path, int video) {
    if (!path || !path[0]) return &empty;
    if (length(path) < TEXT_CAP) copy(p->file, path, TEXT_CAP);
    int error = BAD_PATH;
    int format;
#if USE_REMOTE_MEDIA
    if (p->remote) {
        format = url_format(path, p->policy);
        // Packet-indexed formats read their complete frame directory at
        // open time. Avoid repeated full scans of large network inputs.
        if (format == STREAM_VORBIS || format == STREAM_MP3 || format == STREAM_AAC || format == STREAM_AVI) {
            u64 size = remote_metric(p->remote, 1);
            if (size > 16u * 1024 * 1024) {
                stream_error(p, INDEX_LIMIT);
                return &empty;
            }
            if (!remote_read(p->remote, 0, (u32)size, 0)) return &empty;
        }
    } else
#endif
        format = stream_format(path, p->policy);
    if (format) {
        error = FILE_MISSING;
        Stream *s = file_open(p, path, format, &error);
        if (s) {
            s->window_offset = s->window_bytes = 0;
            error = read_track(s, format, video);
            if (!error) {
                p->stream = s;
                return &s->clip;
            }
            file_close(s);
        }
    }
    stream_error(p, error);
    return &empty;
}
static u32 stream_sample(Player *p, u32 t) {
    Stream *s = p->stream;
    u64 at = (u64)t * s->channels * s->byte_width;
    if (at >= s->source_bytes) return 0;
#if USE_MP3
    if (s->mp3) return mp3_sample(p, t);
#endif
#if USE_AAC
    if (s->aac) return aac_sample(p, t);
#endif
#if USE_VORBIS
    if (s->vorbis) return vorbis_sample(p, t);
#endif
#if USE_AVI
    if (s->avi) at = avi_audio_offset(s->avi, at);
#endif
    const u8 *src = audio_window(s, s->base + at, s->channels * s->byte_width);
    if (!src) {
        stream_error(p, READ_FAILED);
        return 0;
    }
    u32 left = pcm_word(s, src);
    if (s->channels == 1) return left | (left << 16);
    u32 right = pcm_word(s, src + s->byte_width);
    return left | (right << 16);
}
static u32 stream_pair(Player *p, u64 phase) {
    Stream *s = p->stream;
    u64 index = (u64)phase * s->source_rate;
    u32 whole = index / MEDIA_TICKS_SECOND, frac = index % MEDIA_TICKS_SECOND;
    u32 a = stream_sample(p, whole);
    if (!frac || !p->playing) return a;
    u32 next = whole + 1;
    u64 end = (u64)next * s->channels * s->byte_width;
    if (end >= s->source_bytes) {
        // Only wrap at the end of the last audible frame. A movie may
        // continue after its PCM ends. Use the same upward rounding as
        // media_period for files lasting a fractional mixer tick.
        if (!p->loop || end > s->source_bytes) return a;
        u64 ticks = ((u64)next * MEDIA_TICKS_SECOND + s->source_rate - 1) / s->source_rate;
        if (ticks < (u64)p->period) return a;
        next = 0;
    }
    u32 b = stream_sample(p, next);
    int f = (int)((u64)frac * 32768 / MEDIA_TICKS_SECOND);
    int left = (short)a * (32768 - f) + (short)b * f;
    int right = (short)(a >> 16) * (32768 - f) + (short)(b >> 16) * f;
    return (u16)(left >> 15) | ((u32)(right >> 15) << 16);
}
#if USE_VIDEO
static const u8 *stream_frame(Stream *s, u32 at, u32 bytes) {
    if (packed.owner != s || at < packed.offset || at + bytes > packed.offset + packed.bytes) {
        packed.owner = 0;
        packed.offset = at;
        packed.bytes = min_i(sizeof(packed.data), s->clip.bytes - at);
#if USE_REMOTE_MEDIA
        if (s->source.remote) packed.bytes = min_i(packed.bytes, bytes);
#endif
        if (bytes > packed.bytes || !file_read(s, s->base + at, packed.bytes, packed.data)) return 0;
        packed.owner = s;
    }
    return packed.data + (at - packed.offset);
}
#endif
