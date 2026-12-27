#pragma once
// Intel HD Audio codec verbs (HD Audio 1.0a, sections 7.3.3 and 7.3.4).
// Discover standard analog paths from codec capabilities and pin defaults.
enum {
    HD_PARAM = 0xf0000,
    HD_CHILDREN = 4,
    HD_GROUP = 5,
    HD_WIDGET = 9,
    HD_PCM = 10,
    HD_FORMATS = 11,
    HD_PIN_CAP = 12,
    HD_AMP_IN = 13,
    HD_CONNECTIONS = 14,
    HD_AMP_OUT = 18,
    HD_FORMAT = 0x11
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
// Connection Select and amplifier indices count expanded entries. Reject
// malformed range markers before issuing any programming verbs.
static int hd_connections(int node, int *out) {
    u32 list = param(node, HD_CONNECTIONS);
    int n = list & 127, wide = list & 128, per = wide ? 2 : 4, bits = wide ? 16 : 8;
    int count = 0, flag = 1 << (bits - 1);
    if (!n || n > HD_MAX_CONNECTIONS) return 0;
    for (int i = 0; i < n && !hd.error; i += per) {
        u32 word = codec(node, 0xf0200 | i);
        for (int j = 0; j < per && i + j < n; j++, word >>= bits) {
            int target = word & (flag - 1), start = target;
            if (target < 1 || target >= 128) return 0;
            if (word & flag) {
                if (!count || target <= out[count - 1]) return 0;
                start = out[count - 1] + 1;
            }
            if (target - start + 1 > HD_MAX_CONNECTIONS - count) return 0;
            while (start <= target)
                out[count++] = start++;
        }
    }
    return hd.error ? 0 : count;
}

// Work upstream from the pin. Only a stereo DAC, a selector or a mixer
// can be part of a path. No DSP, input converter or capture pin is edited.
// A per-pin visit bound also handles shared or cyclic loopback connections.
static int hd_trace(Route *r, int node, int first, int end, int depth, u8 *seen) {
    if (hd.error || node < first || node >= end || seen[node] || node == r->pin) return 0;
    seen[node] = 1;
    u32 caps = param(node, HD_WIDGET);
    int kind = caps >> 20 & 15;
    if (!(caps & 1) || (caps & 512)) return 0;
    if (!kind) {
        int format = pcm_converter(r->group, node, caps);
        if (!format || (codec(node, 0xf0600) & 0xf0) || hd.error) return 0;
        r->dac = node;
        r->dac_caps = caps;
        r->format = format;
        r->count = depth;
        return 1;
    }
    if (depth == HD_MAX_STEPS || (kind != 2 && kind != 3) || !(caps & 256)) return 0;
    int links[HD_MAX_CONNECTIONS], count = hd_connections(node, links);
    if (!count || ((caps & 2) && count > 16)) return 0;
    if (kind == 2 && count > 1) {
        // Do not mix in microphone or analog loopback signals.
        if (!(caps & 2) || !(param((caps & 8) ? node : r->group, HD_AMP_IN) >> 31)) return 0;
    }
    int selected = kind == 3 && count > 1 ? codec(node, 0xf0100) & 255 : 0;
    for (int i = 0; i < count; ++i) {
        int index = (selected + i) % count;
        if (hd_trace(r, links[index], first, end, depth + 1, seen)) {
            r->path[depth] = (HdStep){node, index, count, caps};
            return 1;
        }
    }
    return 0;
}

static void hd_find_pins(int group, u32 vendor) {
    int first, n = children(group, &first);
    for (int pin = first; pin < first + n && !hd.error; pin++) {
        u32 widget = param(pin, HD_WIDGET);
        // All converters with a matching tag can listen to the same
        // outbound data, even an unselected digital output. Include
        // every advertised DAC, even after the route table fills.
        if (widget && !(widget & 0xf00000)) {
            hd.converter_tags |= 1u << ((codec(pin, 0xf0600) >> 4) & 15);
            continue;
        }
        if (hd.routes == HD_MAX_ROUTES) continue;
        if ((widget >> 20 & 15) != 4 || (widget & 512) || !(widget & 256)) continue;
        u32 cap = param(pin, HD_PIN_CAP);
        if (!(cap & 16)) continue;
        u32 config = codec(pin, 0xf1c00);
        int kind = config >> 20 & 15;
        if ((config >> 30) == 1 || kind > 2) continue;
        int links[HD_MAX_CONNECTIONS], pins = hd_connections(pin, links);
        if (!pins) continue;
        int selected = pins > 1 ? codec(pin, 0xf0100) & 255 : 0;
        // Prefer a detected headphone, then an internal speaker, then
        // front line-out. Never trigger a potentially slow impedance probe.
        int plugged = (cap & 4) && !(cap & 2) && !(config & 0x100) && (codec(pin, 0xf0900) >> 31);
        int score = (kind == 2 && plugged ? 64 : kind == 1 ? 48 : kind == 0 ? 32 : 16) - (config & 15);
        Route route = {.pin = pin,
                       .group = group,
                       .codec = hd.codec,
                       .kind = kind,
                       .score = score,
                       .pin_caps = cap,
                       .widget_caps = widget,
                       .vendor = vendor,
                       .pins = pins,
                       .plugged = plugged};
        u8 seen[128] = {0};
        for (int i = 0; i < pins; ++i) {
            route.index = (selected + i) % pins;
            if (!hd_trace(&route, links[route.index], first, first + n, 0, seen)) continue;
            int k = hd.routes++;
            while (k && hd.paths[k - 1].score < route.score) {
                hd.paths[k] = hd.paths[k - 1];
                --k;
            }
            hd.paths[k] = route;
            break;
        }
    }
}
static Route hd_route(u32 present) {
    hd.tag = hd.routes = 0;
    hd.converter_tags = 0;
    for (int address = 0; address < 15 && !hd.error; address++) {
        if (!(present & (1u << address))) continue;
        hd.codec = address;
        u32 vendor = param(0, 0);
        if (!vendor || vendor == 0xffffffffu) continue;
#if USE_DEVICES
        Hardware *d = hardware(hd.handle);
        if (d && !hd.routes) hw_id(d->codec, vendor >> 16, vendor);
#endif
        int first, groups = children(0, &first);
        for (int group = first; group < first + groups && !hd.error; group++)
            if ((param(group, HD_GROUP) & 255) == 1) hd_find_pins(group, vendor);
    }
    for (int tag = 1; tag < 16; ++tag) {
        if ((hd.stream_tags | hd.converter_tags) & (1u << tag)) continue;
        hd.tag = tag;
        break;
    }
    if (!hd.tag || hd.error) hd.routes = 0;
    return hd.routes ? hd.paths[0] : (Route){0};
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
static void hd_restore(void) {
    // A previous timeout must not prevent attempting the inverse commands.
    int error = hd.error;
    while (hd.undo_count) {
        hd.error = 0;
        hd_command(hd.undo[--hd.undo_count]);
        error |= hd.error;
    }
    hd.error = error;
}
static void hd_wake(int node) {
    hd_setting(node, 0xf0500, 0x70500, 15, 0);
    // HDA 1.0a, Power State control. Check PS-Error separately from
    // PS-Act. D3 on an EPSS device has a 10 ms exit budget. A function
    // group leaving D3cold can take 200 ms. Always sample after the
    // last wait and return immediately on an already active node.
    int elapsed = 0;
    while (!hd.error) {
        u32 state = codec(node, 0xf0500);
        if (hd.error) return;
        if (state & 0x100) {
            hd.power_error = L"HD Audio codec refused power state D0";
            hd.error = 1;
            return;
        }
        if (!(state & 0xf0)) return;
        if (elapsed >= 200000) {
            hd.power_error = L"HD Audio codec wake timeout";
            hd.error = 1;
            return;
        }
        int delay = elapsed < 10000 ? 500 : 2000;
        if (bs->stall(delay)) {
            hd.error = 1;
            return;
        }
        elapsed += delay;
    }
}
static void hd_unmute(int group, int node, u32 widget, int attenuate) {
    if (!(widget & 4)) return;
    u32 caps = param((widget & 8) ? node : group, HD_AMP_OUT);
    int steps = (caps >> 8) & 127, gain = min_i(caps & 127, steps);
    if (!steps && !(caps >> 31)) return;
    // Start analog DACs below 0 dB where possible. One step is
    // (StepSize + 1) quarter-decibels. Never amplify above unity.
    if (attenuate && gain) {
        int step = ((caps >> 16) & 127) + 1;
        gain -= min_i(gain / 2, 48 / step);
    }
    hd_setting(node, 0xba000, 0x3a000, 255, gain);
    hd_setting(node, 0xb8000, 0x39000, 255, gain);
}
static void hd_select_path(int group, HdStep s) {
    int selector = ((s.caps >> 20) & 15) == 3;
    if (selector && s.inputs > 1) hd_setting(s.node, 0xf0100, 0x70100, 255, s.index);
    if (s.caps & 2) {
        u32 caps = param((s.caps & 8) ? s.node : group, HD_AMP_IN);
        int gain = min_i((caps >> 8) & 127, caps & 127);
        for (int i = 0; i < s.inputs; ++i) {
            if (i != s.index && (selector || !(caps >> 31))) continue;
            // Keep the gain of muted inputs. The command index occupies
            // different bits in GET and SET amplitude verbs.
            for (int side = 0; side < 2; ++side) {
                u32 read = (side ? 0xb0000 : 0xb2000) | i;
                u32 write = (side ? 0x35000 : 0x36000) | (i << 8);
                u32 value = i == s.index ? (u32)gain : 128 | (codec(s.node, read) & 127);
                hd_setting(s.node, read, write, 255, value);
            }
        }
    }
    hd_unmute(group, s.node, s.caps, 0);
}
static void hd_connect(Route route) {
    hd.power_error = 0;
    hd.codec = route.codec;
    hd_wake(route.group);
    if (route.dac_caps & 1024) hd_wake(route.dac);
    for (int i = route.count - 1; i >= 0; --i)
        if (route.path[i].caps & 1024) hd_wake(route.path[i].node);
    if (route.widget_caps & 1024) hd_wake(route.pin);
    if (route.pins > 1) hd_setting(route.pin, 0xf0100, 0x70100, 255, route.index);
    for (int i = route.count - 1; i >= 0; --i)
        hd_select_path(route.group, route.path[i]);
    hd_setting(route.dac, 0xa0000, 0x20000, 65535, route.format);
    hd_setting(route.dac, 0xf0600, 0x70600, 255, hd.tag << 4);
    hd_unmute(route.group, route.dac, route.dac_caps, route.count > 0);
    hd_unmute(route.group, route.pin, route.widget_caps, 0);
    int headphone = route.kind == 2 && (route.pin_caps & 8);
    hd_setting(route.pin, 0xf0700, 0x70700, 255, headphone ? 0xc0 : 0x40);
    if (route.pin_caps & 65536) {
        u32 current = codec(route.pin, 0xf0c00) & 7;
        hd_setting(route.pin, 0xf0c00, 0x70c00, 7, current | 2);
    }
}
