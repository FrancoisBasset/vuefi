#pragma once
// Seek over a non-fragmented ISO base media file. Box boundaries use
// half-open intervals in the original file. Never keep a pointer into
// the shared I/O window across a second read.
typedef struct {
    u64 start, end;
} IsoBox;
typedef struct {
    Stream *stream;
    IsoBox data[32], tracks[16];
    int data_count, track_count;
    u32 examined, scale;
} IsoMovie;
typedef struct {
    IsoBox desc, sizes, times, chunks, offsets, sync, track;
    u32 codec, scale, count, unit, chunk_count, map_count, offset_width;
    u64 duration;
    u32 skip, lead;
} IsoTrack;
static u32 iso_u32(const u8 *p) {
    return (u32)p[0] << 24 | (u32)p[1] << 16 | (u32)p[2] << 8 | p[3];
}
static u32 iso_u16(const u8 *p) {
    return (p[0] << 8) | p[1];
}
static int iso_is(u32 type, const char *name) {
    return type == iso_u32((const u8 *)name);
}
static u64 iso_length(IsoBox box) {
    return box.end - box.start;
}
static const u8 *iso_part(IsoMovie *m, IsoBox box, u32 offset, u32 size) {
    if (offset > iso_length(box) || size > iso_length(box) - offset) return 0;
    return audio_window(m->stream, box.start + offset, size);
}
static int iso_next(IsoMovie *m, IsoBox *parent, u32 *type, IsoBox *box) {
    if (++m->examined > 4096) return 0;
    const u8 *h = iso_part(m, *parent, 0, 8);
    if (!h) return 0;
    u64 n = iso_u32(h), prefix = 8;
    *type = iso_u32(h + 4);
    if (!n) n = iso_length(*parent);
    if (n == 1) {
        h = iso_part(m, *parent, 8, 8);
        if (!h) return 0;
        n = ((u64)iso_u32(h) << 32) | iso_u32(h + 4);
        prefix = 16;
    }
    if (n < prefix || n > iso_length(*parent)) return 0;
    box->start = parent->start + prefix;
    box->end = parent->start + n;
    parent->start = box->end;
    return 1;
}
static int iso_find(IsoMovie *m, IsoBox parent, const char *name, IsoBox *out, int optional) {
    *out = (IsoBox){0};
    while (iso_length(parent)) {
        IsoBox b;
        u32 type;
        if (!iso_next(m, &parent, &type, &b)) return 0;
        if (iso_is(type, name)) {
            if (out->start) return 0;
            *out = b;
        }
    }
    return out->start || optional;
}
static u32 iso_clock(IsoMovie *m, IsoBox b) {
    const u8 *p = iso_part(m, b, 0, 4);
    if (!p || p[0] > 1) return 0;
    p = iso_part(m, b, p[0] ? 20 : 12, 4);
    if (!p) return 0;
    u32 scale = iso_u32(p);
    return scale <= 1000000000 ? scale : 0;
}
static int iso_movie(IsoMovie *m, Stream *s) {
    if (s->source.size > (128ULL << 30)) return 0;
    m->stream = s;
    IsoBox f = {0, s->source.size};
    while (iso_length(f)) {
        IsoBox box;
        u32 type;
        if (!iso_next(m, &f, &type, &box)) return 0;
        if (iso_is(type, "moof")) return 0;
        if (iso_is(type, "mdat")) {
            if (m->data_count == COUNT(m->data)) return 0;
            m->data[m->data_count++] = box;
        } else if (iso_is(type, "moov")) {
            if (m->scale) return 0;
            while (iso_length(box)) {
                IsoBox sub;
                if (!iso_next(m, &box, &type, &sub)) return 0;
                if (iso_is(type, "mvex")) return 0;
                if (iso_is(type, "mvhd")) {
                    if (m->scale || !(m->scale = iso_clock(m, sub))) return 0;
                } else if (iso_is(type, "trak")) {
                    if (m->track_count == COUNT(m->tracks)) return 0;
                    m->tracks[m->track_count++] = sub;
                }
            }
            if (!m->scale) return 0;
        }
    }
    return m->scale && m->data_count && m->track_count;
}
// The optional edit list can delay a track and trim its encoder priming
// and padding. Only one continuous edit at normal speed is meaningful here.
static int iso_edits(IsoMovie *m, IsoTrack *t, IsoBox track) {
    IsoBox edits, list;
    if (!iso_find(m, track, "edts", &edits, 1)) return 0;
    if (!edits.start) return 1;
    if (!iso_find(m, edits, "elst", &list, 0)) return 0;
    const u8 *p = iso_part(m, list, 0, 8);
    if (!p || p[0] > 1) return 0;
    u32 n = iso_u32(p + 4), width = p[0] ? 8 : 4, size = 2 * width + 4;
    if (n > 2 || iso_length(list) != 8 + n * size) return 0;
    for (u32 i = 0; i < n; i++) {
        p = iso_part(m, list, 8 + i * size, size);
        if (!p || iso_u32(p + 2 * width) != 65536) return 0;
        u64 length = iso_u32(p + width - 4);
        u32 start = iso_u32(p + 2 * width - 4);
        if (width == 8) {
            length |= (u64)iso_u32(p) << 32;
            if (iso_u32(p + width) != (start == 0xffffffffu ? 0xffffffffu : 0)) return 0;
        }
        if (length > (u64)MOVIE_SECONDS * m->scale) return 0;
        u64 duration =
            length / m->scale * t->scale + (length % m->scale * t->scale + m->scale / 2) / m->scale;
        if (n == 2 && i == 0) {
            if (duration > 0x7fffffffu) return 0;
            if (start != 0xffffffffu) return 0;
            t->lead = (u32)duration;
        } else {
            if (start > 0x7fffffffu || !duration) return 0;
            t->skip = start;
            t->duration = duration;
        }
    }
    return 1;
}
static int iso_local(IsoMovie *m, IsoBox minf) {
    IsoBox dinf, dref, ref;
    if (!iso_find(m, minf, "dinf", &dinf, 0) || !iso_find(m, dinf, "dref", &dref, 0)) return 0;
    const u8 *p = iso_part(m, dref, 0, 8);
    if (!p || iso_u32(p) || iso_u32(p + 4) != 1) return 0;
    dref.start += 8;
    u32 type;
    if (!iso_next(m, &dref, &type, &ref) || iso_length(dref) || !iso_is(type, "url ")) return 0;
    p = iso_part(m, ref, 0, 4);
    return p && iso_u32(p) == 1 && iso_length(ref) == 4;
}
static u32 iso_entries(IsoMovie *m, IsoBox box, u32 width) {
    const u8 *p = iso_part(m, box, 0, 8);
    if (!p || iso_u32(p)) return 0;
    u32 count = iso_u32(p + 4);
    return 8 + (u64)count * width == iso_length(box) ? count : 0;
}
static int iso_table(IsoMovie *m, IsoTrack *t, IsoBox stbl, u32 max) {
    IsoBox stsd, co64, ctts;
    if (!iso_find(m, stbl, "stsd", &stsd, 0) || !iso_find(m, stbl, "stts", &t->times, 0) ||
        !iso_find(m, stbl, "stsz", &t->sizes, 0) || !iso_find(m, stbl, "stsc", &t->chunks, 0) ||
        !iso_find(m, stbl, "stco", &t->offsets, 1) || !iso_find(m, stbl, "co64", &co64, 1) ||
        !iso_find(m, stbl, "ctts", &ctts, 1) || ctts.start || !iso_find(m, stbl, "stss", &t->sync, 1))
        return 0;
    if ((!t->offsets.start) == (!co64.start)) return 0;
    if (co64.start) t->offsets = co64;
    t->offset_width = co64.start ? 8 : 4;
    const u8 *p = iso_part(m, stsd, 0, 8);
    if (!p || iso_u32(p) || iso_u32(p + 4) != 1) return 0;
    stsd.start += 8;
    if (!iso_next(m, &stsd, &t->codec, &t->desc) || iso_length(stsd)) return 0;
    p = iso_part(m, t->desc, 0, 8);
    if (!p || iso_u16(p + 6) != 1) return 0;
    p = iso_part(m, t->sizes, 0, 12);
    if (!p || iso_u32(p)) return 0;
    t->unit = iso_u32(p + 4);
    t->count = iso_u32(p + 8);
    if (!t->count || t->count > max || iso_length(t->sizes) != 12 + (t->unit ? 0 : 4 * t->count)) return 0;
    t->chunk_count = iso_entries(m, t->offsets, t->offset_width);
    t->map_count = iso_entries(m, t->chunks, 12);
    return t->chunk_count && t->chunk_count <= t->count && t->map_count && t->map_count <= t->chunk_count;
}
static int iso_track(IsoMovie *m, IsoTrack *t, const char *handler, u32 max) {
    for (int k = 0; k < m->track_count; k++) {
        IsoBox track = m->tracks[k], mdia, mdhd, hdlr, minf, stbl;
        if (!iso_find(m, track, "mdia", &mdia, 0) || !iso_find(m, mdia, "hdlr", &hdlr, 0)) return 0;
        const u8 *p = iso_part(m, hdlr, 0, 12);
        if (!p) return 0;
        if (!iso_is(iso_u32(p + 8), handler)) continue;
        t->track = track;
        if (!iso_find(m, mdia, "mdhd", &mdhd, 0) || !(t->scale = iso_clock(m, mdhd)) ||
            !iso_find(m, mdia, "minf", &minf, 0) || !iso_local(m, minf) ||
            !iso_find(m, minf, "stbl", &stbl, 0) || !iso_edits(m, t, track) || !iso_table(m, t, stbl, max))
            return 0;
        return 1;
    }
    return -1;
}
static int iso_contains(IsoMovie *m, u64 begin, u64 end) {
    for (int k = 0; k < m->data_count; k++)
        if (begin >= m->data[k].start && end <= m->data[k].end) return 1;
    return 0;
}
// Expand the run-length encoded sample-to-chunk map once, then discard
// the metadata. Every packet must fit fully within a local mdat payload.
// Interleaved tracks regularly alternate between three distant metadata
// tables. Read each table sequentially even if their span exceeds the PCM
// cache. Indexing runs on the main thread, one track at a time.
typedef struct {
    u32 at, bytes;
    u8 data[16384];
} IsoPage;
static const u8 *iso_table_read(IsoMovie *m, IsoPage *page, IsoBox box, u32 offset, u32 bytes) {
    u64 size = iso_length(box);
    if (offset > size || bytes > size - offset) return 0;
    if (!page->bytes || offset < page->at || offset + bytes > page->at + page->bytes) {
        page->at = offset;
        page->bytes = size - offset < sizeof(page->data) ? size - offset : sizeof(page->data);
        if (bytes > page->bytes || !file_read(m->stream, box.start + offset, page->bytes, page->data))
            return 0;
    }
    return page->data + (offset - page->at);
}
typedef int (*IsoPacket)(Stream *, u32, u64, u32);
static int iso_index(IsoMovie *m, IsoTrack *t, IsoPacket emit) {
    static IsoPage chunks, offsets, sizes;
    chunks.bytes = offsets.bytes = sizes.bytes = 0;
    u32 next = 1, map = 0, per = 0, id = 0;
    u64 last = 0;
    for (u32 chunk = 1; chunk <= t->chunk_count; chunk++) {
        if (chunk == next) {
            const u8 *p = iso_table_read(m, &chunks, t->chunks, 8 + map * 12, 12);
            if (!p || iso_u32(p) != chunk || iso_u32(p + 8) != 1) return 0;
            per = iso_u32(p + 4);
            if (!per) return 0;
            if (++map < t->map_count) {
                p = iso_table_read(m, &chunks, t->chunks, 8 + map * 12, 4);
                if (!p) return 0;
                next = iso_u32(p);
                if (next <= chunk || next > t->chunk_count) return 0;
            }
        }
        if (per > t->count - id) return 0;
        const u8 *p =
            iso_table_read(m, &offsets, t->offsets, 8 + (chunk - 1) * t->offset_width, t->offset_width);
        if (!p) return 0;
        u64 at = iso_u32(p + t->offset_width - 4);
        if (t->offset_width == 8) at |= (u64)iso_u32(p) << 32;
        u64 base = at;
        if (at < last || at >= m->stream->source.size) return 0;
        for (u32 j = 0; j < per; j++) {
            u32 n = t->unit;
            if (!n) {
                p = iso_table_read(m, &sizes, t->sizes, 12 + id * 4, 4);
                if (!p) return 0;
                n = iso_u32(p);
            }
            if (!n || n > m->stream->source.size - at || !emit(m->stream, id, at, n)) return 0;
            at += n;
            id++;
        }
        if (!iso_contains(m, base, at)) return 0;
        last = at;
    }
    return id == t->count && map == t->map_count;
}
