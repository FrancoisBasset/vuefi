#pragma once
// Direct reading of an Ogg Vorbis file selected at runtime. The file stays
// compressed. The decoder owns one fixed arena and a rolling PCM cache.
#include "codec.h"
#include "trig.h"
#define VUEFI_VORBIS 1
#define STB_VORBIS_NO_STDIO
#define STB_VORBIS_NO_PUSHDATA_API
#define STB_VORBIS_NO_INTEGER_CONVERSION
#define STB_VORBIS_NO_COMMENTS
#define STB_VORBIS_MAX_CHANNELS 2
#pragma push_macro("USE_MEMORY")
#undef USE_MEMORY
#define get_bits stb_vorbis_bits
#define Mode VorbisMode
#define Mapping VorbisMapping
#include "vendor/stb_vorbis.c"
#undef Mapping
#undef Mode
#undef get_bits
#pragma pop_macro("USE_MEMORY")
#undef malloc
#undef free
#undef alloca
#undef assert
#undef sin
#undef cos
#undef ldexp
#undef qsort
#undef abs
#undef TRUE
#undef FALSE
#undef CHECK
#ifndef _MSC_VER
#undef __forceinline
#endif

#define OGG_MAX_BYTES (16u * 1024 * 1024)
#define OGG_CHUNK 2048
#define OGG_SLOTS 64
typedef struct VorbisStream {
    const u8 *input;
    stb_vorbis *decoder;
    u32 frames, next, first[OGG_SLOTS], here, oldest;
    float decoded[2 * OGG_CHUNK];
    u32 pairs[OGG_SLOTS][OGG_CHUNK];
    u64 arena[2 * 1024 * 1024 / sizeof(u64)];
} VorbisStream;
#ifndef PREVIEW
_Static_assert(_Alignof(Stream) >= _Alignof(VorbisStream), "Vorbis storage follows Stream");
#endif

static u32 ogg_word(const u8 *p) {
    return p[0] | (p[1] << 8) | (p[2] << 16) | ((u32)p[3] << 24);
}
// Validate one complete logical stream before handing packets to the
// decoder. In particular do not guess a duration from an incomplete file,
// accept broken lacing or join the timestamps of two concatenated tracks.
static u32 ogg_pages(const u8 *data, u32 size) {
    if (size < 58 || size > OGG_MAX_BYTES || data[26] != 1 || data[27] != 30 ||
        memcmp(data + 28, "\001vorbis", 7) || ogg_word(data + 35) != 0 || !data[39] || data[39] > 2)
        return 0;
    u32 rate = ogg_word(data + 40);
    if (rate < 8000 || rate > 96000) return 0;
    u32 serial = ogg_word(data + 14), pos = 0, sequence = 0, frames = 0;
    int continuation = 0, finished = 0;
    crc32_init();
    while (pos < size) {
        const u8 *p = data + pos;
        if (size - pos < 27 || memcmp(p, "OggS", 4) || p[4] || finished || !p[26] ||
            (p[5] & ~4u) != (continuation | (sequence ? 0 : 2)) || ogg_word(p + 14) != serial ||
            ogg_word(p + 18) != sequence)
            return 0;
        u32 n = 27 + p[26];
        if (n > size - pos) return 0;
        for (u32 j = 0; j < p[26]; j++)
            n += p[27 + j];
        if (n > size - pos) return 0;
        u32 crc = 0;
        for (u32 j = 0; j < n; j++)
            crc = crc32_update(crc, j >= 22 && j < 26 ? 0 : p[j]);
        if (crc != ogg_word(p + 22)) return 0;
        continuation = p[26 + p[26]] == 255;
        finished = p[5] & 4;
        u32 lo = ogg_word(p + 6), hi = ogg_word(p + 10);
        if (hi != 0xffffffffu || lo != 0xffffffffu) {
            if (hi || lo < frames || lo > rate * MEDIA_SECONDS) return 0;
            frames = lo;
        } else if (finished)
            return 0;
        sequence++;
        pos += n;
    }
    return finished && !continuation ? frames : 0;
}
static int vorbis_header(Stream *s) {
    VorbisStream *m = s->vorbis;
    u32 frames = ogg_pages(m->input, s->source.size);
    if (!frames) return 0;
    stb_vorbis_alloc arena = {(char *)m->arena, sizeof(m->arena)};
    int err;
    m->decoder = stb_vorbis_open_memory(m->input, s->source.size, &err, &arena);
    if (!m->decoder || stb_vorbis_stream_length_in_samples(m->decoder) != frames) return 0;
    stb_vorbis_info info = stb_vorbis_get_info(m->decoder);
    if (info.channels != m->input[39] || info.sample_rate != ogg_word(m->input + 40)) return 0;
    s->channels = info.channels;
    s->byte_width = 2;
    s->source_rate = info.sample_rate;
    s->source_bytes = frames * s->channels * 2;
    m->frames = frames;
    m->here = m->oldest = m->next = 0;
    memset(m->first, 255, sizeof(m->first));
    u32 samples = ((u64)frames * 48000 + s->source_rate - 1) / s->source_rate;
    s->clip = (Clip){.bytes = s->source.size, .fps = 24, .samples = samples, .duration = (samples + 47) / 48};
    return 1;
}

// A 320 ms queue at 4x and 96 kHz spans 122880 input frames. Keep the
// waveform meter and the tail of that queue hot even across a loop seam.
static int vorbis_fill(VorbisStream *m, u32 start, int channels) {
    for (int i = 0; i < OGG_SLOTS; i++)
        if (m->first[i] == start) {
            m->here = i;
            return 1;
        }
    if (m->next != start && !stb_vorbis_seek(m->decoder, start)) return 0;
    int count = min_i(OGG_CHUNK, m->frames - start);
    int got = stb_vorbis_get_samples_float_interleaved(m->decoder, channels, m->decoded, count * channels);
    if (got != count || stb_vorbis_get_error(m->decoder)) return 0;
    m->here = m->oldest;
    m->oldest = (m->oldest + 1) % OGG_SLOTS;
    m->next = start + count;
    m->first[m->here] = start;
    for (int i = 0; i < count; i++) {
        const float *pcm = m->decoded + i * channels;
        u32 l = pcm_float_sample((const u8 *)pcm, 4);
        u32 r = channels == 2 ? pcm_float_sample((const u8 *)(pcm + 1), 4) : l;
        m->pairs[m->here][i] = l | (r << 16);
    }
    return 1;
}
static u32 vorbis_sample(Player *p, u32 t) {
    VorbisStream *m = p->stream->vorbis;
    u32 start = t & ~(OGG_CHUNK - 1u);
    if (m->first[m->here] != start && !vorbis_fill(m, start, p->stream->channels)) {
        stream_error(p, BAD_OGG);
        return 0;
    }
    return m->pairs[m->here][t - start];
}
