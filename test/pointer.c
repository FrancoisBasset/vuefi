// Device-independent tests for the actual firmware input code.
#include <assert.h>
#define USE_ROUTER 1
#include "base.h"
#include "efi.h"
#include "pointer.h"

static Motion report;
static int split_reads, direct_connected;
static Pointer splitter, mouse;

static Status read_report(Pointer *device, Motion *m) {
    if (device == &splitter) ++split_reads;
    *m = report;
    return 0;
}
static Status get_interface(Handle h, const Guid *type, void **iface) {
    assert(type == &pointer_id);
    if (h == &mouse && !direct_connected) return 1;
    *iface = h;
    return 0;
}
static Status list_mice(u32 search, const Guid *type, void *key, u64 *total, Handle **list) {
    static Handle handles[] = {&splitter, &mouse};
    if (type != &pointer_id) return 1;
    *total = direct_connected ? 2 : 1;
    *list = handles;
    return 0;
}
static Status free_list(void *list) {
    return 0;
}
static void relative_positions(void) {
    static PointerMode scaled = {65536, 65536, 65536, 1, 1}, native = {8, 4, 0, 1, 1};
    static Boot boot = {.protocol = get_interface, .handles = list_mice, .free = free_list};
    static System system = {.input_handle = &splitter};
    bs = &boot;
    st = &system;
    splitter = (Pointer){.read = read_report, .mode = &scaled};
    mouse = (Pointer){.read = read_report, .mode = &native};
    Cursor c = {.x = 640, .y = 400};
    pointers();
    report = (Motion){-8192, 16384, -8192};
    assert(read_mouse(&c) && c.x == 639 && c.y == 402 && c.wheel == -1);
    report = (Motion){8192, -16384, 8192};
    assert(read_mouse(&c) && c.x == 640 && c.y == 400 && c.wheel == 1);
    // Apply gain after normalizing the console's counts, never to the wheel.
    report = (Motion){-77 * 8192, 52 * 8192, 8 * 8192};
    assert(read_mouse(&c) && c.x == 486 && c.y == 504 && c.wheel == 8);
    report = (Motion){77 * 8192, -52 * 8192};
    assert(read_mouse(&c) && c.x == 640 && c.y == 400);

    // Both signs accumulate independently, even across a protocol notification.
    report = (Motion){2048, -2048};
    assert(!read_mouse(&c));
    pointers();
    assert(!read_mouse(&c));
    assert(!read_mouse(&c));
    assert(read_mouse(&c) && c.x == 641 && c.y == 399);
    report = (Motion){-4096, 4096};
    assert(!read_mouse(&c));
    report = (Motion){4096, -4096, 0, 1};
    assert(read_mouse(&c) && c.pressed && c.down && c.x == 641 && c.y == 399);
    assert(!read_mouse(&c));
    report = (Motion){0};
    assert(read_mouse(&c) && !c.pressed && !c.down);

    // A direct device and its console relay must not alternate on each read.
    direct_connected = 1;
    pointers();
    split_reads = 0;
    report = (Motion){-1, 1, 4, 1};
    assert(read_mouse(&c) && c.x == 640 && c.y == 400 && !c.wheel && c.pressed);
    assert(read_mouse(&c) && c.x == 639 && c.y == 401 && !c.pressed && c.down);
    direct_connected = 0;
    assert(read_mouse(&c) && !c.down && !split_reads);
    report = (Motion){8192, -8192};
    assert(read_mouse(&c) && c.x == 640 && c.y == 400 && split_reads == 1);
}

static void relative_limits(void) {
    RelativeAxis x = {0}, y = {0};
    assert(relative_axis(&x, 1, 16) == 0);
    assert(relative_axis(&y, 1, 16) == 0);
    assert(relative_axis(&x, -1, 16) == 0);
    assert(relative_axis(&y, 1, 16) == 1);
    assert(relative_axis(&x, 1, 16) == 0);
    assert(relative_axis(&x, 3, 32) == 0); // discard stale fractions on mode changes
    assert(relative_axis(&x, 2147483647, 0) == 0);
    assert(relative_axis(&x, 2147483647, 65536) == 262143);
    assert(relative_axis(&x, -2147483647 - 1, 65536) == -262143);
    assert(relative_axis(&x, -2147483647 - 1, ~0ULL) == 0);
}

