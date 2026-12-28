/* SPDX-License-Identifier: GPL-2.0-only */
#pragma once
#include "native.h"
#include "net/stack.h"
#include "net/decode.h"
void *memcpy(void *, const void *, size_t);
void *memset(void *, int, size_t);
int memcmp(const void *, const void *, size_t);
size_t strlen(const char *);
#include "net/profile.h"

enum { UP = 256, DOWN, RESCAN, LAYOUT, EXIT_KEY, PAGE_UP, PAGE_DOWN, INVALID_CHAR };
enum { ROWS = 8, IDLE_MS = 300000 };
typedef enum { SEARCH, CHOOSE, CONFIRM, ASSOCIATING, CONNECTED, FAILURE, TURN_OFF } Phase;
typedef struct {
    Ssid ssid;
    int kind;
    u8 quality;
} Network;
typedef struct {
    Phase phase;
    int redraw, fr, count, selected, length, retry, has_ip, no_dhcp;
    u32 since, activity;
    Text message;
    Network list[NET_MAX];
    WirelessProfile target;
    NetAddress address;
} Station;

extern Station station;
int translate_key(int code, int fr);
void station_start(void);
void station_tick(int key);
void station_close(void);
