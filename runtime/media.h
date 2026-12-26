#pragma once
// Shared timeline. All durations exposed to the clock are integer milliseconds.
// Only the build host parses input containers, never the firmware.
#if USE_MEDIA
typedef struct {
    const u8 *data;
    u32 bytes;
    const u32 *offsets;
    int width, height, fps, frames, samples, duration;
} Clip;
typedef struct {
    int start, end;
    Text text;
} Cue;
typedef struct {
    const Clip *clip;
    const Image *poster;
    const Cue *cues;
    Image bounds;
    int visible, node, video, controls, autoplay, playing, ended, started;
    int loop, muted, volume, rate, ms, duration, fraction, fullscreen, error;
    int bound[5];
    u32 pending;
} Player;
static Player players[PLAYER_COUNT];
static Player *fullscreen;
static int audio_revision;
static u32 audio_clock;

enum {
    MEDIA_PLAY,
    MEDIA_PAUSE,
    MEDIA_STOP,
    MEDIA_TOGGLE,
    MEDIA_LOAD,
    MEDIA_SEEK,
    MEDIA_SEEK_MS,
    MEDIA_VOLUME,
    MEDIA_MUTE,
    MEDIA_LOOP,
    MEDIA_RATE,
    MEDIA_FULL,
    MEDIA_INLINE
};
static void media_event(Player *p, int kind) {
    p->pending |= 1u << kind;
}
static void media_command(Player *p, int command, int value) {
    if (!p->clip) return;
    if (command == MEDIA_TOGGLE) command = p->playing ? MEDIA_PAUSE : MEDIA_PLAY;
    switch (command) {
    case MEDIA_PLAY:
        if (p->playing) return;
        if (p->ended || p->ms >= p->duration) p->ms = 0;
        p->started = p->playing = 1;
        p->ended = 0;
        media_event(p, EV_PLAY);
        break;
    case MEDIA_PAUSE:
    case MEDIA_STOP:
    case MEDIA_LOAD:
        if (p->playing) media_event(p, EV_PAUSE);
        p->playing = 0;
        if (command != MEDIA_PAUSE) {
            p->started = p->ms = p->ended = p->fraction = 0;
            media_event(p, EV_TIMEUPDATE);
        }
        if (command == MEDIA_LOAD) media_event(p, EV_LOADEDMETADATA);
        break;
    case MEDIA_SEEK:
    case MEDIA_SEEK_MS:
        if (command == MEDIA_SEEK) value = 1000 * clamp(value, 0, 241);
        p->ms = clamp(value, 0, p->duration);
        p->fraction = 0;
        p->started = 1;
        p->ended = p->ms == p->duration;
        media_event(p, EV_SEEKING);
        media_event(p, EV_SEEKED);
        media_event(p, EV_TIMEUPDATE);
        break;
    case MEDIA_VOLUME:
        p->volume = clamp(value, 0, 100);
        media_event(p, EV_VOLUMECHANGE);
        break;
    case MEDIA_MUTE:
        p->muted = !!value;
        media_event(p, EV_VOLUMECHANGE);
        break;
    case MEDIA_LOOP:
        p->loop = !!value;
        break;
    case MEDIA_RATE:
        p->rate = clamp(value, 25, 400);
        media_event(p, EV_RATECHANGE);
        break;
    case MEDIA_FULL:
        if (p->video) {
            if (fullscreen) fullscreen->fullscreen = 0;
            fullscreen = p;
            p->fullscreen = 1;
        }
        return;
    case MEDIA_INLINE:
        p->fullscreen = 0;
        if (fullscreen == p) fullscreen = 0;
        return;
    }
    ++audio_revision;
}
static void media_begin(void) {
    for (int i = 0; i < PLAYER_COUNT; ++i)
        players[i].visible = 0;
}
static int media_step(int delta) {
    audio_clock += 48u * delta;
    int dirty = 0;
    for (int i = 0; i < PLAYER_COUNT; ++i) {
        Player *p = players + i;
        if (!p->playing || !p->visible) continue;
        int previous = p->ms;
        p->fraction += delta * p->rate;
        p->ms += p->fraction / 100;
        p->fraction %= 100;
        if (p->ms >= p->duration) {
            if (p->loop)
                p->ms %= p->duration;
            else {
                p->ms = p->duration;
                p->playing = 0;
                p->ended = 1;
                media_event(p, EV_ENDED);
            }
            dirty = 1;
        }
        if (p->ms / 250 != previous / 250 || p->ended) {
            media_event(p, EV_TIMEUPDATE);
            dirty = 1;
        }
        if (p->video && p->ms * p->clip->fps / 1000 != previous * p->clip->fps / 1000) dirty = 1;
        if (p->controls && p->ms / 50 != previous / 50) dirty = 1;
    }
    return dirty;
}
static int media_signal(int *id, int *kind) {
    for (int i = 0; i < PLAYER_COUNT; ++i) {
        Player *p = players + i;
        if (!p->visible && p->clip) {
            if (fullscreen == p) fullscreen = 0;
            *p = (Player){0};
            ++audio_revision;
        }
        if (!p->pending) continue;
        for (int e = EV_LOADEDMETADATA; e <= EV_RATECHANGE; e++)
            if (p->pending & (1u << e)) {
                p->pending &= ~(1u << e);
                *id = p->node;
                *kind = e;
                return 1;
            }
    }
    return 0;
}
#endif

#if USE_AUDIO
static int audio_active(void) {
#if USE_MEDIA
    for (int i = 0; i < PLAYER_COUNT; i++) {
        Player *p = players + i;
        if (p->visible && p->playing && !p->muted && p->volume && p->clip->samples) return 1;
    }
#endif
    return 0;
}
static void audio_mix(short *out, int frames, int offset) {
    // Limit accumulation to 16 players and saturate just once at the output.
    for (int k = 0; k < frames; k++) {
        int l = 0, r = 0;
#if USE_MEDIA
        for (int i = 0; i < PLAYER_COUNT; ++i) {
            Player *p = players + i;
            if (!p->visible || !p->playing || p->muted || !p->volume || !p->clip->samples) continue;
            int sample = 48 * p->ms + (offset + k) * p->rate / 100;
            if (p->loop) {
                sample %= 48 * p->duration;
                if (sample < 0) sample += 48 * p->duration;
            }
            if ((u32)sample >= (u32)p->clip->samples) continue;
            const u8 *pcm = p->clip->data + 4 * sample;
            l += (short)(pcm[0] | (pcm[1] << 8)) * p->volume;
            r += (short)(pcm[2] | (pcm[3] << 8)) * p->volume;
        }
#endif
        out[2 * k] = (short)clamp(l / 100, -32768, 32767);
        out[2 * k + 1] = (short)clamp(r / 100, -32768, 32767);
    }
}
#endif
