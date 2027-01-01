// Shared by the firmware and the development preview. No libc at either end.
#pragma once
#ifndef VUEFI_DEV
#ifdef PREVIEW
#define VUEFI_DEV 1
#else
#define VUEFI_DEV 0
#endif
#endif
typedef unsigned char u8;
typedef unsigned short u16;
typedef unsigned int u32;
typedef unsigned long long u64;
typedef __SIZE_TYPE__ usize;
typedef const u16 *Text;
#include "unicode.h"
typedef struct {
    u32 mask;
    int duration, delay, curve;
} Transition;
#if USE_MOTION
typedef struct {
    int at;
    u32 mask;
    int curve, values[MOTION_COUNT];
} AnimationStep;
typedef struct {
    int duration, delay, curve, repeats, direction, fill, count;
    const AnimationStep *steps;
} Animation;
#else
typedef void Animation;
#endif
typedef struct {
    double x, y;
    int move, closed;
} Vertex;
// Grid length codes use different units and ranges from element dimensions.
enum { TRACK_AUTO = -10001, TRACK_MIN = -10002, TRACK_MAX = -10003, TRACK_FIT = -10004 };
typedef struct {
    int from, to, weight;
} GridTrack;
typedef struct {
    int auto_fit, n;
    const GridTrack *tracks;
} Grid;
typedef struct {
    int id, x, y, w, h;
} GridArea;
typedef struct {
    int w, h, n;
    const GridArea *areas;
} GridMap;
typedef struct {
    int dx, dy, radial, n, position[8];
    u32 colors[8];
} Gradient;
typedef struct {
    int amount, unit;
} ShadowLength;
typedef struct {
    ShadowLength x, y, blur, spread;
    int inset, current;
    u32 ink;
} Shadow;
typedef struct {
    int count, inset, pad;
    const Shadow *items;
} ShadowList;
typedef struct {
    int m[9];
} Hue;
typedef struct {
    int brightness, contrast, invert, gray, saturate, sepia, blur, alpha;
    const Hue *hue;
} Backdrop;
typedef struct {
    int width, height;
    const u8 *rgba;
} Image;
typedef struct {
    int start;
    short x, y, width, height, advance;
} Glyph;
typedef struct {
    int size, bold, family;
    const Glyph *glyph;
    const u8 *alpha;
} Font;

void *memcpy(void *to, const void *from, usize count) {
    u8 *d = to;
    const u8 *s = from;
    for (usize i = 0; i < count; ++i)
        d[i] = s[i];
    return to;
}
void *memset(void *to, int byte, usize count) {
    u8 *d = to;
    for (usize i = 0; i < count; ++i)
        d[i] = (u8)byte;
    return to;
}

#define COUNT(xs) ((int)(sizeof(xs) / sizeof((xs)[0])))
#ifndef TEXT_CAP
#define TEXT_CAP 256
#endif
#define FILE_CAP 128
#define VOLUME_CAP 32
static int min_i(int a, int b) {
    return a < b ? a : b;
}
static int max_i(int a, int b) {
    return a > b ? a : b;
}
static int clamp(int x, int lo, int hi) {
    return max_i(lo, min_i(x, hi));
}
static int length(Text s) {
    int i = 0;
    while (s && s[i])
        ++i;
    return i;
}
static int equal(Text a, Text b) {
    if (!a || !b) return a == b;
    while (*a && *a == *b) {
        ++a;
        ++b;
    }
    return *a == *b;
}
static void check(int ok, Text message);
static void copy(u16 *to, Text from, int capacity) {
    int i = 0;
    while (i + 1 < capacity && from[i]) {
        to[i] = from[i];
        ++i;
    }
    check(!from[i], L"String too long");
    to[i] = 0;
}
static int divide(int a, int b) {
    check(b != 0, L"Division by zero");
    if (!b) return 0;
    return b == -1 ? -a : a / b;
}
static int modulo(int a, int b) {
    check(b != 0, L"Modulo by zero");
    return !b || b == -1 ? 0 : a % b;
}
static int index_of(int i, int count) {
    if (i >= 0 && i < count) return i;
    check(0, L"Array index out of bounds");
    return 0;
}

