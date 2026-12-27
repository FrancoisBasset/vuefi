#pragma once
// Only the compiler calls this export on a fresh instance, before any
// application code runs. Use the same stream reader as the EFI target.
#if HOST_PROBE && USE_MOVIE
// Only the host verifier exports these fields. Copy scalars before
// stream_close releases the decoder and both media indexes.
static u32 movie_fields[7];
__attribute__((export_name("movie_details"))) const u32 *movie_details(void) {
    return movie_fields;
}
static void remember_movie(const Player *p) {
    const Clip *c = p->clip;
    movie_fields[0] = c->width;
    movie_fields[1] = c->height;
    movie_fields[2] = c->frames;
    movie_fields[3] = c->duration;
    movie_fields[4] = p->stream->movie->config.start != 0;
    movie_fields[5] = c->samples ? p->stream->source_rate : 0;
    movie_fields[6] = c->samples ? p->stream->channels : 0;
}
#endif
static Text direct_check(const Clip *clip, const FilePolicy *policy, int video) {
    Player *p = players;
    *p = (Player){.source = clip, .policy = policy, .video = video};
    p->clip = stream_open(p, clip->path, video);
    if (p->stream) {
        p->period = media_period(p);
#if USE_VIDEO
        if (video) {
            cached_player = 0;
            if (!read_frame(p, 0) || !read_frame(p, p->clip->frames - 1)) {
#if USE_MOVIE
                p->error = p->stream->movie && p->stream->movie->config.start ? BAD_AVC : READ_FAILED;
#else
                p->error = READ_FAILED;
#endif
            }
            cached_player = 0;
        }
#endif
        if (!p->error && p->clip->samples) {
            Stream *s = p->stream;
            u32 count = s->source_bytes / (s->channels * s->byte_width);
            stream_sample(p, 0);
            if (!p->error && count > 1) stream_sample(p, count - 1);
        }
    }
#if HOST_PROBE && USE_MOVIE
    if (!p->error && p->stream && p->stream->movie && video) remember_movie(p);
#endif
    Text message = p->error ? media_error(p) : 0;
    stream_close(p);
    *p = (Player){0};
    return message;
}
