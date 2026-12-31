// SPDX-License-Identifier: MIT
// Host-only decision tests. No UEFI entry point, port I/O or PCI access.
#include <assert.h>
#include <stdio.h>
#include "types.h"
#include "measure.h"

enum { LOW = 0x00040000, HIGH = 0x08040000 };
#define NEVER UINT64_MAX
typedef struct {
    Trial trial;
    u32 pre, bad_gp;
    u16 bad_pm, changed_control;
    u64 us, mark, request_us, handler_us;
    u64 sci_on, sci_off, rf_on, rf_off, rf_return;
    u64 bad_gp_at, bad_pm_at, freeze_at, fail_at, jump_at, jump_us;
    unsigned commands, waits, pm_reads, gp_reads, pm_at_mark, gp_at_mark;
    int last_was_low, clock_error, opens_at_final_check;
} Scenario;
static Scenario sim;
static unsigned cases;

static void reset(Trial trial) {
    u64 mark = trial == STARTUP ? 10000 : trial == DELAYED ? 8000000 : 2000000;
    sim = (Scenario){.trial = trial,
                     .pre = LOW,
                     .mark = mark,
                     .handler_us = 15,
                     .sci_on = trial == PASSIVE ? NEVER : mark + 1,
                     .sci_off = NEVER,
                     .rf_on = trial == PASSIVE ? NEVER : mark + 5000,
                     .rf_off = NEVER,
                     .rf_return = NEVER,
                     .bad_gp_at = NEVER,
                     .bad_pm_at = NEVER,
                     .freeze_at = NEVER,
                     .fail_at = NEVER,
                     .jump_at = NEVER};
}
static u64 now_us(void) {
    if (sim.clock_error && sim.us >= 10000) return 1;
    return sim.us;
}
static int wait_until(u64 deadline) {
    assert(++sim.waits < 15000);
    assert(deadline > sim.us && deadline - sim.us <= 1000);
    if (deadline >= sim.fail_at) return 0;
    if (deadline < sim.freeze_at) sim.us = deadline;
    if (deadline == sim.jump_at) sim.us += sim.jump_us;
    return 1;
}
static u16 read_pm(void) {
    assert(++sim.pm_reads < 15000);
    // At the nominal marker: final sample in window, fresh sample, then
    // an extra read of SCI_EN immediately before the optional command.
    if (sim.us == sim.mark && ++sim.pm_at_mark == 3 && sim.changed_control) return sim.changed_control;
    if (sim.us == sim.bad_pm_at) return sim.bad_pm;
    return sim.us >= sim.sci_on && sim.us < sim.sci_off;
}
static u32 read_gp(void) {
    assert(++sim.gp_reads < 15000);
    u32 v = (sim.us >= sim.rf_on && sim.us < sim.rf_off) || sim.us >= sim.rf_return ? HIGH : LOW;
    if (sim.us == sim.bad_gp_at) v = sim.bad_gp;
    if (sim.us == sim.mark && ++sim.gp_at_mark == 2 && sim.opens_at_final_check) v = HIGH;
    sim.last_was_low = v == LOW;
    return v;
}
static void enable_acpi(void) {
    // Check at the point of issue, independently of the final verdict.
    assert(sim.commands == 0 && (sim.trial == ACTIVE || sim.trial == DELAYED || sim.trial == STARTUP));
    assert(sim.us == sim.mark && sim.pre == LOW && sim.last_was_low);
    assert(sim.sci_on > sim.us && sim.rf_on > sim.us);
    assert(!sim.changed_control && sim.pm_at_mark == 3 && sim.gp_at_mark == 2);
    ++sim.commands;
    sim.request_us = sim.us;
    sim.us += sim.handler_us;
}

