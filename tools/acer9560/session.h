// SPDX-License-Identifier: MIT
// This is an OS loader handoff. No return to VueFI's boot-service runtime
// is possible past the first ExitBootServices attempt.
#pragma once
#include "screen.h"
static int next_key(void) {
    for (;;) {
        u64 index;
        Key key;
        if (bs->wait(1, &st->input->ready, &index)) return -1;
        Status s = st->input->read(st->input, &key);
        if (s == 0x8000000000000006ULL) continue;
        if (s || key.scan == 23 || key.character == 27) return -1;
        if (key.character == 13) return 1;
        if (key.scan >= 12 && key.scan <= 14) return key.scan - 10;
        if (key.character >= '2' && key.character <= '4') return key.character - '0';
    }
}
static Status decline(Text why) {
    error_screen(why);
    while (next_key() >= 0) {
    }
    if (st->output && st->output->clear) st->output->clear(st->output);
    return 0;
}
static void power_off(void) {
    // EfiResetShutdown. Firmware may reset if shutdown is not supported.
    shutdown_system(2, 0, 0, NULL);
    // ResetSystem is specified not to return. Do not try another port.
    rect(0, 0, fb.width, fb.height, BG);
    line(0, 8, L"Arrêt UEFI indisponible. Éteins le PC avec le bouton.", WARN);
    for (;;)
        __asm__ volatile("pause");
}
static void finish_handoff(int success) {
    __asm__ volatile("cli; cld" ::: "memory");
    epoch = stamp();
    if (success) {
        measure(&trace);
        result_screen(&trace);
    } else {
        heading(L"Échec de la sortie UEFI");
        line(0, 5, L"Aucune commande ACPI envoyée.", WARN);
    }
    u64 start = now_us();
    int last = -1;
    for (unsigned n = 0; n < 1500; n++) {
        u64 elapsed = now_us() - start;
        if (elapsed >= 60000000) break;
        int left = 60 - (int)(elapsed / 1000000);
        if (left != last) countdown(left);
        last = left;
        if (!wait_until(start + elapsed + 50000)) break;
    }
    power_off();
}

static Text check_final_map(const void *map, u64 size, u64 stride) {
    (void)map;
    (void)size;
    (void)stride;
    return NULL;
}
#include "handoff.h"

Status efi_main(Handle handle, System *system) {
    st = system;
    image_handle = handle;
    bs = st->boot;
    if (!bs || !bs->map || !bs->exit_services || !bs->stall || !bs->wait || !st->input || !st->input->ready ||
        !st->input->read || !screen_init()) {
        if (st->output && st->output->print)
            st->output->print(st->output, L"VueFI: GOP RGB/BGR et clavier UEFI requis.\r\n");
        return 0x8000000000000003ULL;
    }
    if (st->output && st->output->show) st->output->show(st->output, 0);
    if (!runtime_ready()) return decline(L"Arrêt par le firmware indisponible");
    Text problem = check_target();
    if (problem) return decline(problem);
    for (;;) {
        menu();
        int k = next_key();
        if (k < 0) {
            if (st->output && st->output->clear) st->output->clear(st->output);
            return 0;
        }
        if (k == 1) continue;
        trace.trial = k == 2 ? ACTIVE : k == 4 ? DELAYED : PASSIVE;
        confirm(trace.trial);
        if (next_key() != 1) continue;
        break;
    }
    waiting(trace.trial);
    if (!calibrate()) return decline(L"Horloge instable");
    problem = check_target();
    if (problem) return decline(problem);
    return handoff();
}
