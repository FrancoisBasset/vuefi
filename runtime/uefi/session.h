// SPDX-License-Identifier: MIT
#pragma once
#include "services.h"
#include "../net/stack.h"

// Private x64 interface between two separately loaded EFI applications.
// The parent publishes this on its own handle only for the lifetime of
// StartImage. The child saves the negotiated callbacks BEFORE the handoff.
// Neither side looks up protocols once boot services have ended.
static const Guid session_id = {0x7f4ec562, 0x9252, 0x462e, {0xa8, 0x0b, 0xdf, 0x13, 0xed, 0x13, 0x38, 0x53}};
enum { SESSION_ABI = 1, SESSION_STOP, SESSION_PAUSE, SESSION_RUN };
typedef struct {
    volatile u32 *base;
    u32 width, height, stride, swap;
    Time clock;
    u32 (*millis)(void);
    // Single owner of the link. Poll services RX/TX, DHCP, TCP timers,
    // the radio switch and the AT keyboard, including during TLS setup.
    int (*poll)(Key *key, u32 *modifiers);
    int (*address)(NetAddress *out);
    void (*start)(int id, const char *host, u16 port);
    void (*stop)(int id);
    int (*status)(int id);
    int (*read)(int id, u8 *dest, unsigned bytes);
    int (*write)(int id, const u8 *data, unsigned bytes);
} SessionLink;
typedef struct {
    u32 version, bytes;
    Handle child;
    // prepare runs with boot services, run only after successful handoff.
    int (*prepare)(u32 width, u32 height);
    int (*run)(const SessionLink *link);
} SessionClient;
_Static_assert(sizeof(SessionClient) == 32, "SessionClient ABI");
