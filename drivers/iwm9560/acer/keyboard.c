/* SPDX-License-Identifier: GPL-2.0-only */
// Read the built-in AT keyboard (i8042 translated set 1). The OS loader
// cannot call SimpleTextInput after ExitBootServices. No controller writes.
#include "station.h"
static const char us[128] = {
    [2] = '1', '2', '3', '4', '5', '6', '7', '8', '9',        '0',        '-',         '=',        [16] = 'q',
    'w',       'e', 'r', 't', 'y', 'u', 'i', 'o', 'p',        '[',        ']',         [30] = 'a', 's',
    'd',       'f', 'g', 'h', 'j', 'k', 'l', ';', 39,         96,         [43] = '\\', 'z',        'x',
    'c',       'v', 'b', 'n', 'm', ',', '.', '/', [55] = '*', [57] = ' ', [71] = '7',  '8',        '9',
    '-',       '4', '5', '6', '+', '1', '2', '3', '0',        '.',        [86] = '\\'};
static const char us_shift[128] = {[2] = '!',  '@', '#', '$',        '%', '^',        '&', '*', '(',
                                   ')',        '_', '+', [26] = '{', '}', [39] = ':', 34,  '~', [43] = '|',
                                   [51] = '<', '>', '?', [86] = '|'};
static const char azerty[128] = {
    [2] = '&', 1,   34,  39,  '(', '-', 1,   '_', 1,          1,          ')',        '=',        [16] = 'a',
    'z',       'e', 'r', 't', 'y', 'u', 'i', 'o', 'p',        '^',        '$',        [30] = 'q', 's',
    'd',       'f', 'g', 'h', 'j', 'k', 'l', 'm', 1,          1,          [43] = '*', 'w',        'x',
    'c',       'v', 'b', 'n', ',', ';', ':', '!', [55] = '*', [57] = ' ', [71] = '7', '8',        '9',
    '-',       '4', '5', '6', '+', '1', '2', '3', '0',        '.',        [86] = '<'};
static const char azerty_shift[128] = {[2] = '1', '2',        '3', '4', '5',      '6',       '7',        '8',
                                       '9',       '0',        1,   '+', [26] = 1, 1,         [40] = '%', 1,
                                       [43] = 1,  [50] = '?', '.', '/', 1,        [86] = '>'};
static const char altgr[128] = {[3] = '~', '#', '{', '[', '|', 96, '\\', '^', '@', ']', '}', [27] = 1};

// Preserve modifier state across the transition from the station to the app.
// Only the application receives extended editing keys and modifier bits.
static int shifts, alt, ctrl;
enum { EDIT_SCAN = 512 };
static int decode_key(int code, int fr, int app) {
    static int extended, skip, held;
    if (code < 0 || code > 255) {
        if (code == -2) shifts = alt = ctrl = extended = skip = held = 0;
        return 0;
    }
    if (skip) {
        --skip;
        return 0;
    }
    if (code == 0xe1) {
        skip = 5;
        return 0;
    }
    if (code == 0xe0) {
        extended = 1;
        return 0;
    }
    int ext = extended;
    extended = 0;
    int released = code & 0x80;
    code &= 127;
    if (ext && code == 56) alt = !released;
    if (code == 29) {
        int mask = ext ? 2 : 1;
        if (released)
            ctrl &= ~mask;
        else
            ctrl |= mask;
        return 0;
    }
    if (!ext && (code == 42 || code == 54)) {
        int mask = code == 42 ? 1 : 2;
        if (released)
            shifts &= ~mask;
        else
            shifts |= mask;
    }
    // A held Enter must not select and confirm an open network in the
    // same stroke. Keep typematic repeat for arrows, letters and deletion.
    int latch = code == 28 ? 1 : 0;
#if !IWM_HEADLESS
    if (!ext && code == 60) latch = 2;
    if (!ext && code == 62) latch = 4;
    if (!ext && code == 66) latch = 8; // One F8 toggle per press, even across a picker transition.
#endif
    if (released) {
        held &= ~latch;
        return 0;
    }
    if (held & latch) return 0;
    held |= latch;
    if (code == 28) return 13;
    if (ext) {
        if (app) {
            static const u8 edit[13] = {5, 1, 9, 0, 4, 0, 3, 0, 6, 2, 10, 7, 8};
            if (code >= 71 && code <= 83 && edit[code - 71]) return EDIT_SCAN + edit[code - 71];
        }
        if (code == 72) return UP;
        if (code == 80) return DOWN;
        if (code == 73) return PAGE_UP;
        if (code == 81) return PAGE_DOWN;
        return code == 53 ? '/' : 0;
    }
    if (code == 1) return 27;
    if (code == 14) return 8;
    if (code == 15) return app ? 9 : DOWN;
    if (app && code >= 59 && code <= 68) return EDIT_SCAN + code - 48;
    if (app && (code == 87 || code == 88)) return EDIT_SCAN + code - 66;
    if (code == 60) return LAYOUT;
    if (code == 62) return RESCAN;
    if (code == 68) return EXIT_KEY;
    int key = (fr ? azerty : us)[code];
    if (alt && fr)
        key = altgr[code];
    else if (shifts) {
        int symbol = (fr ? azerty_shift : us_shift)[code];
        if (symbol)
            key = symbol;
        else if (key >= 'a' && key <= 'z')
            key -= 32;
    }
    return key == 1 ? INVALID_CHAR : key;
}
int translate_key(int code, int fr) {
    return decode_key(code, fr, 0);
}
#ifdef IWM_APP
void application_key(int code, int fr, Key *key, u32 *mods) {
    int k = decode_key(code, fr, 1);
    *key = (Key){0};
    *mods = !!shifts | (ctrl ? 2 : 0) | (alt ? 4 : 0);
    if (k >= EDIT_SCAN)
        key->scan = k - EDIT_SCAN;
    else if (k > 0 && k < 128)
        key->character = k;
}
#endif
