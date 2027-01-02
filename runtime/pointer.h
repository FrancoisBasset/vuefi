#pragma once
typedef struct {
    int x, y, wheel, left, absolute, right, side;
} Sample;

#if !NET_ACER_APP || !VUEFI_DEV
// Scale the full inclusive range into the visible pixels without overflowing
// on a 64-bit EFI_ABSOLUTE_POINTER_MODE.
static int absolute_pixel(u64 value, u64 span, int extent) {
    if (!span || extent <= 1) return 0;
    if (value >= span) return extent - 1;
    while (span >> 50) {
        span >>= 1;
        value >>= 1;
    }
    return (int)((value * (extent - 1) + span / 2) / span);
}
static int absolute_sample(const AbsoluteMode *mode, Position p, Sample *s) {
    if (!mode || mode->max_x <= mode->min_x || mode->max_y <= mode->min_y) return 0;
    *s = (Sample){
        .x = absolute_pixel(p.x < mode->min_x ? 0 : p.x - mode->min_x, mode->max_x - mode->min_x, sys.width),
        .y = absolute_pixel(p.y < mode->min_y ? 0 : p.y - mode->min_y, mode->max_y - mode->min_y, sys.height),
        .left = p.buttons & 1,
        .right = (p.buttons & 2) != 0,
        .absolute = 1};
    return 1;
}

#include "usb.h"
#endif
typedef struct {
    u64 resolution;
    long long remainder;
    int extra, fraction;
} RelativeAxis;

// Simple Pointer reports counts per mm. EDK II's console can turn one USB
// count at 8 counts/mm into 8192 at 65536 counts/mm. Normalize to at most
// 8 counts/mm before applying the same sensitivity as a raw USB mouse.
static int relative_axis(RelativeAxis *axis, int delta, u64 resolution) {
    if (axis->resolution != resolution) *axis = (RelativeAxis){.resolution = resolution};
    // Zero denotes an unsupported axis. Leave room for 8 * INT32 + remainder.
    if (!resolution || resolution > (1ULL << 62)) return 0;
    if (resolution <= 8) return delta;
    long long units = 8LL * delta + axis->remainder;
    axis->remainder = units % (long long)resolution;
    return (int)(units / (long long)resolution);
}
typedef struct {
    RelativeAxis x, y, wheel;
} RelativeMotion;

// Keep the first two counts at 1:1 for precise aiming. From 2 to 8 counts
// ramp up to a gain of one display length per 640 counts, bounded to 1.5–4x.
// Use one gain for both axes to preserve direction, including at the cap.
enum { TRAVEL = 640, RAMP = 6, GAIN_SCALE = TRAVEL * RAMP };
static int boosted_axis(RelativeAxis *axis, int delta, int boost) {
    // Keep fractional gain separate so a reversal by one pixel always works.
    int extra = delta * boost + axis->extra;
    axis->extra = extra % GAIN_SCALE;
    return delta + extra / GAIN_SCALE;
}
static int scaled_axis(RelativeAxis *axis, int delta, int boost) {
    if (pointer_sensitivity == 100) return boosted_axis(axis, delta, boost);
    long long amount = (long long)delta * (GAIN_SCALE + boost) * pointer_sensitivity + axis->fraction;
    axis->fraction = amount % (GAIN_SCALE * 100);
    return (int)(amount / (GAIN_SCALE * 100));
}
static void relative_speed(RelativeMotion *motion, Sample *s) {
    // Widen before negating so even INT32_MIN is safe.
    long long x = s->x, y = s->y;
    long long ax = x < 0 ? -x : x, ay = y < 0 ? -y : y;
    long long distance = ax > ay ? ax : ay;
    if (!distance || (distance <= 2 && pointer_sensitivity == 100)) return;
    int span = clamp(max_i(sys.width, sys.height), TRAVEL * 3 / 2, TRAVEL * 4);
    int boost =
        (span - TRAVEL) * (distance >= 8 ? RAMP : max_i(0, (int)distance - 2)) * pointer_acceleration / 100;
    // Never let one bad report jump across the screen. The remaining deltas
    // are at most 2048 counts on the largest supported display.
    int limit = max_i(1, min_i(sys.width, sys.height) / 4);
    if (distance * (GAIN_SCALE + boost) * pointer_sensitivity >= (long long)limit * GAIN_SCALE * 100) {
        s->x = (int)(x * limit / distance);
        s->y = (int)(y * limit / distance);
        motion->x.extra = motion->y.extra = motion->x.fraction = motion->y.fraction = 0;
        return;
    }
    s->x = scaled_axis(&motion->x, s->x, boost);
    s->y = scaled_axis(&motion->y, s->y, boost);
}
typedef struct {
#if !NET_ACER_APP || !VUEFI_DEV
    Handle handle;
    const Guid *type;
    UsbMouse usb;
#endif
    RelativeMotion motion;
    int down, right, side;
} PointDevice;
#if !NET_ACER_APP || !VUEFI_DEV
static PointDevice devices[12];
static int device_count, next_device;
static const Guid *const pointer_types[] = {&absolute_id, &pointer_id, &usb_id};

