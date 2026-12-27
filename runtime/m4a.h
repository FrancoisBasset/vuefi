#pragma once
#include "isom.h"
// MPEG-4 descriptor lengths occupy one to four base-128 bytes. Bound
// every nested descriptor to the exact parent rather than the file.
static int iso_descriptor(IsoMovie *m, IsoBox parent, int tag, IsoBox *out) {
    const u8 *p = iso_part(m, parent, 0, 1);
    if (!p || *p != tag) return 0;
    u32 n = 0;
    for (int i = 1; i <= 4; i++) {
        p = iso_part(m, parent, i, 1);
        if (!p) return 0;
        n = (n << 7) | (*p & 127);
        if (!(*p & 128)) {
            u64 start = parent.start + i + 1;
            if (n > parent.end - start) return 0;
            *out = (IsoBox){start, start + n};
            return 1;
        }
    }
    return 0;
}
static int iso_decoder(IsoMovie *m, IsoBox esds, IsoBox *decoder) {
    IsoBox es;
    const u8 *p = iso_part(m, esds, 0, 4);
    if (!p || iso_u32(p)) return 0;
    esds.start += 4;
    if (!iso_descriptor(m, esds, 3, &es)) return 0;
    p = iso_part(m, es, 0, 3);
    if (!p || (p[2] & 0xe0)) return 0;
    es.start += 3;
    return iso_descriptor(m, es, 4, decoder);
}
static int aac_description(IsoMovie *m, IsoTrack *t, u32 *frequency, u32 *channels) {
    if (!iso_is(t->codec, "mp4a")) return 0;
    IsoBox sample = t->desc, esds, decoder, config;
    const u8 *p = iso_part(m, sample, 0, 28);
    if (!p) return 0;
    // QuickTime version 1 wraps ESDS in a wave box and adds 16 bytes.
    u32 version = iso_u16(p + 8);
    if (version > 1 || iso_length(sample) < 28 + 16 * version) return 0;
    sample.start += 28 + 16 * version;
    if (!iso_find(m, sample, "esds", &esds, 1)) return 0;
    if (!esds.start) {
        IsoBox wave;
        if (!iso_find(m, sample, "wave", &wave, 0) || !iso_find(m, wave, "esds", &esds, 0)) return 0;
    }
    if (!iso_decoder(m, esds, &decoder)) return 0;
    p = iso_part(m, decoder, 0, 13);
    if (!p || (p[0] != 64 && p[0] != 103) || p[1] != 0x15) return 0;
    decoder.start += 13;
    if (!iso_descriptor(m, decoder, 5, &config)) return 0;
    u64 n = iso_length(config);
    if (n != 2 && n != 5) return 0;
    p = iso_part(m, config, 0, n);
    if (!p || (p[0] >> 3) != 2 || (p[1] & 7)) return 0;
    // Optional explicit 'SBR not present' sync extension.
    if (n == 5 && (p[2] != 0x56 || p[3] != 0xe5 || p[4] != 0)) return 0;
    *frequency = ((p[0] & 7) << 1) | (p[1] >> 7);
    *channels = (p[1] >> 3) & 15;
    return *frequency < COUNT(aac_rates) && aac_rates[*frequency] == t->scale &&
           (*channels == 1 || *channels == 2);
}
static u32 aac_length(IsoMovie *m, IsoTrack *t) {
    u32 n = iso_entries(m, t->times, 8), count = 0, duration = 0;
    if (!n || n > t->count) return 0;
    for (u32 j = 0; j < n; j++) {
        const u8 *p = iso_part(m, t->times, 8 + 8 * j, 8);
        if (!p) return 0;
        u32 run = iso_u32(p), step = iso_u32(p + 4);
        if (!run || run > t->count - count || !step || step > AAC_FRAMES) return 0;
        if (step < AAC_FRAMES && (run != 1 || j + 1 != n)) return 0;
        count += run;
        duration += run * step;
    }
    if (count != t->count || t->skip >= duration) return 0;
    duration -= t->skip;
    if (t->duration) {
        // A movie timescale coarser than the sound can round the final
        // time up to the next tick. Never play encoder padding past stts.
        u32 tolerance = (t->scale + m->scale - 1) / m->scale;
        if (t->duration > duration + tolerance) return 0;
        if (t->duration < duration) duration = t->duration;
    }
    return duration;
}
enum { ISO_AAC_LIMIT = MOVIE_SECONDS * 96000 / AAC_FRAMES + 2 };
static int iso_aac_packet(Stream *s, u32 id, u64 start, u32 size) {
    if (id >= ISO_AAC_LIMIT || size > 8191) return 0;
    s->aac->offsets[id] = start;
    s->aac->sizes[id] = (u16)size;
    return 1;
}
static int iso_aac_track(IsoMovie *m) {
    IsoTrack t = {0};
    int found = iso_track(m, &t, "soun", ISO_AAC_LIMIT);
    if (found != 1) return found;
    u32 frequency, channels;
    if (!aac_description(m, &t, &frequency, &channels)) return 0;
    u32 frames = aac_length(m, &t);
    if (!frames || !aac_index(m->stream, t.count) || !iso_index(m, &t, iso_aac_packet)) return 0;
    Stream *s = m->stream;
    s->aac->count = t.count;
    return aac_configure(s, frequency, channels, frames, t.skip, t.lead);
}
static int m4a_header(Stream *s) {
    IsoMovie m = {0};
    return iso_movie(&m, s) && iso_aac_track(&m) == 1;
}
