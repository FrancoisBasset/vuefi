// Device-independent tests for the actual firmware input code.
#include <assert.h>
#include "base.h"
#include "efi.h"
#include "pointer.h"

static void absolute_positions(void) {
    Sample s;
    AbsoluteMode mode = {.min_x = 50, .min_y = 100, .max_x = 1050, .max_y = 600};
    assert(absolute_sample(&mode, (Position){0, 605, 0, 1}, &s));
    assert(s.absolute && s.x == 0 && s.y == 799 && s.left);
    assert(absolute_sample(&mode, (Position){550, 350, 0, 2}, &s));
    assert(s.x == 640 && s.y == 400 && !s.left);
    mode.max_x = mode.min_x;
    assert(!absolute_sample(&mode, (Position){0}, &s));
    assert(!absolute_sample(0, (Position){0}, &s));
    assert(absolute_pixel(~0ULL / 2, ~0ULL, 8192) == 4095);
    assert(absolute_pixel(~0ULL, ~0ULL, 8192) == 8191);
    assert(absolute_pixel(99, 99, 1) == 0);
}

static void buttons(void) {
    PointDevice device = {0};
    Cursor c = {.x = 640, .y = 400};
    assert(!update_cursor(&c, &device, (Sample){0}));
    assert(update_cursor(&c, &device, (Sample){-154, 104, 0, 1, 0}));
    assert(c.visible && c.x == 486 && c.y == 504 && c.pressed && c.down);
    assert(!update_cursor(&c, &device, (Sample){.left = 1}));
    assert(update_cursor(&c, &device, (Sample){6, 3, 0, 1, 0}));
    assert(!c.pressed && c.down);
    assert(update_cursor(&c, &device, (Sample){0}));
    assert(!c.pressed && !c.down);
    assert(update_cursor(&c, &device, (Sample){.left = 1, .absolute = 1}));
    assert(c.x == 0 && c.y == 0 && c.pressed);
    assert(update_cursor(&c, &device, (Sample){2147483647, -2147483647, -1, 0, 0}));
    assert(c.x == 1279 && c.y == 0 && c.wheel == -1);
}

static void mouse_descriptor(void) {
    // Relative mouse with a report ID, eight buttons, zero-length constant
    // padding, two packed 12-bit signed axes and a vertical wheel.
    const u8 descriptor[] = {5,    1,    9,    2,    0xa1, 1,  0x85, 7,    5,    9,    0x19, 1,
                             0x29, 8,    0x15, 0,    0x25, 1,  0x95, 8,    0x75, 1,    0x81, 2,
                             0x95, 0,    0x81, 3,    5,    1,  9,    0x30, 9,    0x31, 0x16, 1,
                             0xf8, 0x26, 0xff, 7,    0x75, 12, 0x95, 2,    0x81, 6,    9,    0x38,
                             0x15, 0x81, 0x25, 0x7f, 0x75, 8,  0x95, 1,    0x81, 6,    0xc0};
    HidReport layout;
    for (int i = 0; i < COUNT(descriptor); ++i)
        assert(!hid_layout(descriptor, i, &layout));
    assert(hid_layout(descriptor, COUNT(descriptor), &layout));
    assert(layout.id == 7 && layout.bytes == 6);
    u8 packet[] = {7, 1, 0x66, 0x8f, 0x06, 0xff};
    Sample s;
    assert(!hid_sample(&layout, packet, 5, &s));
    assert(hid_sample(&layout, packet, 6, &s));
    assert(s.left && s.x == -154 && s.y == 104 && !s.absolute && s.wheel == -1);
    packet[0] = 2;
    assert(!hid_sample(&layout, packet, 6, &s));
}

static void tablet_descriptor(void) {
    // 16-bit absolute X/Y after a button and seven padding bits.
    u8 descriptor[] = {5,    1,    9,    2,    0xa1, 1,    5,  9,    9, 1,    0x75, 1,   0x95,
                       1,    0x81, 2,    0x75, 7,    0x81, 1,  5,    1, 9,    0x30, 9,   0x31,
                       0x15, 10,   0x26, 0xff, 0xff, 0x75, 16, 0x95, 2, 0x81, 2,    0xc0};
    HidReport r;
    assert(hid_layout(descriptor, COUNT(descriptor), &r));
    Sample s;
    const u8 packet[] = {1, 0, 0, 0xff, 0xff};
    assert(hid_sample(&r, packet, 5, &s));
    assert(s.absolute && s.x == 0 && s.y == 799 && s.left);
    descriptor[3] = 6; // A keyboard collection must never be treated as a mouse.
    assert(!hid_layout(descriptor, COUNT(descriptor), &r));
    const u8 iface[] = {9, 4, 1, 0};
    u8 config[] = {9, 4, 1, 0, 1, 3, 1, 2, 0, 9, 0x21, 0x10, 1, 0, 1, 0x22, 71, 0};
    assert(report_length(config, sizeof(config), iface) == 71);
    assert(!report_length(config, sizeof(config) - 1, iface));
    config[0] = 0;
    assert(!report_length(config, sizeof(config), iface));
}
int main(void) {
    sys.width = 1280;
    sys.height = 800;
    absolute_positions();
    buttons();
    mouse_descriptor();
    tablet_descriptor();
    return 0;
}
