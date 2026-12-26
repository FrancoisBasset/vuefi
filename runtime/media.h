#pragma once
// Shared timeline. All durations exposed to the clock are integer milliseconds.
// External inputs are indexed VFM files or canonical PCM WAV streams.
#if USE_MEDIA
#define VFM_MAX_PATCHES 8
typedef struct {
    const u8 *data;
    u32 bytes;
    const u32 *offsets;
    int width, height, fps, frames, samples, duration;
    Text path;
    int extended;
} Clip;
#if USE_STREAM
typedef struct Stream Stream;
#endif
typedef struct {
    int start, end;
    Text text;
} Cue;
typedef struct {
    Text lang, label;
    const Cue *cues;
    int count;
} CaptionTrack;
typedef struct {
    int count, initial;
    CaptionTrack items[8];
} CaptionList;
typedef struct {
    const Clip *clip;
#if USE_STREAM
    const Clip *source;
    Stream *stream;
    u16 file[TEXT_CAP];
    int reload;
#endif
    const Image *poster;
    const CaptionList *tracks;
    const Cue *cue;
    int track;
    Image bounds;
    int visible, node, video, controls, autoplay, playing, ended, started;
    int loop, muted, volume, rate, ms, duration, fraction, fullscreen, error;
    int bound[6];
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
    MEDIA_TRACK,
    MEDIA_NEXT_TRACK,
    MEDIA_FULL,
    MEDIA_INLINE
};
static void media_event(Player *p, int kind) {
    p->pending |= 1u << kind;
}
#if USE_CAPTIONS
#include "captions.h"
#endif
enum { NO_AUDIO = 1, FILE_MISSING, BAD_MEDIA, READ_FAILED, BAD_PATH, NO_SPACE, BAD_WAVE };
static Text media_error(Player *p) {
    switch (p->error) {
    case NO_AUDIO:
        return L"Audio unavailable";
#if USE_STREAM
    case FILE_MISSING:
        return L"Media file missing";
    case BAD_MEDIA:
        return L"Invalid VFM media";
    case BAD_WAVE:
        return L"Use PCM WAV (8 or 16 bit)";
    case BAD_PATH:
        return p->video ? L"Use an absolute .vfm path" : L"Use a .wav or .vfm path";
    case READ_FAILED:
        return L"Media read failed";
    case NO_SPACE:
        return L"Media buffer unavailable";
#endif
    default:
        return L"";
    }
}
#if USE_STREAM
#include "stream.h"
#endif
static void media_command(Player *p, int command, int value) {
#if USE_STREAM
    if (command == MEDIA_LOAD && p->file[0]) {
        p->reload = 1;
        return;
    }
    if (!p->duration || p->error > NO_AUDIO) return;
#endif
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
        if (p->volume == clamp(value, 0, 100)) return;
        p->volume = clamp(value, 0, 100);
        media_event(p, EV_VOLUMECHANGE);
        break;
    case MEDIA_MUTE:
        if (p->muted == !!value) return;
        p->muted = !!value;
        media_event(p, EV_VOLUMECHANGE);
        break;
    case MEDIA_LOOP:
        p->loop = !!value;
        break;
    case MEDIA_RATE:
        if (p->rate == clamp(value, 25, 400)) return;
        p->rate = clamp(value, 25, 400);
        media_event(p, EV_RATECHANGE);
        break;
#if USE_CAPTIONS
    case MEDIA_NEXT_TRACK:
    case MEDIA_TRACK:
        if (p->tracks) caption_select(p, command == MEDIA_TRACK ? value : p->track + 1);
        return;
#endif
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
#if USE_CAPTIONS
    caption_update(p);
#endif
    ++audio_revision;
}
static void media_begin(void) {
    for (int i = 0; i < PLAYER_COUNT; ++i)
        players[i].visible = 0;
}
static int media_step(int delta) {
    audio_clock += 48u * delta;
    int dirty = 0;
#if USE_STREAM
    dirty = stream_dirty;
    stream_dirty = 0;
#endif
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
#if USE_CAPTIONS
        dirty |= caption_update(p);
#endif
        if (p->controls && p->ms / 50 != previous / 50) dirty = 1;
    }
    return dirty;
}
static void media_detach(void) {
    for (int i = 0; i < PLAYER_COUNT; ++i) {
        Player *p = players + i;
        if (!p->visible && p->clip) {
            if (fullscreen == p) fullscreen = 0;
#if USE_STREAM
            stream_close(p);
#endif
            *p = (Player){0};
            ++audio_revision;
        }
    }
}
static int media_signal(int *id, int *kind) {
    for (int i = 0; i < PLAYER_COUNT; ++i) {
        Player *p = players + i;
        if (!p->pending) continue;
        for (int e = EV_LOADEDMETADATA; e <= EV_CUECHANGE; e++)
            if (p->pending & (1u << e)) {
                p->pending &= ~(1u << e);
                *id = p->node;
                *kind = e;
                return 1;
            }
    }
    return 0;
}
static u32 player_samples(Player *p, int sample) {
    if ((u32)sample >= (u32)p->clip->samples) return 0;
#if USE_STREAM
    if (p->stream) return stream_pair(p, sample);
#endif
    const u8 *pcm = p->clip->data + 4 * sample;
    return pcm[0] | (pcm[1] << 8) | (pcm[2] << 16) | ((u32)pcm[3] << 24);
}
// Peak of ten milliseconds of decoded audio, scaled by the player gain.
// Independent of the physical output device, suitable for a VU display.
static int player_peak(Player *p, int right) {
    if (!p->playing || p->muted || !p->volume || !p->clip || !p->clip->samples) return 0;
    int peak = 0, start = p->ms * 48, stop = min_i(p->clip->samples, start + 480);
    for (int k = start; k < stop && p->playing; k++) {
        u32 pair = player_samples(p, k);
        int level = (short)(pair >> (right ? 16 : 0));
        peak = max_i(peak, level < 0 ? -level : level);
    }
    return (peak * p->volume + 16384) / 32768;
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
            u32 pair = player_samples(p, sample);
            l += (short)pair * p->volume;
            r += (short)(pair >> 16) * p->volume;
        }
#endif
        out[2 * k] = (short)clamp(l / 100, -32768, 32767);
        out[2 * k + 1] = (short)clamp(r / 100, -32768, 32767);
    }
}
#endif
