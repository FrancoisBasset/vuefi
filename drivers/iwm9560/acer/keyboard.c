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

int translate_key(int code, int fr) {
    static int extended, shifts, alt, skip, held;
    if (code < 0 || code > 255) {
        if (code == -2) shifts = alt = extended = skip = held = 0;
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
    if (!ext && (code == 42 || code == 54)) {
        int mask = code == 42 ? 1 : 2;
        if (released)
            shifts &= ~mask;
        else
            shifts |= mask;
    }
    // A held Enter must not select and confirm an open network in the
    // same stroke. Keep typematic repeat for arrows, letters and deletion.
    int latch = code == 28 ? 1 : !ext && code == 60 ? 2 : !ext && code == 62 ? 4 : 0;
    if (released) {
        held &= ~latch;
        return 0;
    }
    if (held & latch) return 0;
    held |= latch;
    if (code == 28) return 13;
    if (ext) {
        if (code == 72) return UP;
        if (code == 80) return DOWN;
        if (code == 73) return PAGE_UP;
        if (code == 81) return PAGE_DOWN;
        return code == 53 ? '/' : 0;
    }
    if (code == 1) return 27;
    if (code == 14) return 8;
    if (code == 15) return DOWN;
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
