// SPDX-License-Identifier: MIT
// The same decision logic runs on hardware and with synthetic inputs.
// Only the caller supplies the five post-handoff primitives.
#pragma once
static int valid_gp(u32 gp) {
    return gp && gp != 0xffffffffU && (gp & ~15U) != 0xa5a5a5a0U && (gp & ~15U) != 0x5a5a5a50U;
}
static int allowed(u32 gp) {
    return valid_gp(gp) && (gp & 0x08000000U);
}

typedef struct {
    u64 us;
    u32 gp;
    u16 pm;
    int seen;
} Sample;
typedef enum { PASSIVE, ACTIVE, DELAYED, STARTUP } Trial;
typedef enum {
    UNCERTAIN,
    OPEN_BEFORE,
    MODE_BEFORE,
    CONTROL_LOW,
    NO_ACK,
    STILL_LOW,
    UNSTABLE,
    OPEN_AFTER,
    SAME_SAMPLE
} Verdict;
typedef struct {
    Trial trial;
    u32 pre_gp;
    Sample entry, before, returned, ack, opened, last;
    u64 mark, gap, high_since;
    unsigned count, transitions;
    int requested, incomplete, mode_lost, ever_low_again;
    Verdict result;
} Trace;
static u64 now_us(void);
static int wait_until(u64 deadline);
static u16 read_pm(void);
static u32 read_gp(void);
static void enable_acpi(void);

static int sample(Trace *t) {
    Sample s = {0};
    s.pm = read_pm();
    s.gp = read_gp();
    s.us = now_us();
    s.seen = 1;
    // Do not mistake a floating port or a pending sleep for a valid mode.
    if (!valid_gp(s.gp) || s.pm == 0xffff || (s.pm & 0x2000) || s.us > 30000000 ||
        (t->last.seen && s.us < t->last.us)) {
        t->incomplete = 1;
        return 0;
    }
    if (t->last.seen) {
        u64 gap = s.us - t->last.us;
        if (gap > t->gap) t->gap = gap;
        if (allowed(s.gp) != allowed(t->last.gp)) ++t->transitions;
    }
    if (s.pm & 1) {
        if (!t->ack.seen) t->ack = s;
    } else if (t->ack.seen)
        t->mode_lost = 1;
    if (allowed(s.gp)) {
        if (!t->opened.seen) t->opened = s;
        if (!t->last.seen || !allowed(t->last.gp)) t->high_since = s.us;
    } else if (t->opened.seen)
        t->ever_low_again = 1;
    t->last = s;
    t->count++;
    return 1;
}

// The same minimum applies at early exit and at the hard deadline, even
// if the radio was already on before the first ACPI acknowledgement.
static int confirmed_for_100ms(const Trace *t) {
    return t->ack.seen && t->opened.seen && (t->last.pm & 1) && allowed(t->last.gp) &&
           t->ack.us <= t->last.us && t->last.us - t->ack.us >= 100000 && t->high_since <= t->last.us &&
           t->last.us - t->high_since >= 100000;
}

// Nominal period 1 ms. Diagnostic trials always take the full window.
// Only the application can draw frames in the post-request window.
// No boot services or NIC writes are permitted until qualification.
static int window(Trace *t, u64 span, void (*progress)(void)) {
    u64 end = t->last.us + span;
    for (unsigned n = 0; t->last.us < end; ++n) {
        u64 next = t->last.us + 1000;
        if (n > span / 1000 + 1 || !wait_until(next > end ? end : next) || !sample(t)) {
            t->incomplete = 1;
            return 0;
        }
        if (t->trial == STARTUP && t->returned.seen) {
            if (confirmed_for_100ms(t)) break;
            if (progress) progress();
        }
    }
    return 1;
}

static Verdict classify(const Trace *t) {
    if (t->incomplete || !t->last.seen || t->mode_lost || t->gap > 100000) return UNCERTAIN;
    if (allowed(t->pre_gp) || (!t->requested && t->opened.seen)) return OPEN_BEFORE;
    if (!t->requested) {
        if (t->ack.seen) return MODE_BEFORE;
        return t->trial == PASSIVE ? CONTROL_LOW : UNCERTAIN;
    }
    if (!t->ack.seen) return NO_ACK;
    if (!t->opened.seen) return STILL_LOW;
    if (t->ever_low_again || !allowed(t->last.gp) || t->last.us - t->high_since < 100000) return UNSTABLE;
    if (t->opened.us < t->ack.us) return UNCERTAIN;
    return t->opened.us == t->ack.us ? SAME_SAMPLE : OPEN_AFTER;
}

// A verdict about timing is not sufficient permission to start a radio.
// Require sustained, valid observations and ACPI confirmation even if the
// input was already high. Never use a fixed delay as evidence of success.
static inline int stable_radio(const Trace *t) {
    return t->result == classify(t) &&
           (t->result == OPEN_AFTER || t->result == SAME_SAMPLE || t->result == OPEN_BEFORE) &&
           !t->ever_low_again && confirmed_for_100ms(t);
}

// Zero-initialized Trace. The application cannot use this path until
// ExitBootServices has succeeded. There is no retry of the ACPI request.
static void measure_with_progress(Trace *t, void (*progress)(void)) {
    if (t->requested || t->entry.seen) return;
    if (!valid_gp(t->pre_gp) || !sample(t)) {
        t->incomplete = 1;
        goto done;
    }
    t->entry = t->last;
    // Keep a short baseline and the immediate pre-command recheck at boot.
    // The 2 s and 8 s delays belong to the comparison trials only.
    u64 baseline = t->trial == STARTUP ? 10000 : t->trial == DELAYED ? 8000000 : 2000000;
    if (!window(t, baseline, NULL)) goto done;
    if (!sample(t)) goto done;
    t->before = t->last;
    t->mark = t->before.us;
    if ((t->trial == ACTIVE || t->trial == DELAYED || t->trial == STARTUP) && !allowed(t->pre_gp) &&
        !t->opened.seen && !t->ack.seen && !t->mode_lost && t->gap <= 100000) {
        // Last check on the boot processor, with interrupts disabled.
        u16 control = read_pm();
        if (control == t->before.pm && !(control & 1)) {
            t->requested = 1;
            enable_acpi();
        } else
            t->incomplete = 1;
    }
    if (!sample(t)) goto done;
    t->returned = t->last;
    window(t, 3000000, progress);
done:
    t->result = classify(t);
}
static inline void measure(Trace *t) {
    measure_with_progress(t, NULL);
}
