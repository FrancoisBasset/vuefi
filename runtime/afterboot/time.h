// SPDX-License-Identifier: MIT
#pragma once
// Snapshot GetTime immediately before handoff. Advance the calendar with
// the station clock, including across midnight, while preserving the EFI
// timezone. Certificate checks must fail if the calendar is not usable.
static Time civil_time;
static u32 civil_tick;
static int session_date(Time *out, u32 now) {
    Time t = civil_time;
    static const u8 lengths[] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
    if (t.year < 2000 || t.month < 1 || t.month > 12 || !t.day || t.hour > 23 || t.minute > 59 ||
        t.second > 59 || (t.zone != 2047 && (t.zone < -1440 || t.zone > 1440)))
        return 0;
    u32 passed = (now - civil_tick) / 1000;
    u32 seconds = t.hour * 3600 + t.minute * 60 + t.second + passed;
    t.hour = (seconds / 3600) % 24;
    t.minute = (seconds / 60) % 60;
    t.second = seconds % 60;
    for (;;) {
        if (t.year > 9999) return 0;
        int leap = t.year % 4 == 0 && (t.year % 100 != 0 || t.year % 400 == 0);
        int limit = lengths[t.month - 1] + (t.month == 2 && leap);
        if (t.day > limit) return 0;
        if (seconds < 86400) break;
        seconds -= 86400;
        if (++t.day > limit) {
            t.day = 1;
            if (++t.month > 12) {
                t.month = 1;
                t.year++;
            }
        }
    }
    civil_tick += passed * 1000;
    civil_time = *out = t;
    return 1;
}
