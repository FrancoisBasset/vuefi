#pragma once
// A VFM reader only needs the directory, one window of packed images shared
// by the display and a short private PCM window for each active player.
#define MAX_FRAME_BYTES (VIDEO_CAPACITY * 3 + 8)
struct Stream {
    Reader source;
    u32 base, pcm_offset, pcm_bytes;
    u32 source_bytes, source_rate, channels, byte_width;
    Clip clip;
    u32 offsets[VIDEO_MAX_FPS * MEDIA_SECONDS];
    u8 pcm[65536];
};
static Stream *file_open(Player *p, Text path, int *error);
static int file_read(Stream *s, u32 offset, u32 bytes, void *out) {
    return reader_read(&s->source, offset, bytes, out);
}
static void file_close(Stream *s);
static int stream_dirty;
#if USE_VIDEO
static struct {
    Stream *owner;
    u32 offset, bytes;
    u8 data[MAX_FRAME_BYTES];
} packed;
#endif

static void stream_close(Player *p) {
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
    int extended = head[0] == 0x324d4656u;
    if ((!extended && head[0] != 0x314d4656u) || !bytes || (bytes & 1) || bytes > 256u * 1024 * 1024 ||
        !fps || fps > VIDEO_MAX_FPS || frames > fps * MEDIA_SECONDS || samples > 48000 * MEDIA_SECONDS ||
        !ms || ms > 1000 * MEDIA_SECONDS || (video ? !frames : !samples) || width > VIDEO_MAX_EDGE ||
        height > VIDEO_MAX_EDGE || width * height > VIDEO_MAX_PIXELS ||
        (video && width * height > VIDEO_CAPACITY) || (frames ? !width || !height : width || height) ||
        samples * 4 > bytes || (!frames && bytes != samples * 4))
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
            if (here >= bytes || (!extended && (entry & 1))) return 0;
            // Only complete duplicates may share a disk position.
            if (!i || entry != s->offsets[i - 1]) {
                depth = (entry & 1) ? depth + 1 : 0;
                if (depth > VFM_MAX_PATCHES) return 0;
            }
            if (next == entry) continue;
            next &= ~1u;
            if (next <= here || next - here > width * height * 3 + 8) return 0;
        }
    }
    s->clip = (Clip){0, bytes, s->offsets, width, height, fps, frames, samples, ms, 0, extended};
    s->source_bytes = 4 * samples;
    s->source_rate = 48000;
    s->channels = s->byte_width = 2;
    return 1;
}
#include "wave.h"
static const Clip *stream_open(Player *p, Text path, int video) {
    static const Clip empty = {.width = 320, .height = 180};
    if (!path || !path[0]) return &empty;
    if (length(path) < TEXT_CAP) copy(p->file, path, TEXT_CAP);
    int error = BAD_PATH;
    int wave = !video && valid_file(path, L"wav");
    if (wave || valid_file(path, L"vfm")) {
        error = FILE_MISSING;
        Stream *s = file_open(p, path, &error);
        if (s) {
            if (wave ? wave_header(s) : stream_header(s, video)) {
                p->stream = s;
                return &s->clip;
            }
            file_close(s);
            error = wave ? BAD_WAVE : BAD_MEDIA;
        }
    }
    stream_error(p, error);
    return &empty;
}
static u32 stream_sample(Player *p, u32 t) {
    Stream *s = p->stream;
    u32 at = t * s->channels * s->byte_width;
    if (at >= s->source_bytes) return 0;
    if (at < s->pcm_offset || at >= s->pcm_offset + s->pcm_bytes) {
        // Keep the preceding sample even when interpolation crosses a
        // page boundary and the next output needs the same two samples.
        s->pcm_offset = at < 4096 ? 0 : (at - 4096) & ~4095u;
        s->pcm_bytes = min_i(sizeof(s->pcm), s->source_bytes - s->pcm_offset);
        if (!file_read(s, s->base + s->pcm_offset, s->pcm_bytes, s->pcm)) {
            stream_error(p, READ_FAILED);
            return 0;
        }
    }
    const u8 *src = s->pcm + (at - s->pcm_offset);
    u32 left = s->byte_width == 1 ? (src[0] ^ 128) << 8 : src[0] | (src[1] << 8);
    if (s->channels == 1) return left | (left << 16);
    src += s->byte_width;
    u32 right = s->byte_width == 1 ? (src[0] ^ 128) << 8 : src[0] | (src[1] << 8);
    return left | (right << 16);
}
static u32 stream_pair(Player *p, u32 phase) {
    Stream *s = p->stream;
    u64 index = (u64)phase * s->source_rate;
    u32 whole = index / MEDIA_TICKS_SECOND, frac = index % MEDIA_TICKS_SECOND;
    u32 a = stream_sample(p, whole);
    if (!frac || !p->playing) return a;
    u32 next = whole + 1;
    if (next * s->channels * s->byte_width >= s->source_bytes) {
        if (!p->loop) return a;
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
        if (bytes > packed.bytes || !file_read(s, s->base + at, packed.bytes, packed.data)) return 0;
        packed.owner = s;
    }
    return packed.data + (at - packed.offset);
}
#endif