static Trace run(Verdict expected, unsigned commands) {
    Trace trace = {.trial = sim.trial, .pre_gp = sim.pre};
    measure(&trace);
    if (trace.entry.seen || trace.requested) {
        unsigned reads = sim.pm_reads;
        measure(&trace);
        assert(reads == sim.pm_reads);
    }
    ++cases;
    if (trace.result != expected || sim.commands != commands)
        fprintf(stderr, "case %u: verdict %d expected %d, requests %u expected %u\n", cases, trace.result,
                expected, sim.commands, commands);
    assert(trace.result == expected && sim.commands == commands && commands <= 1);
    assert(trace.requested == (int)sim.commands && sim.pm_reads >= sim.gp_reads);
    if (expected == OPEN_AFTER || expected == SAME_SAMPLE)
        assert(stable_radio(&trace));
    else if (expected != OPEN_BEFORE || !trace.ack.seen || trace.ever_low_again)
        assert(!stable_radio(&trace));
    if (sim.commands) {
        assert(trace.mark == sim.request_us && trace.before.seen && !(trace.before.pm & 1));
        assert(trace.before.gp == LOW && sim.pm_reads == sim.gp_reads + 1);
    }
    return trace;
}

static void control_tests(void) {
    reset(PASSIVE);
    Trace t = run(CONTROL_LOW, 0);
    assert(t.entry.seen && t.entry.us == 0 && t.mark == 2000000 && t.last.us == 5000000);
    assert(!t.ack.seen && !t.opened.seen && t.count == 5003 && !t.transitions);
    reset(PASSIVE);
    sim.rf_on = sim.mark + 1000;
    run(OPEN_BEFORE, 0);
    reset(PASSIVE);
    sim.sci_on = 1000;
    run(MODE_BEFORE, 0);
    reset((Trial)9);
    sim.sci_on = sim.rf_on = NEVER;
    run(UNCERTAIN, 0);
}

static void transitions(Trial trial) {
    reset(trial);
    Trace t = run(OPEN_AFTER, 1);
    assert(t.entry.seen && t.mark == sim.mark && t.returned.us == sim.mark + sim.handler_us);
    assert(t.ack.seen && t.ack.us == t.returned.us && t.opened.us == t.ack.us + 5000);
    assert(t.last.us == t.returned.us + 3000000 && t.gap == 1000 && t.transitions == 1);
    assert(t.count == (trial == DELAYED ? 11003u : 5003u));
    reset(trial);
    sim.rf_on = sim.mark + 1;
    run(SAME_SAMPLE, 1);
    reset(trial);
    sim.sci_on = sim.rf_on = sim.mark + 3000;
    run(SAME_SAMPLE, 1);
    reset(trial);
    sim.sci_on = sim.mark + 3000;
    run(OPEN_AFTER, 1);
    reset(trial);
    sim.sci_on = sim.mark + 8000;
    run(UNCERTAIN, 1);
    reset(trial);
    sim.sci_on = NEVER;
    run(NO_ACK, 1);
    reset(trial);
    sim.sci_on = sim.rf_on = NEVER;
    run(NO_ACK, 1);
    reset(trial);
    sim.sci_off = sim.mark + 15000;
    t = run(UNCERTAIN, 1);
    assert(t.mode_lost);
    reset(trial);
    sim.rf_on = NEVER;
    run(STILL_LOW, 1);
    reset(trial);
    sim.rf_off = sim.rf_on + 1000;
    t = run(UNSTABLE, 1);
    assert(t.transitions == 2 && t.ever_low_again);
    reset(trial);
    sim.rf_off = sim.rf_on + 1000;
    sim.rf_return = sim.rf_off + 1000;
    t = run(UNSTABLE, 1);
    assert(t.transitions == 3 && t.ever_low_again);
    reset(trial);
    sim.rf_on = sim.mark + sim.handler_us + 2900000;
    run(OPEN_AFTER, 1);
    reset(trial);
    sim.rf_on = sim.mark + sim.handler_us + 2901000;
    run(UNSTABLE, 1);
}

static void inhibit(Trial trial) {
    reset(trial);
    sim.pre = HIGH;
    run(OPEN_BEFORE, 0);
    reset(trial);
    sim.rf_on = 0;
    run(OPEN_BEFORE, 0);
    reset(trial);
    sim.rf_on = 3000;
    sim.rf_off = 4000; // A single positive sample forbids any later request.
    run(OPEN_BEFORE, 0);
    reset(trial);
    sim.opens_at_final_check = 1;
    run(OPEN_BEFORE, 0);
    reset(trial);
    sim.sci_on = 0;
    sim.rf_on = NEVER;
    run(MODE_BEFORE, 0);
    reset(trial);
    sim.sci_on = sim.mark;
    sim.rf_on = NEVER;
    run(MODE_BEFORE, 0);
    reset(trial);
    sim.sci_on = 1000;
    sim.sci_off = 2000;
    run(UNCERTAIN, 0);
    const u16 guard[] = {1, 2, 0x2000, 0xffff};
    for (unsigned i = 0; i < sizeof guard / sizeof *guard; ++i) {
        reset(trial);
        sim.changed_control = guard[i];
        Trace t = run(UNCERTAIN, 0);
        assert(t.incomplete);
    }
}