typedef struct {
    u16 name[TEXT_CAP];
    int directory, size, size_mib;
} FileEntry;
typedef struct {
    void *handle;
    u16 name[84], label[64], prefix[8];
    int boot, read_only, capacity, available;
} VolumeEntry;
static struct {
    Text vendor, status, audio_device, usb_audio, audio_failure;
    int audio;
    u16 version[24], clock[12], date[16], path[512];
    int width, height, memory, pointer, file_count, exit_requested;
    FileEntry files[FILE_CAP];
    int file_page, more_files;
    int volume, volume_count;
    VolumeEntry volumes[VOLUME_CAP];
} sys;
// Unrecoverable component faults stop dispatch in both modes. Keep the
// message for development only. In production, let the platform clean up
// without waiting for the user to dismiss a diagnostic screen.
#if VUEFI_DEV
static Text fault;
static void check(int ok, Text message) {
    if (!ok && !fault) fault = message;
}
#else
static int fault;
static void check(int ok, Text message) {
    if (!ok) fault = sys.exit_requested = 1;
}
#endif
#if USE_DEVICES
#include "inventory.h"
#endif
static u32 *pixels;
static void open_entry(int index);
static void parent_dir(void);
static void read_dir(void);
static void scan_volumes(void);
static void launch(Text path);
static int elapsed_time;
static void app_init(void);
static void app_mount(void);
static void app_unmount(void);
static int app_watch(void);
static int app_sync(void);
static int app_frame(int delta);
static void app_view(int action);
static void app_tick(void);
enum {
    EV_CLICK,
    EV_LOADEDMETADATA,
    EV_ERROR,
    EV_PLAY,
    EV_PAUSE,
    EV_SEEKING,
    EV_SEEKED,
    EV_TIMEUPDATE,
    EV_ENDED,
    EV_VOLUMECHANGE,
    EV_RATECHANGE,
    EV_TRACKCHANGE,
    EV_CUECHANGE,
    EV_DBLCLICK,
    EV_INPUT,
    EV_CHANGE,
    EV_FOCUS,
    EV_BLUR,
    EV_SUBMIT,
    EV_RESET,
    EV_INVALID,
    EV_KEYDOWN,
    EV_KEYUP,
    EV_KEYPRESS,
    EV_MOUSEENTER,
    EV_MOUSELEAVE,
    EV_MOUSEMOVE,
    EV_MOUSEDOWN,
    EV_MOUSEUP,
    EV_WHEEL,
    EV_SCROLL,
    EV_CONTEXTMENU,
    EV_TOGGLE,
    EV_CLOSE,
    EV_CANCEL,
    EV_SELECT,
    EV_POINTERENTER,
    EV_POINTERLEAVE,
    EV_POINTERMOVE,
    EV_POINTERDOWN,
    EV_POINTERUP,
    EV_MOUSEOVER,
    EV_MOUSEOUT,
    EV_ANIMATIONSTART,
    EV_ANIMATIONEND,
    EV_ANIMATIONITERATION,
    EV_TRANSITIONSTART,
    EV_TRANSITIONEND,
    EV_COPY,
    EV_CUT,
    EV_PASTE,
    EV_DRAGSTART,
    EV_DRAG,
    EV_DRAGENTER,
    EV_DRAGOVER,
    EV_DRAGLEAVE,
    EV_DROP,
    EV_DRAGEND,
    EV_TOUCHSTART,
    EV_TOUCHMOVE,
    EV_TOUCHEND,
    EV_LOAD,
    EV_POINTERCANCEL
};
#define LISTEN(e) (1ULL << (e))
enum {
    ACT_FOCUS,
    ACT_BLUR,
    ACT_CLICK,
    ACT_SHOW,
    ACT_MODAL,
    ACT_CLOSE,
    ACT_RESET,
    ACT_SUBMIT,
    ACT_REPORT,
    ACT_CHECK,
    ACT_SELECT,
    ACT_RANGE,
    ACT_COPY,
    ACT_CUT,
    ACT_PASTE,
    ACT_SCROLL,
    ACT_SCROLL_BY,
    ACT_SCROLL_TO,
    ACT_SCROLL_LEFT,
    ACT_SCROLL_TOP
};
_Static_assert(EV_POINTERCANCEL < 64, "listener mask capacity");
enum { MOD_SHIFT = 1, MOD_CTRL = 2, MOD_ALT = 4, MOD_META = 8 };
static u16 clipboard[TEXT_CAP];
#if USE_SELECTION
static u16 selection_text[TEXT_CAP];
static int selection_truncated;
#endif
static int pointer_sensitivity = 100, pointer_acceleration = 100;
static void pointer_tune(int sensitivity, int acceleration) {
    check(sensitivity >= 10 && sensitivity <= 500 && acceleration >= 0 && acceleration <= 300,
          L"Pointer settings outside 10..500 / 0..300");
    if (!fault) {
        pointer_sensitivity = sensitivity;
        pointer_acceleration = acceleration;
    }
}
static struct {
    u64 target;
    int modifiers, repeat, buttons, touch, selection_start, selection_end;
    u16 drag_id[TEXT_CAP], drag_value[TEXT_CAP];
    int handled, prevent, stop, button, number, index, checked, keycode, x, y, local_x, local_y, delta,
        delta_x;
    u16 key[24], value[TEXT_CAP], id[TEXT_CAP], name[TEXT_CAP], receiver_id[TEXT_CAP],
        receiver_name[TEXT_CAP];
} ev;
static int event_kind;
static u64 event_receiver;

