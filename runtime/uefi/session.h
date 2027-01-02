// SPDX-License-Identifier: MIT
#pragma once
#include "services.h"
#include "../net/stack.h"

// Private x64 interface between two separately loaded EFI applications.
// The parent publishes this on its own handle only for the lifetime of
// StartImage. The child saves the negotiated callbacks BEFORE the handoff.
// Neither side looks up protocols once boot services have ended.
static const Guid session_id = {0x7f4ec562, 0x9252, 0x462e, {0xa8, 0x0b, 0xdf, 0x13, 0xed, 0x13, 0x38, 0x53}};
// A production parent must never enter a companion's development picker.
// The production address callback also returns -1 for a failed connection.
#if VUEFI_DEV
enum { SESSION_ABI = 8 };
#else
enum { SESSION_ABI = 9 };
#endif
enum { SESSION_STOP = 5, SESSION_PAUSE, SESSION_RUN, SESSION_ENTER };
// One sample per step. Buttons are levels, displacement is consumed once.
typedef struct {
    int connected, dx, dy, left, right, wheel, side;
} SessionMouse;
typedef struct {
    volatile u32 *base;
    u32 width, height, stride, swap;
    Time clock;
    u32 (*millis)(void);
    int (*address)(NetAddress *out);
    void (*start)(int id, const char *host, u16 port);
    void (*stop)(int id);
    int (*status)(int id);
    int (*read)(int id, u8 *dest, unsigned bytes);
    int (*write)(int id, const u8 *data, unsigned bytes);
    SessionMouse mouse;
    // The F8 screen owns the framebuffer while the app keeps running.
    int mouse_info;
} SessionLink;
typedef struct {
    u32 version, bytes;
    Handle child;
    // prepare runs with boot services. After the handoff the station owns
    // the event loop. Each call handles at most one frame of the parent.
    int (*prepare)(u32 width, u32 height);
    int (*step)(const SessionLink *link, int state, Key key, u32 modifiers);
} SessionClient;
_Static_assert(sizeof(SessionClient) == 32, "SessionClient ABI");