static void startup_tests(void) {
    reset(STARTUP);
    Trace t = run(OPEN_AFTER, 1);
    assert(t.mark == 10000 && t.last.us == 115015);
    assert(t.last.us - t.opened.us == 100000);
    reset(STARTUP);
    sim.sci_on = sim.rf_on = 0;
    t = run(OPEN_BEFORE, 0);
    assert(stable_radio(&t) && t.last.us == 100000);
    reset(STARTUP);
    sim.rf_on = 0;
    sim.sci_on = sim.mark + 2901000;
    t = run(OPEN_BEFORE, 0);
    assert(!stable_radio(&t) && t.last.us - t.ack.us == 99000);
    reset(STARTUP);
    sim.rf_on = 0;
    sim.sci_on = sim.mark + 2900000;
    t = run(OPEN_BEFORE, 0);
    assert(stable_radio(&t) && t.last.us - t.ack.us == 100000);
    reset(STARTUP);
    sim.sci_on = sim.rf_on = sim.mark + 2500000;
    t = run(SAME_SAMPLE, 1);
    assert(t.last.us - t.ack.us == 100000);
    reset(STARTUP);
    sim.sci_on = NEVER;
    run(NO_ACK, 1);
    reset(STARTUP);
    sim.rf_on = NEVER;
    t = run(STILL_LOW, 1);
    assert(t.last.us - t.returned.us == 3000000);
    reset(STARTUP);
    sim.rf_off = sim.rf_on + 99000;
    sim.rf_return = sim.rf_off + 1000;
    run(UNSTABLE, 1);
    reset(STARTUP);
    sim.sci_off = sim.rf_on + 90000;
    run(UNCERTAIN, 1);
    reset(STARTUP);
    sim.handler_us = 100001;
    run(UNCERTAIN, 1);
    reset(STARTUP);
    sim.bad_gp_at = sim.mark + sim.handler_us + 10000;
    run(UNCERTAIN, 1);
    reset(STARTUP);
    sim.freeze_at = sim.mark + sim.handler_us;
    run(UNCERTAIN, 1);
}

static void failure_tests(void) {
    const u32 bad[] = {0, 0xffffffff, 0xa5a5a5a0, 0xa5a5a5af, 0x5a5a5a50, 0x5a5a5a5f};
    for (unsigned i = 0; i < sizeof bad / sizeof *bad; ++i) {
        reset(ACTIVE);
        sim.pre = bad[i];
        run(UNCERTAIN, 0);
        assert(!sim.pm_reads && !sim.gp_reads);
        reset(ACTIVE);
        sim.bad_gp_at = sim.mark;
        sim.bad_gp = bad[i];
        run(UNCERTAIN, 0);
        reset(ACTIVE);
        sim.bad_gp_at = sim.mark + sim.handler_us;
        sim.bad_gp = bad[i];
        run(UNCERTAIN, 1);
    }
    const u16 malformed[] = {0xffff, 0x2000, 0x2001};
    for (unsigned i = 0; i < sizeof malformed / sizeof *malformed; ++i) {
        reset(ACTIVE);
        sim.bad_pm_at = 0;
        sim.bad_pm = malformed[i];
        run(UNCERTAIN, 0);
        reset(ACTIVE);
        sim.bad_pm_at = sim.mark + sim.handler_us + 2000;
        sim.bad_pm = malformed[i];
        run(UNCERTAIN, 1);
    }
    reset(ACTIVE);
    sim.freeze_at = 1000;
    run(UNCERTAIN, 0);
    reset(ACTIVE);
    sim.clock_error = 1;
    run(UNCERTAIN, 0);
    reset(ACTIVE);
    sim.fail_at = 1000;
    run(UNCERTAIN, 0);
    reset(ACTIVE);
    sim.fail_at = sim.mark + 100000;
    run(UNCERTAIN, 1);
    reset(ACTIVE);
    sim.jump_at = 1000;
    sim.jump_us = 30000000;
    run(UNCERTAIN, 0);
    reset(ACTIVE);
    sim.jump_at = 1000;
    sim.jump_us = 100000;
    run(UNCERTAIN, 0);
    reset(ACTIVE);
    sim.handler_us = 100001;
    run(UNCERTAIN, 1);
    reset(ACTIVE);
    sim.jump_at = sim.mark + sim.handler_us + 20000;
    sim.jump_us = 100000;
    run(UNCERTAIN, 1);
}

