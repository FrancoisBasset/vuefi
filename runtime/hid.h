#pragma once
// USB HID 1.11, §6.2.2. Read only the fields of a mouse/pointer collection.
// The report layout comes from the device, not a vendor ID or packet length.
typedef struct {
    int bit, size, low, high, relative;
} HidField;
typedef struct {
    HidField x, y, left, wheel, right, back, forward;
    int id, bytes;
} HidReport;
typedef struct {
    u32 page, size, count, id;
    int low, high;
} HidGlobals;

// USB HID 1.11 Appendix B.2. Only the first three bytes are portable.
static const HidReport hid_boot_mouse = {.x = {8, 8, -127, 127, 1},
                                         .y = {16, 8, -127, 127, 1},
                                         .left = {0, 1, 0, 1, 0},
                                         .right = {1, 1, 0, 1, 0},
                                         .bytes = 3};

static int hid_signed(u32 value, int bits) {
    u32 sign = 1u << (bits - 1);
    return (int)((value ^ sign) - sign);
}
static u32 hid_usage(u32 page, u32 value, int bytes) {
    return bytes == 4 ? value : (page << 16) | value;
}
static int hid_layout(const u8 *data, int length, HidReport *out) {
    HidGlobals g = {0}, stack[4];
    int top = 0, depth = 0, mouse = 0, used = 0;
    u32 usages[16], first = 0, last = 0;
    // Keep a separate bit position for each report ID, including constant
    // padding and unrelated collections sharing that ID.
    u16 offsets[256] = {0};
    HidReport reports[4] = {0};
    int layouts = 0;
    for (int pos = 0; pos < length;) {
        u8 prefix = data[pos++];
        int size = prefix & 3;
        if (size == 3) size = 4;
        if (prefix == 0xfe || size > length - pos) return 0;
        u32 value = 0;
        for (int i = 0; i < size; ++i)
            value |= (u32)data[pos++] << (8 * i);
        int signed_value = size ? hid_signed(value, size * 8) : 0;
        switch (prefix & 0xfc) {
        case 0x04:
            g.page = value;
            break;
        case 0x14:
            g.low = signed_value;
            break;
        case 0x24:
            g.high = g.low < 0 ? signed_value : (int)value;
            break;
        case 0x74:
            g.size = value;
            break;
        case 0x84:
            if (!value || value > 255) return 0;
            g.id = value;
            break;
        case 0x94:
            g.count = value;
            break;
        case 0xa4:
            if (top == COUNT(stack)) return 0;
            stack[top++] = g;
            break;
        case 0xb4:
            if (!top) return 0;
            g = stack[--top];
            break;
        case 0x08:
            if (used < COUNT(usages)) usages[used++] = hid_usage(g.page, value, size);
            break;
        case 0x18:
            first = hid_usage(g.page, value, size);
            break;
        case 0x28:
            last = hid_usage(g.page, value, size);
            break;
        case 0xa0: // Only a top-level Generic Desktop mouse or pointer application.
            if (!depth && value == 1 && used && (usages[0] == 0x10002 || usages[0] == 0x10001)) mouse = 1;
            ++depth;
            break;
        case 0xc0:
            if (!depth) return 0;
            if (!--depth) mouse = 0;
            break;
        case 0x80: {
            // Some mice explicitly describe zero bits of constant padding.
            if (!g.count && (value & 1)) break;
            if (!g.size || g.size > 32 || !g.count || g.count > 512) return 0;
            int start = offsets[g.id];
            if (start + g.size * g.count > 512) return 0;
            offsets[g.id] += g.size * g.count;
            if (!mouse || (value & 3) != 2 || g.size > 16) break; // data, variable
            int i = 0;
            while (i < layouts && reports[i].id != (int)g.id)
                ++i;
            if (i == COUNT(reports)) return 0;
            if (i == layouts) reports[layouts++].id = (int)g.id;
            HidReport *r = &reports[i];
            for (u32 j = 0; j < g.count; ++j) {
                u32 usage = j < (u32)used                                 ? usages[j]
                            : first && first <= last && j <= last - first ? first + j
                                                                          : 0;
                HidField f = {(int)(start + j * g.size), (int)g.size, g.low, g.high, !!(value & 4)};
                if (usage == 0x90001 && f.size == 1) r->left = f;
                if (usage == 0x90002 && f.size == 1) r->right = f;
                if (usage == 0x90004 && f.size == 1) r->back = f;
                if (usage == 0x90005 && f.size == 1) r->forward = f;
                if (usage == 0x10030) r->x = f;
                if (usage == 0x10031) r->y = f;
                if (usage == 0x10038 && f.relative) r->wheel = f;
            }
            break;
        }
        }
        if (!(prefix & 0x0c)) used = first = last = 0; // Main items consume local state.
    }
    if (depth || top) return 0;
    for (int i = 0; i < layouts; ++i) {
        HidReport r = reports[i];
        if (!r.left.size || !r.x.size || !r.y.size || r.x.relative != r.y.relative) continue;
        if (!r.x.relative && (r.x.low >= r.x.high || r.y.low >= r.y.high)) continue;
        r.bytes = (offsets[r.id] + 7) / 8 + !!r.id;
        *out = r;
        return 1;
    }
    return 0;
}

static int hid_value(const u8 *data, HidField field) {
    u32 value = 0;
    for (int i = 0; i < field.size; ++i) {
        int b = field.bit + i;
        value |= (u32)((data[b / 8] >> (b % 8)) & 1) << i;
    }
    return field.low < 0 ? hid_signed(value, field.size) : (int)value;
}
// Only consume button usages actually present in this report descriptor.
// The reserved bits in a three-byte boot packet carry no navigation data.
static int hid_side_buttons(const u8 *data, const HidReport *r) {
    return !!hid_value(data, r->back) | (!!hid_value(data, r->forward) << 1);
}
static const u8 *hid_payload(const HidReport *r, const u8 *data, int length) {
    if (!r->bytes || length < r->bytes) return 0;
    if (r->id && *data++ != r->id) return 0;
    return data;
}
