#pragma once
// RIFF/WAVE PCM. Ignore unknown chunks, including optional pad bytes, and
// cap metadata traversal. WAV and interleaved AVI share the same reader.
static int pcm_format(Stream *s, u32 pos, u32 n) {
    u32 fmt[4];
    if (n < 16 || !file_read(s, pos, 16, fmt)) return 0;
    u32 channels = fmt[0] >> 16, rate = fmt[1], bits = fmt[3] >> 16, width = bits / 8;
    u32 format = fmt[0] & 65535, valid = bits;
    if (format == 0xfffe) {
        // WAVE_FORMAT_EXTENSIBLE. Integer samples can be left-aligned
        // in a larger container, e.g. 20 valid bits stored in 24.
        u32 extra[6];
        if (n < 40 || !file_read(s, pos + 16, 24, extra) || (extra[0] & 65535) != 22 ||
            extra[3] != 0x00100000 || extra[4] != 0xaa000080 || extra[5] != 0x719b3800)
            return 0;
        valid = extra[0] >> 16;
        format = extra[2];
    }
    if (format == 1) {
        if (!valid || valid > bits || (bits != 8 && bits != 16 && bits != 24 && bits != 32)) return 0;
    } else if (format == 3) {
        if (valid != bits || (bits != 32 && bits != 64)) return 0;
    } else
        return 0;
    if ((channels != 1 && channels != 2) || rate < 8000 || rate > 96000 ||
        (fmt[3] & 65535) != width * channels || fmt[2] != rate * width * channels)
        return 0;
    s->pcm_float = format == 3;
    s->pcm_mask = 0xffffu << (valid < 16 ? 16 - valid : 0);
    s->channels = channels;
    s->source_rate = rate;
    s->byte_width = width;
    return 1;
}
// Convert IEEE binary32/64 directly to the mixer's signed 16-bit range.
// Reading fields also handles unaligned inputs, NaNs and infinities without
// depending on the firmware's floating-point environment.
static u16 pcm_float_sample(const u8 *src, u32 width) {
    u64 raw = 0;
    for (u32 i = 0; i < width; i++)
        raw |= (u64)src[i] << (8 * i);
    int negative = raw >> (8 * width - 1);
    int fraction = width == 4 ? 23 : 52, bias = width == 4 ? 127 : 1023;
    int exponent = (int)((raw >> fraction) & (2 * bias + 1)) - bias;
    if (exponent > bias || exponent < -16) return 0;
    if (exponent >= 0) return negative ? 0x8000 : 0x7fff;
    u64 leading = 1ull << fraction, mantissa = leading | (raw & (leading - 1));
    int shift = fraction - 15 - exponent;
    // Round to nearest, breaking ties towards the even sample.
    u64 round = (1ull << (shift - 1)) - 1 + ((mantissa >> shift) & 1);
    int sample = (int)((mantissa + round) >> shift);
    return (u16)(negative ? -sample : min_i(32767, sample));
}
static u16 pcm_word(const Stream *s, const u8 *src) {
    if (s->pcm_float) return pcm_float_sample(src, s->byte_width);
    if (s->byte_width == 1) return ((src[0] ^ 128) << 8) & s->pcm_mask;
    src += s->byte_width - 2;
    return (src[0] | (src[1] << 8)) & s->pcm_mask;
}
static int wave_header(Stream *s) {
    u32 riff[3];
    if (s->source.size < 44 || !file_read(s, 0, sizeof(riff), riff) || riff[0] != 0x46464952 ||
        riff[2] != 0x45564157 || riff[1] != s->source.size - 8)
        return 0;
    u32 pos = 12, rate = 0, data = 0, bytes = 0;
    for (int i = 0; i < 256 && pos <= s->source.size - 8; i++) {
        u32 chunk[2];
        if (!file_read(s, pos, 8, chunk)) return 0;
        pos += 8;
        u32 n = chunk[1];
        if (n > s->source.size - pos) return 0;
        if (chunk[0] == 0x20746d66) {
            if (rate || !pcm_format(s, pos, n)) return 0;
            rate = s->source_rate;
        } else if (chunk[0] == 0x61746164) {
            if (data || !n) return 0;
            data = pos;
            bytes = n;
        }
        if (data && rate) break;
        if (n == s->source.size - pos && (n & 1)) return 0;
        pos += n + (n & 1);
    }
    if (!data || !rate || bytes % (s->channels * s->byte_width)) return 0;
    u32 frames = bytes / (s->channels * s->byte_width);
    if (frames > rate * 240) return 0;
    u32 samples = ((u64)frames * 48000 + rate - 1) / rate;
    s->base = data;
    s->source_bytes = bytes;
    s->clip = (Clip){.bytes = bytes, .fps = 24, .samples = samples, .duration = (samples + 47) / 48};
    return 1;
}
