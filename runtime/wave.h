#pragma once
// RIFF/WAVE PCM. Ignore unknown chunks, including optional pad bytes, and
// cap metadata traversal. Only uncompressed mono/stereo 8/16-bit streams.
static int wave_header(Stream *s) {
    u32 riff[3];
    if (s->source.size < 44 || !file_read(s, 0, sizeof(riff), riff) || riff[0] != 0x46464952 ||
        riff[2] != 0x45564157 || riff[1] != s->source.size - 8)
        return 0;
    u32 pos = 12, rate = 0, channels = 0, width = 0, data = 0, bytes = 0;
    for (int i = 0; i < 256 && pos <= s->source.size - 8; i++) {
        u32 chunk[2];
        if (!file_read(s, pos, 8, chunk)) return 0;
        pos += 8;
        u32 n = chunk[1];
        if (n > s->source.size - pos) return 0;
        if (chunk[0] == 0x20746d66) {
            u32 fmt[4];
            if (rate || n < 16 || !file_read(s, pos, 16, fmt)) return 0;
            if ((fmt[0] & 65535) == 0xfffe) {
                // WAVE_FORMAT_EXTENSIBLE with the PCM subtype and every bit valid.
                u32 extra[6];
                if (n < 40 || !file_read(s, pos + 16, 24, extra) || (extra[0] & 65535) != 22 ||
                    (extra[0] >> 16) != (fmt[3] >> 16) || extra[2] != 1 || extra[3] != 0x00100000 ||
                    extra[4] != 0xaa000080 || extra[5] != 0x719b3800)
                    return 0;
            } else if ((fmt[0] & 65535) != 1)
                return 0;
            channels = fmt[0] >> 16;
            rate = fmt[1];
            u32 bits = fmt[3] >> 16;
            width = bits / 8;
            if ((channels != 1 && channels != 2) || rate < 8000 || rate > 96000 ||
                (bits != 8 && bits != 16) || (fmt[3] & 65535) != width * channels ||
                fmt[2] != rate * width * channels)
                return 0;
        } else if (chunk[0] == 0x61746164) {
            if (data || !n) return 0;
            data = pos;
            bytes = n;
        }
        if (data && rate) break;
        if (n == s->source.size - pos && (n & 1)) return 0;
        pos += n + (n & 1);
    }
    if (!data || !rate || bytes % (channels * width)) return 0;
    u32 frames = bytes / (channels * width);
    if (frames > rate * 240) return 0;
    u32 samples = ((u64)frames * 48000 + rate - 1) / rate;
    s->base = data;
    s->source_bytes = bytes;
    s->source_rate = rate;
    s->byte_width = width;
    s->channels = channels;
    s->clip = (Clip){.bytes = bytes, .fps = 24, .samples = samples, .duration = (samples + 47) / 48};
    return 1;
}
