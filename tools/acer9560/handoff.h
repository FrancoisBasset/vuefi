// SPDX-License-Identifier: MIT
#pragma once
typedef Status (*EndBoot)(Handle, u64);
_Static_assert(offsetof(Boot, exit_services) == 232, "ExitBootServices offset");
static u64 final_map[32768];

static Status handoff(void) {
    EndBoot exit_boot = (EndBoot)bs->exit_services;
    for (unsigned tries = 0; tries < 3; ++tries) {
        u64 size = sizeof final_map, key, stride;
        u32 version;
        Status s = bs->map(&size, final_map, &key, &stride, &version);
        if (s || version != 1 || stride < sizeof(MemoryRange) || (stride & 7) || size > sizeof final_map ||
            !size || size % stride) {
            if (!tries) return decline(L"Carte mémoire UEFI indisponible");
            break;
        }
        // Only read retained memory and GP here. No firmware calls before exit.
        Text problem = check_final_map(final_map, size, stride);
        if (problem) {
            if (!tries) return decline(problem);
            break;
        }
        if (!tries) {
            u32 check = read_gp();
            if (!valid_gp(check) || check != trace.pre_gp)
                return decline(L"État radio modifié avant le test");
        }
        s = exit_boot(image_handle, key);
        if (!s) {
            finish_handoff(1);
            __builtin_unreachable();
        }
        if (s != 0x8000000000000002ULL) break;
        // An invalidated map can mean a partial shutdown. Retry with
        // exactly GetMemoryMap + ExitBootServices and no console calls.
    }
    finish_handoff(0);
    __builtin_unreachable();
}