static void sensitivity(void) {
    PointDevice device = {0};
    Cursor c = {.x = 640, .y = 400};
    // Half a pixel of gain is carried over, independently for both signs.
    assert(update_cursor(&c, &device, (Sample){3, -3}) && c.x == 643 && c.y == 397);
    assert(update_cursor(&c, &device, (Sample){-1, 1}) && c.x == 642 && c.y == 398);
    assert(update_cursor(&c, &device, (Sample){3, -3}) && c.x == 646 && c.y == 394);
    assert(update_cursor(&c, &device, (Sample){-6, 6}) && c.x == 636 && c.y == 404);
    assert(update_cursor(&c, &device, (Sample){8, -1}) && c.x == 652 && c.y == 402);
    // Even an extreme report can only move 1/4 of the short side.
    assert(update_cursor(&c, &device, (Sample){-2147483647 - 1, 1073741824}));
    assert(c.x == 452 && c.y == 502);
    assert(update_cursor(&c, &device, (Sample){2147483647, -2147483647}));
    assert(c.x == 652 && c.y == 302);
    assert(update_cursor(&c, &device, (Sample){.x = 1279, .y = 799, .absolute = 1}));
    assert(c.x == 1279 && c.y == 799);
    assert(!update_cursor(&c, &device, (Sample){100, 100}));
    assert(update_cursor(&c, &device, (Sample){-1, -1}) && c.x == 1278 && c.y == 798);

    const int screens[][3] = {
        {800, 600, 15}, {1280, 800, 20}, {1920, 1080, 30}, {1080, 1920, 30}, {3840, 2160, 40}};
    for (int i = 0; i < COUNT(screens); ++i) {
        sys.width = screens[i][0];
        sys.height = screens[i][1];
        c = (Cursor){.x = 100, .y = 100};
        assert(update_cursor(&c, &device, (Sample){10, -10}));
        assert(c.x == 100 + screens[i][2] && c.y == 100 - screens[i][2]);
        assert(update_cursor(&c, &device, (Sample){-10, 10}) && c.x == 100 && c.y == 100);
        assert(update_cursor(&c, &device, (Sample){1, -2}) && c.x == 101 && c.y == 98);
    }
    sys.width = 1280;
    sys.height = 800;
}

static void tune(void) {
    PointDevice device = {0};
    Cursor c = {.x = 640, .y = 400};
    pointer_tune(50, 0);
    assert(!update_cursor(&c, &device, (Sample){1, -1}));
    assert(update_cursor(&c, &device, (Sample){1, -1}) && c.x == 641 && c.y == 399);
    pointer_tune(200, 0);
    assert(update_cursor(&c, &device, (Sample){8, -4}) && c.x == 657 && c.y == 391);
    pointer_tune(200, 200);
    assert(update_cursor(&c, &device, (Sample){8, -4}) && c.x == 705 && c.y == 367);
    assert(update_cursor(&c, &device, (Sample){.x = 640, .y = 400, .absolute = 1}) && c.x == 640 &&
           c.y == 400);
    pointer_tune(500, 300);
    assert(update_cursor(&c, &device, (Sample){2147483647, -2147483647}) && c.x == 840 && c.y == 200);
    pointer_tune(100, 100);
}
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
    assert(update_cursor(&c, &device, (Sample){-77, 52, 0, 1, 0}));
    assert(c.visible && c.x == 486 && c.y == 504 && c.pressed && c.down);
    assert(!update_cursor(&c, &device, (Sample){.left = 1}));
    assert(update_cursor(&c, &device, (Sample){6, 3, 0, 1, 0}));
    assert(!c.pressed && c.down);
    assert(update_cursor(&c, &device, (Sample){0}));
    assert(!c.pressed && !c.down);
    assert(update_cursor(&c, &device, (Sample){.left = 1, .absolute = 1}));
    assert(c.x == 0 && c.y == 0 && c.pressed);
    assert(update_cursor(&c, &device, (Sample){2147483647, -2147483647, -1, 0, 0}));
    assert(c.x == 200 && c.y == 0 && c.wheel == -1);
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
    PointDevice device = {0};
    Cursor c = {.x = 640, .y = 400};
    assert(update_cursor(&c, &device, s));
    assert(c.x == 440 && c.y == 535 && c.wheel == -1 && c.pressed);
    for (int i = 2; i < COUNT(packet); ++i)
        packet[i] = 0;
    packet[1] = 8; // Button 4, stationary.
    assert(hid_sample(&layout, packet, 6, &s) && s.side == 1);
    assert(update_cursor(&c, &device, s) && cursor_button(&c) == 6);
    assert(!update_cursor(&c, &device, s)); // a held button is not a second press
    packet[1] = 0;
    assert(hid_sample(&layout, packet, 6, &s) && !update_cursor(&c, &device, s));
    packet[1] = 16;
    assert(hid_sample(&layout, packet, 6, &s) && s.side == 2);
    assert(update_cursor(&c, &device, s) && cursor_button(&c) == 7);
    assert(hid_sample(&hid_boot_mouse, packet + 1, 3, &s) && !s.side);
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
    relative_positions();
    relative_limits();
    sensitivity();
    tune();
    absolute_positions();
    buttons();
    mouse_descriptor();
    tablet_descriptor();
    return 0;
}
