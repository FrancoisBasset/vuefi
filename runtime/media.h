#pragma once
// Shared timeline. All durations exposed to the clock are integer milliseconds.
// External inputs are indexed VFM, MJPEG AVI, WAV, MP3, AAC or Ogg Vorbis.
#if USE_MEDIA
_Static_assert(EV_CUECHANGE + 4 < 32, "media event mask capacity");
#define VFM_MAX_PATCHES 8
enum { VFM_PLAIN, VFM_ADAPTIVE, VFM_JPEG };
typedef struct {
    const u8 *data;
    u64 bytes;
    const u32 *offsets;
    int width, height, fps, frames, samples, duration;
    Text path;
    int encoding;
#if USE_WAVEFORM
    const u8 *peaks;
    int bins;
#endif
} Clip;
typedef struct {
    Text extension;
    int format;
} FileType;
typedef struct {
    Text select, invalid;
    const FileType *types;
    int count;
} FilePolicy;
#if USE_STREAM
typedef struct Stream Stream;
#endif
typedef struct {
    int start, end;
    Text text, id, voice;
    const u8 *styles;
    int snap, line, vertical, position, anchor, size, align;
} CaptionPanel;
typedef struct {
    int start, end;
    Text text;
    int count;
    const CaptionPanel *panels[4];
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
    const FilePolicy *policy;
    u16 file[TEXT_CAP];
    int reload;
#if USE_REMOTE_MEDIA
    NetSource *remote;
    int online, loading, defer, resume, resume_ms, opening, seeking, loaded;
    u64 received;
#endif
#endif
    const Image *poster;
    const CaptionList *tracks;
    const Cue *cue;
    int track;
    Image bounds;
    int visible, node, video, controls, autoplay, playing, ended, started;
    int loop, muted, volume, rate, ms, duration, fullscreen, error, buffering;
    long long phase, period;
    int balance, bound[7];
    u32 pending;
} Player;
static Player players[PLAYER_COUNT];
static Player *fullscreen;
static int audio_revision;
static u32 audio_clock;
#if USE_RADIO
static int station_active(void);
static void station_mix(int *left, int *right, int offset);
static int station_advance(int ms);
#endif
#if USE_OUTPUTS
#include "master.h"
#endif
#if USE_WAVEFORM
// The original descriptor carries the index even when its VFM is on a USB
// drive. A seek or zoom in the UI never evicts the PCM or MP3 read window.
static int media_peak_at(const Player *p, int col, int columns, int channel) {
    if (columns < 1 || columns > 4096 || (u32)col >= (u32)columns) {
        check(0, L"peakAt needs 1 to 4096 columns and a zero-based column inside that range");
        return 0;
    }
#if USE_STREAM
    const Clip *c = p->source;
#else
    const Clip *c = p->clip;
#endif
    if (!p->duration || !c || !c->peaks) return 0;
    int start = col * c->bins / columns, end = max_i(start + 1, (col + 1) * c->bins / columns), peak = 0;
    for (int i = start; i < end; i++) {
        if (channel != 2) peak = max_i(peak, c->peaks[i * 2]);
        if (channel != 1) peak = max_i(peak, c->peaks[i * 2 + 1]);
    }
    return peak;
}
#endif

