#pragma once
// Direct reading of local .mp3 files. Only <audio :file> needs this
// decoder. Media with a known src still uses the host conversion path.
#include "codec.h"
#define MINIMP3_IMPLEMENTATION
#define MINIMP3_ONLY_MP3
#define MINIMP3_NO_SIMD
#include "vendor/minimp3.h"
#if !USE_VECTOR && !USE_COMPOSITE && !USE_VORBIS && !defined(PREVIEW)
int _fltused = 0;
#endif

// At the fastest rate (400%), the display's peak meter and the tail of
// the 320 ms audio queue can be 54 Layer III frames apart. A FIFO keeps
// both hot, even when a short loop wraps between neighboring samples.
#define MP3_SLOTS 64
typedef struct Mp3Stream {
    mp3dec_t decoder;
    int skip, samples, count, next;
    int frame[MP3_SLOTS], current, oldest;
    short decoded[MP3_SLOTS][MINIMP3_MAX_SAMPLES_PER_FRAME];
} Mp3Stream;
_Static_assert(_Alignof(Stream) >= _Alignof(Mp3Stream), "MP3 storage follows Stream");

static u32 mp3_be(const u8 *p) {
    return ((u32)p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3];
}
static int mp3_prefix(const u8 *h) {
    int side = HDR_TEST_MPEG1(h) ? (HDR_IS_MONO(h) ? 17 : 32) : (HDR_IS_MONO(h) ? 9 : 17);
    return 4 + side + 2 * HDR_IS_CRC(h);
}
// Identify Xing / Info and the optional gapless fields after its variable-
// length table. The first frame holds metadata and is never audible.
static int mp3_xing(const u8 *h, int size, u32 *frames, int *delay, int *padding) {
    int at = mp3_prefix(h);
    if (at + 8 > size || (memcmp(h + at, "Xing", 4) && memcmp(h + at, "Info", 4))) return 0;
    u32 flags = mp3_be(h + at + 4);
    at += 8;
    if (flags & ~15u) return -1;
    if (flags & 1) {
        if (at + 4 > size) return -1;
        *frames = mp3_be(h + at);
        at += 4;
    }
    if (flags & 2) at += 4;
    if (flags & 4) at += 100;
    if (flags & 8) at += 4;
    if (at > size) return -1;
    if (at + 24 <= size &&
        (!memcmp(h + at, "LAME", 4) || !memcmp(h + at, "Lavf", 4) || !memcmp(h + at, "Lavc", 4))) {
        const u8 *p = h + at + 21;
        int lead = (p[0] << 4) | (p[1] >> 4), tail = ((p[1] & 15) << 8) | p[2];
        // The decoder itself delays the output by 529 samples.
        if (tail >= 529) {
            *delay = lead + 529;
            *padding = tail - 529;
        }
    }
    return 1;
}

// A seek must recover both the bit reservoir and the synthesis filter
// state. Go back two full frames, then enough payload for the maximum
// backward reference. Very low bit rates may need more than ten frames.
static int mp3_preroll(Stream *s, int frame) {
    Mp3Stream *m = s->mp3;
    int start = max_i(0, frame - 2);
    int needed = m->samples == 1152 ? 511 : 255;
    int overhead = 6 + (m->samples == 1152 ? (s->channels == 1 ? 17 : 32) : (s->channels == 1 ? 9 : 17));
    while (start && needed > 0) {
        --start;
        needed -= max_i(0, (int)(s->offsets[start + 1] - s->offsets[start]) - overhead);
    }
    return start;
}
static int mp3_decode(Stream *s, int frame) {
    Mp3Stream *m = s->mp3;
    if (frame < 0 || frame >= m->count) return BAD_MP3;
    if (frame < m->next || frame > m->next + 2) {
        mp3dec_init(&m->decoder);
        m->next = mp3_preroll(s, frame);
    }
    int slot = m->oldest;
    while (m->next <= frame) {
        u32 pos = s->offsets[m->next], bytes = s->offsets[m->next + 1] - pos;
        const u8 *h = audio_window(s, pos, bytes);
        if (!h) return READ_FAILED;
        if (!hdr_valid(h) || HDR_GET_LAYER(h) != 1 || HDR_IS_FREE_FORMAT(h) ||
            hdr_frame_bytes(h, 0) + hdr_padding(h) != (int)bytes || hdr_sample_rate_hz(h) != s->source_rate ||
            (HDR_IS_MONO(h) ? 1u : 2u) != s->channels)
            return BAD_MP3;
        mp3dec_frame_info_t info = {0};
        int n = mp3dec_decode_frame(&m->decoder, h, bytes, m->decoded[slot], &info);
        // Missing reservoir data at the beginning of preroll is normal.
        // Never expose a partial frame or bytes from a previous occupant.
        if (info.frame_offset || info.frame_bytes != (int)bytes || (m->next == frame && n != m->samples))
            return BAD_MP3;
        ++m->next;
    }
    m->frame[slot] = frame;
    m->current = slot;
    m->oldest = (slot + 1) % MP3_SLOTS;
    return 0;
}