// Check a plain notification event from the normal event loop. Closing it
// unregisters all three notifications, including when a child image exits.
static Handle watch_pointers(void) {
    Handle event = 0;
    if (bs->event(0, 0, 0, 0, &event)) return 0;
    for (int i = 0; i < COUNT(pointer_types); ++i) {
        void *registration;
        bs->notify(pointer_types[i], event, &registration);
    }
    return event;
}

// Keep the console proxy available if the last physical mouse disappears.
static void pointers(void) {
    PointDevice found[COUNT(devices)];
    int n = 0;
    for (int k = 0; k < COUNT(pointer_types); ++k) {
        const Guid *type = pointer_types[k];
        Handle *list = 0;
        u64 total = 0;
        if (bs->handles(2, type, 0, &total, &list)) continue;
        for (u64 i = 0; i < total && n < COUNT(devices); ++i) {
            Handle h = list[i];
            PointDevice d = {.handle = h, .type = type};
            void *iface = protocol(h, type);
            if (!iface) continue;
            if (type == &usb_id &&
                (protocol(h, &pointer_id) || protocol(h, &absolute_id) || !usb_mouse(iface, &d.usb)))
                continue;
            for (int j = 0; j < device_count; ++j) {
                if (devices[j].handle != h || devices[j].type != type) continue;
                d.down = devices[j].down;
                d.right = devices[j].right;
                d.side = devices[j].side;
                d.motion = devices[j].motion;
                break;
            }
            found[n++] = d;
        }
        bs->free(list);
    }
    memcpy(devices, found, n * sizeof(PointDevice));
    device_count = n;
    next_device = 0;
    sys.pointer = device_count != 0;
}
// A console splitter drains the same event queues as the individual mice.
// Alternating between them can separate a press from its release.
static int has_direct_mouse(void) {
    for (int i = 0; i < device_count; ++i)
        if (devices[i].type == &pointer_id && devices[i].handle && devices[i].handle != st->input_handle)
            return 1;
    return 0;
}
static int device_sample(PointDevice *d, Sample *s) {
    // Look up the current interface before dereferencing it. USB devices can
    // disappear while the app runs or while a child owns the console.
    if (!d->handle) return 0;
    if (d->type == &pointer_id && d->handle == st->input_handle && has_direct_mouse()) return 0;
    void *iface = protocol(d->handle, d->type);
    if (!iface) {
        d->handle = 0;
        if (!d->down && !d->right) return 0;
        *s = (Sample){0}; // Release the button if unplugged while pressed.
        return 1;
    }
    if (d->type == &absolute_id) {
        Absolute *a = iface;
        Position p = {0};
        return !a->read(a, &p) && absolute_sample(a->mode, p, s);
    }
    if (d->type == &pointer_id) {
        Pointer *p = iface;
        Motion m = {0};
        if (p->read(p, &m)) return 0;
        const PointerMode *mode = p->mode;
        *s = (Sample){.x = relative_axis(&d->motion.x, m.dx, mode ? mode->resolution_x : 8),
                      .y = relative_axis(&d->motion.y, m.dy, mode ? mode->resolution_y : 8),
                      .wheel = relative_axis(&d->motion.wheel, m.dz, mode ? mode->resolution_z : 8),
                      .left = !!m.left,
                      .right = !!m.right};
        return 1;
    }
    return usb_sample(iface, &d->usb, s);
}
#endif

typedef struct {
    int x, y, visible, down, pressed, wheel, context, absolute, right, navigate;
} Cursor;
static int cursor_button(const Cursor *c) {
    if (c->context) return 3;
    if (c->right) return 4;
    if (c->pressed) return 1;
    if (c->down) return 2;
#if USE_ROUTER
    if (c->navigate == 1) return 6;
    if (c->navigate == 2) return 7;
#endif
    return 0;
}
static int update_cursor(Cursor *c, PointDevice *device, Sample s) {
    if (!s.absolute) relative_speed(&device->motion, &s);
    int x = s.absolute ? s.x : c->x + s.x;
    int y = s.absolute ? s.y : c->y + s.y;
    x = clamp(x, 0, sys.width - 1);
    y = clamp(y, 0, sys.height - 1);
#if USE_ROUTER
    // Detect a rising edge per device, including a press without motion.
    c->navigate = s.side & ~device->side;
    device->side = s.side;
#endif
    if (c->x == x && c->y == y && s.left == device->down && s.right == device->right && !s.wheel &&
        !c->navigate && (c->visible || !s.absolute))
        return 0;
    c->x = x;
    c->y = y;
    c->visible = 1;
    c->wheel = clamp(s.wheel, -16, 16);
    c->context = s.right && !device->right;
    c->absolute = s.absolute;
    c->right = s.right;
    device->right = s.right;
    c->pressed = s.left && !device->down;
    c->down = device->down = s.left;
    return 1;
}
#if !NET_ACER_APP || !VUEFI_DEV
static int read_mouse(Cursor *c) {
    for (int i = 0; i < device_count; ++i) {
        PointDevice *d = &devices[next_device];
        next_device = (next_device + 1) % device_count;
        Sample sample;
        if (device_sample(d, &sample) && update_cursor(c, d, sample)) return 1;
    }
    return 0;
}
#endif
