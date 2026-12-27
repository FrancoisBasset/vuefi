#pragma once
// HD Audio v1.0a §§3.3.15–26. Use the mandatory command and response
// rings. Some controllers acknowledge the optional immediate command
// interface but return zero for every read. Submit one verb at a time.
// The controller interrupt mask stays zero, we poll RIRBWP directly.
enum {
    HD_CMD_BASE = 0x40,
    HD_CMD_WRITE = 0x48,
    HD_CMD_READ = 0x4a,
    HD_CMD_SIZE = 0x4e,
    HD_RESP_BASE = 0x50,
    HD_RESP_WRITE = 0x58,
    HD_RESP_COUNT = 0x5a,
    HD_RESP_STATUS = 0x5d,
    HD_RESP_SIZE = 0x5e,
    HD_IC_WRITE = 0x60,
    HD_IC_READ = 0x64,
    HD_IC_STATUS = 0x68
};
static void hd_halt_commands(void) {
    if (!hd.commands) return;
    hd_write(HD_CORB, 0, 0);
    hd_wait(HD_CORB, 0, 2, 0);
    hd_write(HD_RIRB, 0, 0);
    hd_wait(HD_RIRB, 0, 2, 0);
    hd_write(HD_RESP_STATUS, 0, 5);
    hd_write(HD_CMD_WRITE, 1, 0);
    hd_write(HD_RESP_COUNT, 1, hd.response_count);
    hd_write(HD_CMD_BASE, 2, 0);
    hd_write(HD_RESP_BASE, 2, 0);
    if (hd.wide_dma) {
        hd_write(HD_CMD_BASE + 4, 2, 0);
        hd_write(HD_RESP_BASE + 4, 2, 0);
    }
    hd.commands = 0;
}
static int hd_commands(void) {
    // CORB and RIRB need not have the same size. Keep each configured
    // length (2, 16 or 256 entries) and use separate consumer indices.
    static const int masks[] = {1, 15, 255, 0};
    hd.command_mask = masks[hd_read(HD_CMD_SIZE, 0) & 3];
    hd.response_mask = masks[hd_read(HD_RESP_SIZE, 0) & 3];
    if (!hd.command_mask || !hd.response_mask || hd_read(HD_CMD_BASE, 2) || hd_read(HD_RESP_BASE, 2) ||
        hd_read(HD_CMD_BASE + 4, 2) || hd_read(HD_RESP_BASE + 4, 2) || hd_read(HD_CMD_WRITE, 1) ||
        hd_read(HD_RESP_STATUS, 0) || hd.error)
        return 0;
    hd.response_count = hd_read(HD_RESP_COUNT, 1);
    if (hd.error) return 0;
    hd.commands = 1;
    u64 commands = hd.address + __builtin_offsetof(HdRing, commands);
    u64 responses = hd.address + __builtin_offsetof(HdRing, responses);
    hd_write(HD_CMD_BASE, 2, (u32)commands);
    hd_write(HD_RESP_BASE, 2, (u32)responses);
    if (hd.wide_dma) {
        hd_write(HD_CMD_BASE + 4, 2, commands >> 32);
        hd_write(HD_RESP_BASE + 4, 2, responses >> 32);
    }
    hd_write(HD_CMD_READ, 1, 0x8000);
    // Some devices clear reset themselves, others require a second write.
    hd_read(HD_CMD_READ, 1);
    hd_write(HD_CMD_READ, 1, 0);
    hd_wait(HD_CMD_READ, 1, 0x80ff, 0);
    hd_write(HD_RESP_WRITE, 1, 0x8000);
    hd_wait(HD_RESP_WRITE, 1, 255, 0);
    if (hd.error) return 0;
    hd_write(HD_RESP_COUNT, 1, 1);
    hd_write(HD_RIRB, 0, 3);
    hd_write(HD_CORB, 0, 2);
    return !hd.error;
}
// HDA §3.4. Some otherwise idle controllers retain firmware-owned
// ring addresses. Leave these untouched. The optional PIO interface
// is only safe with both command engines stopped, including on exit.
static int hd_pio_idle(void) {
    return !(hd_read(HD_CORB, 0) & 2) && !(hd_read(HD_RIRB, 0) & 2) && !hd.error;
}
static int hd_pio_start(void) {
    if (hd.commands || hd.error || !hd_pio_idle()) return 0;
    u32 status = hd_read(HD_IC_STATUS, 1);
    // Without ICVER, unsolicited responses cannot be distinguished.
    if (hd.error || (status & 1) || (!(status & 4) && (hd.original & 0x100))) return 0;
    hd.immediate = 1;
    return 1;
}
static u32 hd_pio_command(u32 verb) {
    if (hd.error) return 0;
    if (!hd_pio_idle() || !hd_wait(HD_IC_STATUS, 1, 1, 0)) {
        hd.error = 1;
        return 0;
    }
    // A previous response may have been latched. Clear IRV before
    // sending the verb and never overwrite a pending command.
    hd_write(HD_IC_STATUS, 1, 2);
    if (hd.error || !hd_wait(HD_IC_STATUS, 1, 3, 0)) return 0;
    hd_write(HD_IC_WRITE, 2, verb);
    if (hd.error) return 0;
    hd_write(HD_IC_STATUS, 1, 1);
    for (int i = 0; i < 200 && !hd.error; ++i) {
        u32 status = hd_read(HD_IC_STATUS, 1);
        if ((status & 3) == 2 && !hd.error) {
            u32 value = hd_read(HD_IC_READ, 2);
            hd_write(HD_IC_STATUS, 1, 2);
            if ((status & 4) && ((status & 8) || ((status >> 4) & 15) != (verb >> 28))) {
                hd.error = 1;
                return 0;
            }
            return hd.error ? 0 : value;
        }
        bs->stall(10);
    }
    // Withdraw only our own request. Do not clear busy if a command
    // engine started or a register access failed in the meantime.
    if (!hd.error && hd_pio_idle()) {
        hd_write(HD_IC_STATUS, 1, 0);
        hd_wait(HD_IC_STATUS, 1, 1, 0);
    }
    hd.error = 1;
    return 0;
}
static u32 hd_command(u32 verb) {
    if (hd.immediate) return hd_pio_command(verb);
    if (!hd.commands || hd.error) return 0;
    hd.slot = (hd.slot + 1) & hd.command_mask;
    hd.ring->commands[hd.slot] = verb;
    __asm__ volatile("" ::: "memory");
    hd_write(HD_CMD_WRITE, 1, hd.slot);
    for (int i = 0; i < 200 && !hd.error; ++i) {
        int position = hd_read(HD_RESP_WRITE, 1) & hd.response_mask;
        if (position == hd.response_slot) {
            bs->stall(10);
            continue;
        }
        hd.response_slot = (hd.response_slot + 1) & hd.response_mask;
        __asm__ volatile("" ::: "memory");
        u64 response = hd.ring->responses[hd.response_slot];
        if (hd_read(HD_RESP_STATUS, 0) & 4) break;
        hd_write(HD_RESP_STATUS, 0, 5);
        if ((response >> 32) & 16) continue; // Unsolicited jack notification.
        if (((response >> 32) & 15) != (verb >> 28)) break;
        return (u32)response;
    }
    hd.error = 1;
    return 0;
}
