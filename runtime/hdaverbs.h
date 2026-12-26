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
    HD_RESP_SIZE = 0x5e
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
    hd.commands = 0;
}
static int hd_commands(void) {
    // Stay off any preconfigured controller. Require the standard
    // 256-entry rings so both pointers wrap at the eight-bit boundary.
    if ((hd_read(HD_CMD_SIZE, 0) & 3) != 2 || (hd_read(HD_RESP_SIZE, 0) & 3) != 2 ||
        hd_read(HD_CMD_BASE, 2) || hd_read(HD_RESP_BASE, 2) || hd_read(HD_CMD_BASE + 4, 2) ||
        hd_read(HD_RESP_BASE + 4, 2) || hd_read(HD_CMD_WRITE, 1) || hd_read(HD_RESP_STATUS, 0) || hd.error)
        return 0;
    hd.response_count = hd_read(HD_RESP_COUNT, 1);
    hd.commands = 1;
    hd_write(HD_CMD_BASE, 2, (u32)hd.address + __builtin_offsetof(HdRing, commands));
    hd_write(HD_RESP_BASE, 2, (u32)hd.address + __builtin_offsetof(HdRing, responses));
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
static u32 hd_command(u32 verb) {
    if (!hd.commands || hd.error) return 0;
    hd.slot = (hd.slot + 1) & 255;
    hd.ring->commands[hd.slot] = verb;
    __asm__ volatile("" ::: "memory");
    hd_write(HD_CMD_WRITE, 1, hd.slot);
    if (!hd_wait(HD_RESP_WRITE, 1, 255, hd.slot)) return 0;
    __asm__ volatile("" ::: "memory");
    u64 response = hd.ring->responses[hd.slot];
    if (((response >> 32) & 31) != (verb >> 28) || (hd_read(HD_RESP_STATUS, 0) & 4)) hd.error = 1;
    hd_write(HD_RESP_STATUS, 0, 5);
    return (u32)response;
}
