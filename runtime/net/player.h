#pragma once
// A seek can jump across a large media-data box. Request only the frame
// group and the first audio packets at the new playhead, not the gap.
static int prime_sound(Player *p) {
    Stream *s = p->stream;
    if (!p->clip->samples || p->phase >= (long long)p->clip->samples * 100) return 1;
    u64 at = (u64)p->phase * s->source_rate / MEDIA_TICKS_SECOND;
#if USE_AAC
    if (s->aac) {
        AacStream *a = s->aac;
        if (at < a->lead) return 1;
        u32 id = (at - a->lead + a->skip) / AAC_FRAMES;
        if (id >= a->count) return 1;
        if ((p->seeking || p->buffering) && id &&
            !remote_read(p->remote, a->offsets[id - 1], a->sizes[id - 1], 0))
            return 0;
        if (!remote_read(p->remote, a->offsets[id], a->sizes[id], 0)) return 0;
        if (p->playing && !p->video) remote_hint(p->remote, a->offsets[id]);
        return 1;
    }
#endif
    // Ogg, MP3 and AVI already scanned the whole input at open time.
#if USE_VORBIS
    if (s->vorbis) return 1;
#endif
#if USE_MP3
    if (s->mp3) return 1;
#endif
#if USE_AVI
    if (s->avi) return 1;
#endif
    u64 offset = at * s->channels * s->byte_width;
    if (offset >= s->source_bytes) return 1;
    u64 available = s->source_bytes - offset;
    u32 count = available > 65536 ? 65536 : (u32)available;
    offset += s->base;
    if (!remote_read(p->remote, offset, count, 0)) return 0;
    if (p->playing) remote_hint(p->remote, offset);
    return 1;
}
static void online_player(Player *p) {
    if (!p->online || p->defer || p->error > NO_AUDIO) return;
    if (!p->remote) {
        p->remote = remote_acquire(p->file);
        media_buffer(p, 1);
    }
    if (remote_error(p->remote)) {
        stream_error(p, NETWORK_READ);
        return;
    }
    u64 received = remote_metric(p->remote, 0);
    if (received != p->received) {
        p->received = received;
        media_event(p, EV_PROGRESS);
    }
    if (remote_waiting(p->remote)) {
        media_buffer(p, 1);
        return;
    }
    if (p->loading) {
        // A missing metadata page retries the bounded parser at the next
        // network completion. A cyclic or oversized index fails explicitly.
        if (++p->opening > 128) {
            stream_error(p, INDEX_LIMIT);
            return;
        }
        const Clip *c = stream_open(p, p->file, p->video);
        if (!p->stream) return;
        p->loading = 0;
        p->clip = c;
        p->duration = c->duration;
        p->period = media_period(p);
        media_position(p, p->resume_ms);
        p->started = p->ms > 0;
        if (p->video) p->bounds = (Image){c->width, c->height, 0};
        ++audio_revision;
        media_event(p, EV_LOADEDMETADATA);
        if (p->resume) media_command(p, MEDIA_PLAY, 0);
#if USE_CAPTIONS
        caption_update(p);
#endif
    }
    if (!p->stream) return;
    if (p->online == 2 && !p->started && !p->loaded) {
        p->buffering = 0;
        return;
    }
    if (!prime_sound(p)) {
        media_buffer(p, 1);
        return;
    }
#if USE_VIDEO
    if (p->video && p->clip->frames) {
        int frame = media_frame(p);
        if (p->buffering || p->seeking || !p->loaded) {
            if (!read_frame(p, frame)) {
                stream_error(p, READ_FAILED);
                return;
            }
        }
        if (p->playing) {
#if USE_MOVIE
            if (p->stream->movie)
                remote_hint(p->remote, p->stream->movie->offsets[frame]);
            else
#endif
                remote_hint(p->remote, p->stream->base + (p->clip->offsets[frame] & ~1u));
        }
    }
#endif
    // A cached seek or metadata-only preload can finish without a stall.
    if (!p->buffering && !p->loaded) p->buffering = 1;
    media_buffer(p, 0);
    if (p->seeking) {
        p->seeking = 0;
        media_event(p, EV_SEEKED);
    }
}