// Reserved keys are above the BMP. Printable characters use their UTF-16 value.
enum { KEY_UP = 65536, KEY_DOWN, KEY_LEFT, KEY_RIGHT, KEY_ESCAPE };
enum { KEY_PAGE_UP = 65541, KEY_PAGE_DOWN, KEY_HOME, KEY_END, KEY_DELETE, KEY_INSERT, KEY_F1 };
enum { KEY_TAB = 9, KEY_BACKSPACE = 8, KEY_ENTER = 13, KEY_SPACE = 32 };

// Temporary results live until the next render pass. Persistent refs own their data.
static u16 strings[16384];
static int next_string;
static Text concat(Text left, Text right) {
    int a = length(left), b = length(right);
    if (next_string + a + b + 1 > COUNT(strings)) {
        check(0, L"Too many temporary strings");
        return L"";
    }
    u16 *s = strings + next_string;
    next_string += a + b + 1;
    memcpy(s, left, a * sizeof(u16));
    memcpy(s + a, right, (b + 1) * sizeof(u16));
    return s;
}
#if USE_REMOTE
typedef struct NetSource NetSource;
#endif
typedef struct {
    void *handle;
    u64 size;
#if USE_REMOTE
    NetSource *remote;
#endif
#if (USE_MOVIE || USE_M4A) && !defined(PREVIEW)
    u16 part_name[TEXT_CAP];
    u32 part_bytes, current_part;
#endif
#if USE_HOST_FILES
    int range_id;
#endif
} Reader;
#if USE_REMOTE
static NetSource *remote_acquire(Text url);
static void remote_release(NetSource *s);
static int remote_read(NetSource *s, u64 offset, u32 count, void *target);
static int remote_prepare(NetSource *s, Reader *r, u32 resident_limit);
static Text remote_error(NetSource *s);
static int remote_waiting(NetSource *s);
#if USE_REMOTE_MEDIA
static u64 remote_metric(NetSource *s, int field);
static void remote_hint(NetSource *s, u64 offset);
static void remote_seek(NetSource *s);
#endif
#endif
static int reader_open(Reader *r, Text path);
static int reader_read(Reader *r, u64 offset, u32 bytes, void *out);
static void reader_close(Reader *r);
#if USE_PACKAGED
typedef struct {
    Text path;
    const u8 *data;
    u64 size;
#if USE_HOST_FILES
    int range_id;
#endif
} Packaged;
#endif
#include "volumes.h"