static int mp3_header(Stream *s) {
    u32 end = s->source.size;
    if (end < 10 || end > 16u * 1024 * 1024) return 0;
    Mp3Stream *m = s->mp3;
    mp3dec_init(&m->decoder);
    m->skip = m->count = m->current = m->oldest = m->next = 0;
    for (int i = 0; i < MP3_SLOTS; i++)
        m->frame[i] = -1;
    // Ignore ID3v2 (one leading tag) and ID3v1 (one trailing tag).
    const u8 *tag = audio_window(s, 0, 10);
    if (!tag) return 0;
    u32 pos = 0;
    if (!memcmp(tag, "ID3", 3)) {
        if (tag[3] < 2 || tag[3] > 4 || tag[4] == 255 || ((tag[6] | tag[7] | tag[8] | tag[9]) & 128))
            return 0;
        pos = 10 + (tag[6] << 21) + (tag[7] << 14) + (tag[8] << 7) + tag[9];
        if (tag[3] == 4 && (tag[5] & 16)) pos += 10;
    }
    u32 declared = 0;
    int padding = 0, first = 1;
    while (pos < end) {
        if (end - pos < 4 || m->count >= COUNT(s->offsets) - 1) return 0;
        const u8 *h = audio_window(s, pos, 4);
        if (!h) return 0;
        // Check the ID3v1 signature only at a frame boundary. It can
        // also occur by chance inside the payload of the final frame.
        if (end - pos == 128 && !memcmp(h, "TAG", 3)) break;
        if (!hdr_valid(h) || HDR_GET_LAYER(h) != 1 || HDR_IS_FREE_FORMAT(h)) return 0;
        u32 bytes = hdr_frame_bytes(h, 0) + hdr_padding(h);
        if (bytes < (u32)mp3_prefix(h) || bytes > end - pos) return 0;
        u32 channels = HDR_IS_MONO(h) ? 1 : 2;
        if (first) {
            first = 0;
            s->source_rate = hdr_sample_rate_hz(h);
            s->channels = channels;
            m->samples = hdr_frame_samples(h);
            h = audio_window(s, pos, bytes);
            if (!h) return 0;
            int xing = mp3_xing(h, bytes, &declared, &m->skip, &padding);
            if (xing < 0) return 0;
            if (xing) {
                pos += bytes;
                continue;
            }
        }
        if (s->source_rate != hdr_sample_rate_hz(h) || s->channels != channels) return 0;
        s->offsets[m->count++] = pos;
        pos += bytes;
    }
    if (!m->count || (declared && declared != (u32)m->count)) return 0;
    s->offsets[m->count] = pos;
    int audible = m->samples * m->count - m->skip - padding;
    if (audible <= 0 || (u32)audible > s->source_rate * MEDIA_SECONDS) return 0;
    u32 samples = ((u64)audible * 48000 + s->source_rate - 1) / s->source_rate;
    s->byte_width = 2;
    s->source_bytes = audible * s->channels * 2;
    s->clip = (Clip){.bytes = s->source.size, .fps = 24, .samples = samples, .duration = (samples + 47) / 48};
    return mp3_decode(s, m->skip / m->samples) == 0;
}
static u32 mp3_sample(Player *p, u32 t) {
    Stream *s = p->stream;
    Mp3Stream *m = s->mp3;
    t += m->skip;
    int frame = t / m->samples;
    if (m->frame[m->current] != frame) {
        int i = 0;
        while (i < MP3_SLOTS && m->frame[i] != frame)
            ++i;
        if (i < MP3_SLOTS)
            m->current = i;
        else {
            int error = mp3_decode(s, frame);
            if (error) {
                stream_error(p, error);
                return 0;
            }
        }
    }
    const short *pcm = m->decoded[m->current] + (t % m->samples) * s->channels;
    return (u16)pcm[0] | ((u32)(u16)pcm[s->channels - 1] << 16);
}
