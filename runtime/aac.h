#pragma once
// Each AAC-LC access unit produces exactly 1024 samples per channel.
// The decoder and its overlap history belong to one open file. It never
// allocates or reads beyond the length-delimited packet handed to it.
#define MAAC_IMPLEMENTATION
#define MAAC_PUBLIC static
#define MAAC_PRIVATE static
#define MAAC_NO_STDMATH
#define MAAC_NO_STDSTRING
#define MAAC_COMPACT_CODEBOOKS
#include "vendor/maac.h"

enum { AAC_FRAMES = 1024, AAC_PACKETS = (MEDIA_SECONDS * 96000 / AAC_FRAMES) + 1, AAC_CACHE = 128 };
static const u32 aac_rates[] = {96000, 88200, 64000, 48000, 44100, 32000, 24000,
                                22050, 16000, 12000, 11025, 8000,  7350};
typedef struct AacStream {
    maac_raw decoder;
    maac_channel channels[2];
    u64 *offsets;
    u16 *sizes;
    u32 count, next, frequency, skip, lead;
    u32 samples[AAC_CACHE][AAC_FRAMES];
    u32 index[AAC_CACHE], current, oldest;
} AacStream;
_Static_assert(_Alignof(Stream) >= _Alignof(AacStream), "AAC storage follows Stream");