enum {
    MEDIA_PLAY,
    MEDIA_PAUSE,
    MEDIA_STOP,
    MEDIA_TOGGLE,
    MEDIA_LOAD,
    MEDIA_SEEK,
    MEDIA_SEEK_MS,
    MEDIA_VOLUME,
    MEDIA_BALANCE,
    MEDIA_MUTE,
    MEDIA_LOOP,
    MEDIA_RATE,
    MEDIA_TRACK,
    MEDIA_NEXT_TRACK,
    MEDIA_FULL,
    MEDIA_INLINE
};
// Media handlers dispatch directly to a player. Keep their extra bits
// separate from the 64 DOM listener bits, including EV_LOAD on images.
enum { EV_BUFFERING = 64, EV_PROGRESS, EV_CANPLAY, EV_MEDIA_LOAD };
static u32 media_bit(int event) {
    return 1u << (event >= EV_BUFFERING ? EV_CUECHANGE + 1 + event - EV_BUFFERING : event);
}
static void media_event(Player *p, int kind) {
    p->pending |= media_bit(kind);
}
static int media_transfer(Player *p, int field) {
    u64 bytes = p->clip ? p->clip->bytes : 0;
#if USE_REMOTE_MEDIA
    if (p->online) {
        bytes = remote_metric(p->remote, field);
        return bytes > 2147483647u ? -1 : (int)bytes;
    }
#endif
    if (field == 3) return p->duration ? 100 : 0;
    if (field == 4) return (int)(bytes >> 20);
    return bytes > 2147483647u ? -1 : (int)bytes;
}
#if USE_REMOTE_MEDIA
static void media_buffer(Player *p, int waiting) {
    if (p->buffering == waiting) return;
    p->buffering = waiting;
    ++audio_revision;
    media_event(p, waiting ? EV_BUFFERING : EV_CANPLAY);
    if (!waiting && !p->loaded) {
        p->loaded = 1;
        media_event(p, EV_MEDIA_LOAD);
    }
    if (!waiting && p->seeking) {
        p->seeking = 0;
        media_event(p, EV_SEEKED);
    }
}
#endif
#if USE_CAPTIONS
#include "captions.h"
#endif
enum {
    NO_AUDIO = 1,
    FILE_MISSING,
    BAD_MEDIA,
    READ_FAILED,
    BAD_PATH,
    NO_SPACE,
    BAD_WAVE,
    BAD_MP3,
    BAD_AVI,
    BAD_OGG,
    BAD_AAC,
    BAD_M4A,
    BAD_MOVIE,
    BAD_VIDEO_TRACK,
    BAD_SOUND_TRACK,
    BAD_AVC,
    NETWORK_READ,
    INDEX_LIMIT
};
static int media_ready(const Player *p) {
#if USE_REMOTE_MEDIA
    if (p->online && !p->loaded) return 0;
#endif
    return p->duration && !p->buffering && p->error <= NO_AUDIO;
}
static Text media_error(Player *p) {
    switch (p->error) {
    case NO_AUDIO:
        return L"Audio unavailable";
#if USE_REMOTE_MEDIA
    case NETWORK_READ:
        return remote_error(p->remote) ? remote_error(p->remote) : L"Network media error";
    case INDEX_LIMIT:
        return L"Remote index too large. Use an MP4 or M4A with a smaller index";
#endif
#if USE_STREAM
    case FILE_MISSING:
        return L"Media file missing";
    case BAD_MEDIA:
        return L"Invalid VFM media";
#if USE_WAVE
    case BAD_WAVE:
        return L"Use mono or stereo WAV (PCM or float)";
#endif
#if USE_AVI
    case BAD_AVI:
        return L"Use MJPEG AVI with optional PCM audio";
#endif
    case BAD_PATH:
        return p->policy ? p->policy->invalid : L"Use an absolute .vfm path";
#if USE_M4A
    case BAD_M4A:
        return L"Use AAC-LC in a local, non-fragmented M4A or MP4";
#endif
#if USE_AAC
    case BAD_AAC:
        return L"Use mono or stereo AAC-LC in ADTS";
#endif
#if USE_VORBIS
    case BAD_OGG:
        return L"Use mono or stereo Ogg Vorbis up to 16 MiB";
#endif
#if USE_MP3
    case BAD_MP3:
        return L"Invalid or unsupported MP3";
#endif
#if USE_MOVIE
    case BAD_MOVIE:
        return L"Use a local MP4 or MOV with a video track";
    case BAD_VIDEO_TRACK:
        return L"Use H.264 Baseline or Motion JPEG, up to 1080p";
    case BAD_AVC:
        return L"Unsupported H.264 frame or damaged video";
    case BAD_SOUND_TRACK:
        return L"Use AAC-LC or a silent movie";
#endif
    case READ_FAILED:
        return L"Media read failed";
    case NO_SPACE:
        return L"Media buffer unavailable";
#endif
    default:
        return L"";
    }
}
// The public API counts milliseconds. Internally a tick is 1/100 of a
// stereo sample at 48 kHz, so even a fractional playback rate is exact.
// Periods and absolute positions use 64-bit ticks even for short clips.
#define MEDIA_TICKS_MS 4800
#define MEDIA_TICKS_SECOND 4800000
#if USE_STREAM
#include "stream.h"
#endif
static long long media_period(Player *p) {
    const Clip *clip = p->clip;
#if USE_STREAM
#if USE_AVI
    if (p->stream && p->stream->avi) return p->stream->avi->period;
#endif
#if USE_MOVIE
    if (p->stream && p->stream->movie) return p->stream->movie->period;
#endif
    if (p->stream && p->stream->source_rate != 48000) {
        Stream *s = p->stream;
        int frames = s->source_bytes / (s->channels * s->byte_width);
        return (long long)(((u64)frames * MEDIA_TICKS_SECOND + s->source_rate - 1) / s->source_rate);
    }
#endif
    long long film = clip->frames ? ((u64)clip->frames * MEDIA_TICKS_SECOND + clip->fps - 1) / clip->fps : 0;
    long long audio = (long long)clip->samples * 100;
    return audio > film ? audio : film;
}
static void media_position(Player *p, int ms) {
    p->ms = clamp(ms, 0, p->duration);
    p->phase = (long long)p->ms * MEDIA_TICKS_MS;
    if (p->phase > p->period) p->phase = p->period;
}
static int media_rate(Player *p, int denominator) {
    if (!p->clip || !p->clip->frames) return 0;
#if USE_MOVIE
    if (p->stream && p->stream->movie) {
        const struct MovieStream *m = p->stream->movie;
        return denominator ? m->scale : m->rate;
    }
#endif
#if USE_AVI
    if (p->stream && p->stream->avi) {
        const struct AviStream *a = p->stream->avi;
        return denominator ? a->scale : a->rate;
    }
#endif
    return denominator ? 1 : p->clip->fps;
}
static int media_frame(Player *p) {
    if (!p->clip || !p->clip->frames) return 0;
#if USE_MOVIE
    if (p->stream && p->stream->movie) return movie_frame(p->stream, p->phase);
#endif
#if USE_AVI
    if (p->stream && p->stream->avi) {
        const struct AviStream *a = p->stream->avi;
        return min_i(p->clip->frames - 1,
                     (int)((u64)p->phase * a->rate / ((u64)MEDIA_TICKS_SECOND * a->scale)));
    }
#endif
    return min_i(p->clip->frames - 1, (int)((u64)p->phase * p->clip->fps / MEDIA_TICKS_SECOND));
}
static void media_command(Player *p, int command, int value) {
#if USE_STREAM
    if (command == MEDIA_LOAD && p->file[0]) {
        p->reload = 1;
        return;
    }
#if USE_REMOTE_MEDIA
    if (p->loading) {
        if (command == MEDIA_TOGGLE) command = p->resume ? MEDIA_PAUSE : MEDIA_PLAY;
        if (command == MEDIA_PLAY) {
            p->resume = 1;
            p->defer = 0;
        } else if (command == MEDIA_STOP || command == MEDIA_PAUSE) {
            p->resume = 0;
            if (command == MEDIA_STOP) p->resume_ms = 0;
        } else if (command == MEDIA_SEEK_MS || command == MEDIA_SEEK) {
            p->resume_ms = command == MEDIA_SEEK ? 1000 * clamp(value, 0, 21600) : max_i(0, value);
            p->defer = 0;
        }
        if (command != MEDIA_VOLUME && command != MEDIA_RATE && command != MEDIA_MUTE &&
            command != MEDIA_BALANCE && command != MEDIA_LOOP)
            return;
    } else
#endif
        if (!p->duration || p->error > NO_AUDIO)
        return;
#endif
    if (!p->clip) return;
    if (command == MEDIA_TOGGLE) command = p->playing ? MEDIA_PAUSE : MEDIA_PLAY;
    switch (command) {
    case MEDIA_PLAY:
        if (p->playing) return;
        if (p->ended || p->ms >= p->duration) media_position(p, 0);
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
            p->started = p->ended = 0;
            media_position(p, 0);
            media_event(p, EV_TIMEUPDATE);
        }
        if (command == MEDIA_LOAD) media_event(p, EV_LOADEDMETADATA);
        break;
    case MEDIA_SEEK:
    case MEDIA_SEEK_MS:
        if (command == MEDIA_SEEK) value = 1000 * clamp(value, 0, (p->duration + 999) / 1000);
        media_position(p, value);
        p->started = 1;
        p->ended = p->ms == p->duration;
        media_event(p, EV_SEEKING);
#if USE_REMOTE_MEDIA
        if (p->remote) {
            remote_seek(p->remote);
            p->seeking = 1;
        } else
#endif
            media_event(p, EV_SEEKED);
        media_event(p, EV_TIMEUPDATE);
        break;
    case MEDIA_VOLUME:
        if (p->volume == clamp(value, 0, 100)) return;
        p->volume = clamp(value, 0, 100);
        media_event(p, EV_VOLUMECHANGE);
        break;
    case MEDIA_BALANCE:
        if (p->balance == clamp(value, -100, 100)) return;
        p->balance = clamp(value, -100, 100);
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
#if USE_RADIO
    dirty |= station_advance(delta);
#endif
#if USE_OUTPUTS
    if (test_frames) {
        test_frames = max_i(0, test_frames - 48 * delta);
        if (!test_frames) dirty = 1;
    }
#endif
    for (int i = 0; i < PLAYER_COUNT; ++i) {
        Player *p = players + i;
        if (!p->playing || p->buffering || !p->visible) continue;
        int previous = p->ms, frame = p->video ? media_frame(p) : 0;
        if (!p->period) continue;
        p->phase += delta * 48 * p->rate;
        if (p->phase >= p->period) {
            if (p->loop) {
                p->phase %= p->period;
                p->ended = 0;
            } else {
                p->phase = p->period;
                p->playing = 0;
                p->ended = 1;
                media_event(p, EV_ENDED);
            }
            dirty = 1;
        }
        p->ms = p->ended ? p->duration : p->phase / MEDIA_TICKS_MS;
        if (p->ms / 250 != previous / 250 || p->ended) {
            media_event(p, EV_TIMEUPDATE);
            dirty = 1;
        }
        if (p->video && media_frame(p) != frame) dirty = 1;
#if USE_CAPTIONS
        dirty |= caption_update(p);
#endif
        if (p->controls && p->ms / 50 != previous / 50) dirty = 1;
    }
    return dirty;
}
static void media_release(Player *p) {
    if (!p->clip) return;
    if (fullscreen == p) fullscreen = 0;
#if USE_STREAM
    stream_close(p);
#endif
    *p = (Player){0};
    ++audio_revision;
}
static void media_detach(void) {
    for (int i = 0; i < PLAYER_COUNT; ++i)
        if (!players[i].visible) media_release(players + i);
}
static int media_signal(int *id, int *kind) {
    for (int i = 0; i < PLAYER_COUNT; ++i) {
        Player *p = players + i;
        if (!p->pending) continue;
        for (int e = EV_LOADEDMETADATA; e <= EV_CUECHANGE + (EV_MEDIA_LOAD - EV_BUFFERING + 1); e++)
            if (p->pending & (1u << e)) {
                p->pending &= ~(1u << e);
                *id = p->node;
                *kind = e > EV_CUECHANGE ? EV_BUFFERING + e - EV_CUECHANGE - 1 : e;
                return 1;
            }
    }
    return 0;
}
static u32 player_samples(Player *p, int sample) {
    if ((u32)sample >= (u32)p->clip->samples) return 0;
#if USE_STREAM
    if (p->stream)
        return p->stream->source_rate == 48000 ? stream_sample(p, sample) : stream_pair(p, (u64)sample * 100);
#endif
    const u8 *pcm = p->clip->data + 4 * sample;
    return pcm[0] | (pcm[1] << 8) | (pcm[2] << 16) | ((u32)pcm[3] << 24);
}
// Attenuate the opposite channel without boosting either channel.
static int channel_gain(Player *p, int right) {
    return p->volume * (100 - max_i(0, right ? -p->balance : p->balance));
}
// Peak of ten milliseconds of decoded audio, scaled by the player gain.
// Independent of the physical output device, suitable for a VU display.
static int player_peak(Player *p, int right) {
    if (!p->playing || p->buffering || p->muted || !p->volume || !p->clip || !p->clip->samples) return 0;
    int peak = 0, start = p->phase / 100, stop = min_i(p->clip->samples, start + 480);
    for (int k = start; k < stop && p->playing && !p->buffering; k++) {
        u32 pair = player_samples(p, k);
        int level = (short)(pair >> (right ? 16 : 0));
        peak = max_i(peak, level < 0 ? -level : level);
    }
    return (peak * channel_gain(p, right) + 1638400) / 3276800;
}
#endif

