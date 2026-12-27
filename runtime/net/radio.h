#pragma once
#include "../layer3.h"
// One live source per application. HTTP supplies a bounded compressed
// window. Mix at 48 kHz from a circular queue, never from a socket.
enum { STATION_FRAMES = 48000 * 3, STATION_START = 48000 * 2, STATION_WINDOW = 65536 };
static struct {
    WebRequest *request;
    Text status, error;
    int playing, buffering, volume, bitrate, frequency, peak, seconds, receivedKiB;
    int head, count, elapsed, report, done, initialized, skip, skipped, failed_frames, phase, left, right,
        bytes;
    int interval, until_tag, tag_length, tag_used;
    u16 name[128], title[192];
    u8 metadata[255 * 16], input[8192];
    mp3dec_t decoder;
    short decoded[MINIMP3_MAX_SAMPLES_PER_FRAME];
    short samples[STATION_FRAMES][2];
} station = {.status = L"idle", .error = L"", .volume = 65};

static void station_stop(void) {
    int volume = station.volume;
    web_release(station.request);
    if (station.playing || station.buffering) ++audio_revision;
    memset(&station, 0, sizeof station);
    station.status = L"idle";
    station.error = L"";
    station.volume = volume;
}
static void station_fail(Text reason) {
    station_stop();
    station.status = L"error";
    station.error = reason;
}
static void station_play(Text url) {
    station_stop();
    if (!sys.audio) return station_fail(L"No audio output");
    WebRequest *r = web_acquire();
    if (!r) return station_fail(L"No free HTTP channel");
    station.request = r;
    mp3dec_init(&station.decoder);
    station.buffering = 1;
    station.status = L"buffering";
    r->flowing = 1;
    web_start(r, url, WEB_GET, NET_TIMEOUT, STATION_WINDOW, 5);
    if (r->state == HTTP_FAILED) station_fail(r->error);
}
static void station_volume(int value) {
    station.volume = clamp(value, 0, 100);
    ++audio_revision;
}
static int station_active(void) {
    return station.playing && station.volume;
}
static void station_mix(int *left, int *right, int offset) {
    if (!station_active() || (u32)offset >= (u32)station.count) return;
    short *frame = station.samples[(station.head + offset) % STATION_FRAMES];
    *left += frame[0] * station.volume;
    *right += frame[1] * station.volume;
}
static int station_advance(int ms) {
    if (!station.playing && !station.buffering) return 0;
    station.report += ms;
    int changed = station.report >= 100;
    if (changed) station.report %= 100;
    if (!station.playing) return changed;
    int frames = min_i(ms * 48, station.count);
    station.head = (station.head + frames) % STATION_FRAMES;
    station.count -= frames;
    station.elapsed += frames;
    if (station.elapsed >= 48000) {
        station.seconds += station.elapsed / 48000;
        station.elapsed %= 48000;
    }
    if (!station.count) {
        station.playing = station.peak = 0;
        station.buffering = !station.done;
        station.status = station.done ? L"ended" : L"buffering";
        ++audio_revision;
        return 1;
    }
    if (changed) {
        int peak = 0;
        for (int i = 0; i < min_i(480, station.count); i++) {
            short *frame = station.samples[(station.head + i) % STATION_FRAMES];
            for (int j = 0; j < 2; j++) {
                int sample = frame[j];
                if (sample < 0) sample = -sample;
                if (sample > peak) peak = sample;
            }
        }
        station.peak = peak * station.volume / 32768;
    }
    return changed;
}
static int station_headers(WebRequest *r) {
    if (r->status != 200) return 0;
    WebField name = web_field(r, "icy-name"), meta = web_field(r, "icy-metaint");
    if (name.ptr && !net_decode(station.name, COUNT(station.name), (const u8 *)name.ptr, name.len))
        station.name[0] = 0;
    if (meta.ptr) {
        u64 size = 0;
        if (!web_decimal(meta.ptr, meta.len, &size) || !size || size > 0x7fffffff) return 0;
        station.until_tag = station.interval = (int)size;
    }
    station.initialized = 1;
    return 1;
}
static void station_title(void) {
    const char prefix[] = "StreamTitle='";
    int off = sizeof prefix - 1;
    if (station.tag_length <= off || memcmp(station.metadata, prefix, off)) return;
    for (int i = off; i + 1 < station.tag_length; i++) {
        if (station.metadata[i] == '\'' && station.metadata[i + 1] == ';') {
            if (!net_decode(station.title, COUNT(station.title), station.metadata + off, i - off))
                station.title[0] = 0;
            break;
        }
    }
}
// Optional ICY metadata can split any header or frame. Keep the metadata
// counter separate from both HTTP chunk framing and MP3 byte offsets.
static void station_fill(WebRequest *r) {
    int n = 0;
    while (n < r->used && station.bytes < COUNT(station.input)) {
        if (station.interval && !station.until_tag) {
            if (!station.tag_length) {
                station.tag_length = r->data[n++] * 16;
                if (!station.tag_length) station.until_tag = station.interval;
            } else {
                int count = min_i(r->used - n, station.tag_length - station.tag_used);
                memcpy(station.metadata + station.tag_used, r->data + n, count);
                n += count;
                station.tag_used += count;
                if (station.tag_used == station.tag_length) {
                    station_title();
                    station.tag_used = station.tag_length = 0;
                    station.until_tag = station.interval;
                }
            }
            continue;
        }
        int count = min_i(r->used - n, COUNT(station.input) - station.bytes);
        if (station.interval) count = min_i(count, station.until_tag);
        if (station.skip) {
            count = min_i(count, station.skip);
            station.skip -= count;
        } else {
            memcpy(station.input + station.bytes, r->data + n, count);
            station.bytes += count;
        }
        n += count;
        if (station.interval) station.until_tag -= count;
    }
    web_drain(r, n);
}
static void station_pcm(int n, int hz, int channels) {
    for (int i = 0; i < n; i++) {
        int l = station.decoded[i * channels], r = station.decoded[i * channels + channels - 1];
        // Preserve the fractional source position across MP3 frames.
        station.phase += 48000;
        while (station.phase >= hz) {
            station.phase -= hz;
            short *pair = station.samples[(station.head + station.count++) % STATION_FRAMES];
            pair[0] = (short)(l + (long long)(station.left - l) * station.phase / 48000);
            pair[1] = (short)(r + (long long)(station.right - r) * station.phase / 48000);
        }
        station.left = l;
        station.right = r;
    }
}
static Text station_decode(int eof) {
    int at = 0;
    // At most eight frames per tick. 576 samples at 8 kHz expand to
    // 3456 stereo frames, the largest output of any Layer III frame.
    for (int work = 0; work < 8 && station.count <= STATION_FRAMES - 3456; work++) {
        int left = station.bytes - at;
        const u8 *h = station.input + at;
        if (left < 4) break;
        if (!station.frequency && !station.skipped && !memcmp(h, "ID3", 3)) {
            if (left < 10) break;
            if ((h[6] | h[7] | h[8] | h[9]) & 128) return L"Invalid radio ID3 header";
            int size = 10 + (h[6] << 21) + (h[7] << 14) + (h[8] << 7) + h[9] + ((h[5] & 16) ? 10 : 0);
            if (size > 262144) return L"Radio ID3 tag exceeds 256 KiB";
            at += min_i(left, size);
            station.skip = size - at;
            station.skipped = 1;
            continue;
        }
        if (eof && left == 128 && !memcmp(h, "TAG", 3)) {
            at += 128;
            break;
        }
        if (!hdr_valid(h) || HDR_GET_LAYER(h) != 1 || HDR_IS_FREE_FORMAT(h)) {
            // Joining a station mid-frame is normal. Bound resynchronization.
            if (++station.skipped > 4096) return L"Expected an MP3 radio stream";
            ++at;
            --work;
            continue;
        }
        int size = hdr_frame_bytes(h, 0) + hdr_padding(h);
        if (size < 4 || size > 2048) return L"Invalid radio frame";
        if (size > left) {
            if (eof) return L"Incomplete radio frame";
            break;
        }
        mp3dec_frame_info_t info = {0};
        int n = mp3dec_decode_frame(&station.decoder, h, size, station.decoded, &info);
        at += size;
        if (!n || info.frame_bytes != size || info.layer != 3) {
            if (++station.failed_frames > 16) return L"Cannot decode MP3 radio";
            continue;
        }
        if (info.hz < 8000 || info.hz > 48000 || n > 1152 || info.channels < 1 || info.channels > 2 ||
            (station.frequency && station.frequency != info.hz) || (n == 1152 && info.hz < 32000))
            return L"Unsupported radio sample rate";
        station.frequency = info.hz;
        station.bitrate = info.bitrate_kbps;
        station.failed_frames = station.skipped = 0;
        station_pcm(n, info.hz, info.channels);
    }
    if (at) {
        station.bytes -= at;
        memmove(station.input, station.input + at, station.bytes);
    }
    if (eof && station.bytes < 4 && (station.bytes || station.tag_length || station.skip))
        return L"Incomplete radio stream";
    return 0;
}
static int station_step(void) {
    WebRequest *r = station.request;
    if (!r) return 0;
    if (r->state == HTTP_FAILED || !sys.audio) {
        station_fail(!sys.audio ? L"No audio output" : r->error);
        return 1;
    }
    if (!r->mode && !web_terminal(r)) return 0;
    if (!station.initialized && !station_headers(r)) {
        station_fail(L"Expected HTTP 200 and a valid radio stream");
        return 1;
    }
    station.receivedKiB = r->received / 1024 > 0x7fffffff ? 0x7fffffff : (int)(r->received / 1024);
    station_fill(r);
    int eof = r->state == HTTP_DONE && !r->used;
    Text error = station_decode(eof);
    if (error || (eof && !station.bytes && !station.frequency)) {
        station_fail(error ? error : L"Expected an MP3 radio stream");
        return 1;
    }
    if (eof && !station.bytes) {
        web_release(r);
        station.request = 0;
        station.done = 1;
        if (!station.count) {
            station.buffering = station.playing = 0;
            station.status = L"ended";
            return 1;
        }
    }
    if (station.buffering && (station.count >= STATION_START || station.done)) {
        station.status = L"playing";
        station.playing = 1;
        station.buffering = 0;
        ++audio_revision;
        return 1;
    }
    return 0;
}