// Only the summary fields visible on the PH317-52 screens are known.
// Check the interpretation, without synthesizing the intervening readings.
// The pm field here represents SCI_EN alone. No other PM1 bits were shown.
static void acer_summaries(void) {
    const Trace control = {.trial = PASSIVE,
                           .result = CONTROL_LOW,
                           .pre_gp = LOW,
                           .entry = {10, LOW, 0, 1},
                           .before = {2000027, LOW, 0, 1},
                           .returned = {2000035, LOW, 0, 1},
                           .last = {5000044, LOW, 0, 1},
                           .count = 4958,
                           .gap = 1010};
    const Trace active = {.trial = ACTIVE,
                          .result = OPEN_AFTER,
                          .pre_gp = LOW,
                          .requested = 1,
                          .entry = {9, LOW, 0, 1},
                          .before = {2000026, LOW, 0, 1},
                          .returned = {2004471, LOW, 1, 1},
                          .ack = {2004471, LOW, 1, 1},
                          .opened = {2014565, HIGH, 1, 1},
                          .high_since = 2014565,
                          .last = {5004480, HIGH, 1, 1},
                          .count = 4958,
                          .transitions = 1,
                          .gap = 4445};
    const Trace delayed = {.trial = DELAYED,
                           .result = OPEN_AFTER,
                           .pre_gp = LOW,
                           .requested = 1,
                           .entry = {9, LOW, 0, 1},
                           .before = {8000026, LOW, 0, 1},
                           .returned = {8006577, LOW, 1, 1},
                           .ack = {8006577, LOW, 1, 1},
                           .opened = {8007586, HIGH, 1, 1},
                           .high_since = 8007586,
                           .last = {11006586, HIGH, 1, 1},
                           .count = 10903,
                           .transitions = 1,
                           .gap = 6551};
    assert(!stable_radio(&control));
    assert(stable_radio(&active) && stable_radio(&delayed));
    Trace stale = active;
    stale.last.pm = 0;
    assert(!stable_radio(&stale));
    stale = active;
    stale.last.gp = LOW;
    assert(!stable_radio(&stale));
    stale = active;
    stale.high_since = stale.last.us + 1;
    assert(!stable_radio(&stale));
    assert(classify(&control) == CONTROL_LOW);
    assert(classify(&active) == OPEN_AFTER);
    assert(!allowed(active.ack.gp) && allowed(active.opened.gp));
    assert(active.opened.us - active.ack.us == 10094);
    assert(active.opened.us - active.before.us == 14539);
    assert(classify(&delayed) == OPEN_AFTER);
    assert(!allowed(delayed.ack.gp) && allowed(delayed.opened.gp));
    assert(delayed.opened.us - delayed.ack.us == 1009);
    assert(delayed.opened.us - delayed.before.us == 7560);
    assert(delayed.before.us - active.before.us == 6000000);
    assert(delayed.opened.us - active.opened.us == 5993021);
    puts("3 PH317-52 hardware summaries classified (F3 control, F2 and F4 ACPI)");
}

int main(void) {
    acer_summaries();
    control_tests();
    transitions(ACTIVE);
    transitions(DELAYED);
    inhibit(ACTIVE);
    inhibit(DELAYED);
    inhibit(STARTUP);
    startup_tests();
    failure_tests();
    printf("%u synthetic SCI / radio decisions passed, zero or one request per run\n", cases);
}
