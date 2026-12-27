#pragma once
// Intel HD Audio codec verbs (HD Audio 1.0a, sections 7.3.3 and 7.3.4).
// Select a stereo analog path with an output pin directly attached to a
// converter. Never guess vendor node IDs or touch an input/capture path.
enum {
    HD_PARAM = 0xf0000,
    HD_CHILDREN = 4,
    HD_GROUP = 5,
    HD_WIDGET = 9,
    HD_PCM = 10,
    HD_FORMATS = 11,
    HD_PIN_CAP = 12,
    HD_CONNECTIONS = 14,
    HD_AMP_OUT = 18,
    HD_FORMAT = 0x11,
    HD_TAG = 1
};

static u32 codec(int node, u32 command) {
    return hd_command(((u32)hd.codec << 28) | ((u32)node << 20) | command);
}
static u32 param(int node, int property) {
    return codec(node, HD_PARAM | property);
}
static int children(int node, int *first) {
    u32 range = param(node, HD_CHILDREN);
    *first = (range >> 16) & 255;
    int count = range & 255;
    if (!*first || *first + count > 128) return 0;
    return count;
}
static int pcm_converter(int group, int node, u32 caps) {
    if ((caps >> 20 & 15) != 0 || (caps & 512) || !(caps & 1)) return 0;
    int formats = (caps & 16) ? node : group;
    u32 pcm = param(formats, HD_PCM);
    if (!(param(formats, HD_FORMATS) & 1) || !(pcm & 0x20000)) return 0;
    return pcm & 64 ? HD_FORMAT : pcm & 32 ? HD_FORMAT | 0x4000 : 0;
}
// Respect the current selector on multi-connection pins. Ranges, DSP
// nodes and mixers require another routing policy and are left alone.
static int pin_converter(int pin) {
    u32 list = param(pin, HD_CONNECTIONS);
    int n = list & 127, wide = (list >> 7) & 1, per = wide ? 2 : 4, bits = wide ? 16 : 8;
    if (!n || n > 32) return -1;
    int selected = n == 1 ? 0 : (codec(pin, 0xf0100) & 255);
    if (selected >= n) return -1;
    int result = -1;
    for (int i = 0; i < n; i += per) {
        u32 word = codec(pin, 0xf0200 | i);
        for (int j = 0; j < per && i + j < n; j++, word >>= bits) {
            int node = (int)(word & ((1u << bits) - 1));
            if (node < 1 || node >= 128) return -1;
            if (i + j == selected) result = node;
        }
    }
    return result;
}
static void hd_find_pins(Route *r, int group) {
    int first, n = children(group, &first);
    for (int pin = first; pin < first + n && !hd.error; pin++) {
        u32 widget = param(pin, HD_WIDGET);
        if ((widget >> 20 & 15) != 4 || (widget & 512) || !(widget & 256)) continue;
        u32 cap = param(pin, HD_PIN_CAP);
        if (!(cap & 16)) continue;
        u32 config = codec(pin, 0xf1c00);
        int kind = config >> 20 & 15;
        if ((config >> 30) == 1 || kind > 2) continue;
        // For a multi-channel association prefer the first (front) pair.
        int score = (kind == 1 ? 48 : kind == 0 ? 32 : 16) - (int)(config & 15);
        if (score <= r->score) continue;
        int dac = pin_converter(pin);
        if (dac < first || dac >= first + n) continue;
        u32 caps = param(dac, HD_WIDGET);
        int format = pcm_converter(group, dac, caps);
        if (!format) continue;
        if (codec(dac, 0xf0600) & 0xff) continue;
        *r = (Route){pin, dac, group, hd.codec, kind, score, format, cap, widget, caps};
    }
}
static Route hd_route(u32 present) {
    Route r = {0};
    for (int address = 0; address < 15 && !hd.error; address++) {
        if (!(present & (1u << address))) continue;
        hd.codec = address;
        u32 vendor = param(0, 0);
        if (!vendor || vendor == 0xffffffffu) continue;
#if USE_DEVICES
        Hardware *d = hardware(hd.handle);
        if (d && !r.pin) hw_id(d->codec, vendor >> 16, vendor);
#endif
        int first, groups = children(0, &first);
        for (int group = first; group < first + groups && !hd.error; group++)
            if ((param(group, HD_GROUP) & 255) == 1) hd_find_pins(&r, group);
    }
    return r;
}
// Store inverse verbs before changing any setting on a live codec.
static void hd_setting(int node, u32 read, u32 write, u32 mask, u32 value) {
    if (hd.error || hd.undo_count >= COUNT(hd.undo)) {
        hd.error = 1;
        return;
    }
    u32 old = codec(node, read) & mask;
    if (hd.error || old == value) return;
    hd.undo[hd.undo_count++] = ((u32)hd.codec << 28) | ((u32)node << 20) | write | old;
    codec(node, write | value);
}
static void hd_wake(int node) {
    hd_setting(node, 0xf0500, 0x70500, 15, 0);
    for (int i = 0; !hd.error && i < 20; i++) {
        if (!(codec(node, 0xf0500) & 0xf0)) return;
        bs->stall(500);
    }
    hd.error = 1;
}
static void hd_unmute(int group, int node, u32 widget) {
    if (!(widget & 4)) return;
    u32 caps = param((widget & 8) ? node : group, HD_AMP_OUT);
    int steps = (caps >> 8) & 127, gain = min_i(caps & 127, steps);
    if (!steps && !(caps >> 31)) return;
    // Do not request amplification above the codec's zero dB point.
    hd_setting(node, 0xba000, 0x3a000, 255, gain);
    hd_setting(node, 0xb8000, 0x39000, 255, gain);
}
static void hd_connect(Route route) {
    hd.codec = route.codec;
    hd_wake(route.group);
    if (route.dac_caps & 1024) hd_wake(route.dac);
    if (route.widget_caps & 1024) hd_wake(route.pin);
    hd_setting(route.dac, 0xa0000, 0x20000, 65535, route.format);
    hd_setting(route.dac, 0xf0600, 0x70600, 255, HD_TAG << 4);
    hd_unmute(route.group, route.dac, route.dac_caps);
    hd_unmute(route.group, route.pin, route.widget_caps);
    int headphone = route.kind == 2 && (route.pin_caps & 8);
    hd_setting(route.pin, 0xf0700, 0x70700, 255, headphone ? 0xc0 : 0x40);
    if (route.pin_caps & 65536) {
        u32 current = codec(route.pin, 0xf0c00) & 7;
        hd_setting(route.pin, 0xf0c00, 0x70c00, 7, current | 2);
    }
}
