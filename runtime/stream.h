#pragma once
// A VFM reader only needs the directory, one window of packed images shared
// by the display and a short private PCM window for each active player.
#define MAX_FRAME_BYTES (480 * 270 * 3 + 8)
struct Stream {
    void *handle;
    u32 size, base, pcm_offset, pcm_bytes;
    Clip clip;
    u32 offsets[24 * 240];
    u8 pcm[65536];
};
static Stream *file_open(Player *p, Text path, int *error);
static int file_read(Stream *s, u32 offset, u32 bytes, void *out);
static void file_close(Stream *s);
static int stream_dirty;
static struct {
    Stream *owner;
    u32 offset, bytes;
    u8 data[MAX_FRAME_BYTES];
} packed;

static void stream_close(Player *p) {
    if (p->stream) {
        if (packed.owner == p->stream) packed.owner = 0;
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
    if (s->size < sizeof(head) || !file_read(s, 0, sizeof(head), head)) return 0;
    u32 bytes = head[1], width = head[2], height = head[3], fps = head[4], frames = head[5],
        samples = head[6], ms = head[7];
    if (head[0] != 0x314d4656u || !bytes || bytes > 256u * 1024 * 1024 || fps != 24 ||
        frames > COUNT(s->offsets) || samples > 48000 * 240 || !ms || ms > 240000 ||
        (video ? !frames : !samples) || width > 480 || height > 270 ||
        (frames ? !width || !height : width || height) || samples * 4 > bytes ||
        (!frames && bytes != samples * 4))
        return 0;
    if (ms != (u32)max_i((samples + 47) / 48, (frames * 1000 + fps - 1) / fps)) return 0;
    s->base = sizeof(head) + frames * 4;
    if (s->base + bytes != s->size) return 0;
    if (frames) {
        if (!file_read(s, sizeof(head), frames * 4, s->offsets) || s->offsets[0] != samples * 4) return 0;
        for (u32 i = 0; i < frames; i++) {
            u32 here = s->offsets[i], next = i + 1 < frames ? s->offsets[i + 1] : bytes;
            if (here >= bytes || (here & 1) || next < here || next - here > MAX_FRAME_BYTES) return 0;
        }
    }
    s->clip = (Clip){0, bytes, s->offsets, width, height, fps, frames, samples, ms, 0};
    return 1;
}
static int vfm_path(Text path) {
    if (path[0] != '\\' && path_volume(&path) < 0) return 0;
    int n = length(path);
    if (n < 6 || n >= TEXT_CAP || path[0] != '\\' || path[n - 4] != '.' || (path[n - 3] | 32) != 'v' ||
        (path[n - 2] | 32) != 'f' || (path[n - 1] | 32) != 'm')
        return 0;
    for (int i = 1; i < n; i++) {
        if (path[i] == '/' || path[i] == ':' || path[i] < 32 ||
            (path[i - 1] == '\\' &&
             (path[i] == '\\' || (path[i] == '.' && (path[i + 1] == '\\' || path[i + 1] == '.')))))
            return 0;
    }
    return 1;
}
static const Clip *stream_open(Player *p, Text path, int video) {
    static const Clip empty = {.width = 320, .height = 180};
    if (!path || !path[0]) return &empty;
    if (length(path) < TEXT_CAP) copy(p->file, path, TEXT_CAP);
    int error = BAD_PATH;
    if (vfm_path(path)) {
        error = FILE_MISSING;
        Stream *s = file_open(p, path, &error);
        if (s) {
            if (stream_header(s, video)) {
                p->stream = s;
                return &s->clip;
            }
            file_close(s);
            error = BAD_MEDIA;
        }
    }
    stream_error(p, error);
    return &empty;
}
static const u8 *stream_pcm(Player *p, u32 at) {
    Stream *s = p->stream;
    if (at < s->pcm_offset || at + 4 > s->pcm_offset + s->pcm_bytes) {
        s->pcm_offset = at & ~4095u;
        s->pcm_bytes = min_i(sizeof(s->pcm), 4 * s->clip.samples - s->pcm_offset);
        if (!file_read(s, s->base + s->pcm_offset, s->pcm_bytes, s->pcm)) {
            stream_error(p, READ_FAILED);
            return 0;
        }
    }
    return s->pcm + (at - s->pcm_offset);
}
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