#if USE_AUDIO
static int audio_active(void) {
#if USE_RADIO
    if (station_active()) return 1;
#endif
#if USE_OUTPUTS
    if (test_frames) return 1;
#endif
#if USE_MEDIA
    for (int i = 0; i < PLAYER_COUNT; i++) {
        Player *p = players + i;
        if (p->visible && p->playing && !p->buffering && !p->muted && p->volume && p->clip->samples) return 1;
    }
#endif
    return 0;
}
static void audio_mix(short *out, int frames, int offset) {
    // Normalize only once per block. The queued device offset can start
    // slightly before this update, or several loop lengths in the future.
#if USE_MEDIA
    Player *active[PLAYER_COUNT];
    long long phase[PLAYER_COUNT];
    int voices = 0;
    int gain_left[PLAYER_COUNT], gain_right[PLAYER_COUNT];
    for (int i = 0; i < PLAYER_COUNT; i++) {
        Player *p = players + i;
        if (!p->visible || !p->playing || p->buffering || p->muted || !p->volume || !p->clip->samples ||
            !p->period)
            continue;
        long long start = p->phase + (long long)offset * p->rate;
        if (p->loop) {
            start %= p->period;
            if (start < 0) start += p->period;
        } else if (start >= p->period || start + (long long)frames * p->rate <= 0)
            continue;
        phase[voices] = start;
        gain_left[voices] = channel_gain(p, 0);
        gain_right[voices] = channel_gain(p, 1);
        active[voices++] = p;
    }
#endif
    // Keep headroom for 16 voices. Saturate only the combined output.
    for (int k = 0; k < frames; k++) {
        int l = 0, r = 0;
#if USE_MEDIA
        for (int i = 0; i < voices; ++i) {
            Player *p = active[i];
            long long t = phase[i], next = t + p->rate;
            if (p->loop && next >= p->period) next %= p->period;
            phase[i] = next;
            if (!p->playing || p->buffering || t < 0 || t >= p->period) continue;
#if USE_STREAM
            // A source file may have its own rate. Interpolate directly in
            // source coordinates, not through an intermediate 48 kHz pair.
            if (p->stream && p->stream->source_rate != 48000) {
                u32 pair = stream_pair(p, t);
                l += (short)pair * gain_left[i] / 100;
                r += (short)(pair >> 16) * gain_right[i] / 100;
                continue;
            }
#endif
            int sample = t / 100, fraction = t % 100;
            u32 pair = player_samples(p, sample);
            int left = (short)pair, right = (short)(pair >> 16);
            if (fraction && p->playing) {
                int neighbor = sample + 1;
                if ((long long)neighbor * 100 >= p->period) neighbor = p->loop ? 0 : sample;
                u32 b = player_samples(p, neighbor);
                left = (left * (100 - fraction) + (short)b * fraction) / 100;
                right = (right * (100 - fraction) + (short)(b >> 16) * fraction) / 100;
            }
            l += left * gain_left[i] / 100;
            r += right * gain_right[i] / 100;
        }
#endif
#if USE_RADIO
        station_mix(&l, &r, offset + k);
#endif
#if USE_OUTPUTS
        master_mix(&l, &r, offset + k);
#endif
        out[2 * k] = (short)clamp(l / 100, -32768, 32767);
        out[2 * k + 1] = (short)clamp(r / 100, -32768, 32767);
    }
}
#endif