static int aac_index(Stream *s, u32 count) {
    AacStream *a = s->aac;
    a->offsets = track_index(s, 1, count * (sizeof(u64) + sizeof(u16)));
    if (!a->offsets) return 0;
    a->sizes = (u16 *)(a->offsets + count);
    return 1;
}
static void aac_reset(AacStream *a) {
    maac_raw_init(&a->decoder);
    a->decoder.sf_index = (u8)a->frequency;
    for (int k = 0; k < 2; k++)
        maac_channel_init(&a->channels[k]);
}
static int aac_packet(Stream *s, u32 id) {
    AacStream *a = s->aac;
    if (id >= a->count) return 0;
    maac_bitreader bits;
    maac_bitreader_init(&bits);
    bits.len = a->sizes[id];
    bits.data = audio_window(s, a->offsets[id], bits.len);
    if (!bits.data) return 0;
    maac_raw *d = &a->decoder;
    maac_channel *ch = a->channels;
    int seen = 0;
    for (int k = 0; k < 32; k++) {
        if (maac_raw_sync(d, &bits) != MAAC_OK) return 0;
        switch (d->ele_id) {
        case MAAC_RAW_DATA_BLOCK_ID_SCE:
            if (seen || s->channels != 1 || maac_raw_decode_sce(d, &bits, ch) != MAAC_OK) return 0;
            seen = 1;
            break;
        case MAAC_RAW_DATA_BLOCK_ID_CPE:
            if (seen || s->channels != 2 || maac_raw_decode_cpe(d, &bits, ch, ch + 1) != MAAC_OK) return 0;
            seen = 1;
            break;
        case MAAC_RAW_DATA_BLOCK_ID_FIL:
            // No SBR or parametric stereo in this LC-only reader.
            if (d->ele.fil.extension_type == MAAC_FIL_EXT_SBR_DATA ||
                d->ele.fil.extension_type == MAAC_FIL_EXT_SBR_DATA_CRC ||
                maac_raw_decode_fil(d, &bits) != MAAC_OK)
                return 0;
            break;
        case MAAC_RAW_DATA_BLOCK_ID_END:
            return seen && bits.pos == bits.len && !bits.bits && ch[0].n_samples == AAC_FRAMES &&
                   (s->channels == 1 || ch[1].n_samples == AAC_FRAMES);
        default:
            return 0;
        }
    }
    return 0;
}
static u32 aac_value(float x) {
    if (!(x == x)) return 0;
    if (x >= 32767.0f) return 32767;
    if (x <= -32768.0f) return 32768;
    return (u16)(int)(x + (x < 0 ? -0.5f : 0.5f));
}
static int aac_get(Stream *s, u32 id) {
    AacStream *a = s->aac;
    for (int i = 0; i < AAC_CACHE; i++)
        if (a->index[i] == id) {
            a->current = i;
            return 1;
        }
    // A seek needs the preceding transform's tail and window type.
    // Pre-roll one packet into fresh channels, then cache the target.
    if (a->next != id) {
        aac_reset(a);
        if (id && !aac_packet(s, id - 1)) return 0;
    }
    if (!aac_packet(s, id)) return 0;
    a->next = id + 1;
    a->current = a->oldest;
    a->oldest = (a->oldest + 1) % AAC_CACHE;
    a->index[a->current] = id;
    for (int i = 0; i < AAC_FRAMES; i++) {
        u32 l = aac_value(a->channels[0].samples[i]);
        u32 r = s->channels == 1 ? l : aac_value(a->channels[1].samples[i]);
        a->samples[a->current][i] = l | (r << 16);
    }
    return 1;
}
static int aac_configure(Stream *s, u32 frequency, u32 channels, u32 frames, u32 skip, u32 lead) {
    AacStream *a = s->aac;
    if (frequency >= COUNT(aac_rates) || !channels || channels > 2 || !frames ||
        skip > a->count * AAC_FRAMES || frames > a->count * AAC_FRAMES - skip ||
        (u64)frames + lead > (u64)aac_rates[frequency] * MOVIE_SECONDS)
        return 0;
    s->channels = channels;
    s->byte_width = 2;
    s->source_rate = aac_rates[frequency];
    a->lead = lead;
    frames += lead;
    s->source_bytes = (u64)frames * channels * 2;
    a->frequency = frequency;
    a->next = a->oldest = a->current = 0;
    a->skip = skip;
    aac_reset(a);
    memset(a->index, 255, sizeof(a->index));
    u32 samples = ((u64)frames * 48000 + s->source_rate - 1) / s->source_rate;
    s->clip = (Clip){.bytes = s->source.size, .fps = 24, .samples = samples, .duration = (samples + 47) / 48};
    return aac_get(s, skip / AAC_FRAMES);
}
static int aac_header(Stream *s) {
    // ADTS with a single raw data block and no CRC, fixed configuration.
    AacStream *a = s->aac;
    u32 end = s->source.size, frequency = 0, channels = 0;
    if (end < 10 || end > 16u * 1024 * 1024 || !aac_index(s, AAC_PACKETS)) return 0;
    a->count = 0;
    u32 pos = id3_start(s);
    while (pos < end) {
        const u8 *h = audio_window(s, pos, 7);
        if (!h) return 0;
        if (end - pos == 128 && !memcmp(h, "TAG", 3)) break;
        if (a->count >= AAC_PACKETS || h[0] != 255 || (h[1] & 0xf7) != 0xf1 || h[2] >> 6 != 1 || (h[6] & 3))
            return 0;
        u32 sf = (h[2] >> 2) & 15, ch = ((h[2] & 1) << 2) | (h[3] >> 6);
        if (sf >= COUNT(aac_rates) || !ch || ch > 2 || (a->count && (frequency != sf || channels != ch)))
            return 0;
        frequency = sf;
        channels = ch;
        u32 bytes = ((u32)(h[3] & 3) << 11) | (h[4] << 3) | (h[5] >> 5);
        if (bytes <= 7 || bytes > end - pos) return 0;
        a->offsets[a->count] = pos + 7;
        a->sizes[a->count++] = (u16)(bytes - 7);
        pos += bytes;
    }
    return a->count && a->count * AAC_FRAMES <= aac_rates[frequency] * MEDIA_SECONDS &&
           aac_configure(s, frequency, channels, a->count * AAC_FRAMES, 0, 0);
}
static u32 aac_sample(Player *p, u32 t) {
    AacStream *a = p->stream->aac;
    if (t < a->lead) return 0;
    t = t - a->lead + a->skip;
    u32 id = t / AAC_FRAMES;
    if (a->index[a->current] != id && !aac_get(p->stream, id)) {
        stream_error(p, BAD_AAC);
        return 0;
    }
    return a->samples[a->current][t % AAC_FRAMES];
}
