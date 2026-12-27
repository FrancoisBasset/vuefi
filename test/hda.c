// Register replay for a controller whose firmware has retained a command
// ring and stream zero. Never touch any physical device from the host.
#include <assert.h>
#define USE_DEVICES 1
#include "base.h"
#include "efi.h"
#include "hda.h"

static u32 regs[1024];
static int sends, writes, delays, timeout;
static u32 response_flags;
static Status read_reg(PciIo *io, u32 width, u8 bar, u64 offset, u64 count, void *data) {
    assert(io == hd.io && !bar && count == 1 && offset < COUNT(regs));
    memcpy(data, regs + offset, 1 << width);
    return 0;
}
static Status write_reg(PciIo *io, u32 width, u8 bar, u64 offset, u64 count, void *data) {
    assert(io == hd.io && !bar && count == 1);
    // No programming or reset of an inherited command ring or BDL.
    assert(offset == HD_IC_WRITE || offset == HD_IC_STATUS);
    assert(!(regs[HD_CORB] & 2) && !(regs[HD_RIRB] & 2));
    ++writes;
    if (offset == HD_IC_WRITE) {
        assert(width == 2 && !(regs[HD_IC_STATUS] & 3));
        regs[offset] = *(u32 *)data;
        return 0;
    }
    assert(width == 1);
    u32 value = *(u32 *)data;
    if (value == 1) {
        ++sends;
        assert(regs[HD_IC_WRITE] == 0xf0000);
        regs[offset] = timeout ? 1 : response_flags | 2;
        regs[HD_IC_READ] = 0x10ec0255;
    } else if (value == 2) {
        assert(!(regs[offset] & 1));
        regs[offset] &= ~2u;
    } else {
        assert(!value && timeout);
        regs[offset] &= ~1u;
    }
    return 0;
}
static Status stall(u64 microseconds) {
    assert(microseconds == 10);
    delays++;
    return 0;
}

int main(void) {
    Boot boot = {.stall = stall};
    bs = &boot;
    PciIo device = {.mem_read = read_reg, .mem_write = write_reg};
    hd.io = &device;
    hd.handle = &device;
    assert(equal(audio_status(), L"No PCI audio controller"));
    hw_add((void *)1, 0x123410de, 0x040300, L"HD Audio");
    hw_stage((void *)1, L"HD Audio", L"Unsupported controller");
    assert(equal(audio_status(), L"No compatible PCI audio driver"));
    hw_add(hd.handle, 0xa3488086, 0x040300, L"HD Audio");
    regs[HD_CAP] = 2 << 12;
    regs[HD_SD + SD_LOW] = 0x32000;
    regs[HD_SD] = 0x100000;
    regs[HD_SD + HD_STRIDE] = 0xc0000;
    assert(hd_idle() && hd.stream == HD_SD + HD_STRIDE && hd.stream_flags == 12);
    assert((hd.stream_tags & 2) && !(hd.stream_tags & 4));
    regs[HD_SD + HD_STRIDE + SD_LENGTH] = 128;
    assert(!hd_idle() && equal(audio_status(), L"No free output stream"));
    regs[HD_SD + HD_STRIDE + SD_LENGTH] = 0;
    regs[HD_SD] = 2;
    assert(!hd_idle() && equal(audio_status(), L"Stream already running"));
    regs[HD_SD] = 0;
    regs[HD_POS] = 1;
    assert(!hd_idle() && equal(audio_status(), L"DMA position buffer in use"));
    regs[HD_POS] = 0;
    regs[HD_INT] = 0x80000000u;
    assert(!hd_idle() && equal(audio_status(), L"Controller interrupts enabled"));
    regs[HD_INT] = 0;

    regs[HD_CMD_BASE] = 0x30000;
    assert(!hd_commands());
    regs[HD_CORB] = 2;
    assert(!hd_idle() && equal(audio_status(), L"Command rings in use"));
    assert(!hd_pio_start());
    regs[HD_CORB] = 0;
    regs[HD_RIRB] = 2;
    assert(!hd_pio_start());
    regs[HD_RIRB] = 0;
    regs[HD_IC_STATUS] = 1;
    assert(!hd_pio_start());
    regs[HD_IC_STATUS] = 2;
    hd.original = 0x101;
    assert(!hd_pio_start() && !writes);
    regs[HD_IC_STATUS] = 6;
    response_flags = 4;
    assert(hd_pio_start());
    assert(hd_command(0xf0000) == 0x10ec0255 && sends == 1 && !hd.error);
    assert(!(regs[HD_IC_STATUS] & 3));
    response_flags = 0x14;
    assert(!hd_command(0xf0000) && hd.error && sends == 2);
    hd.error = 0;
    response_flags = 0x0c;
    assert(!hd_command(0xf0000) && hd.error && sends == 3);
    hd.error = 0;
    timeout = 1;
    assert(!hd_command(0xf0000) && hd.error && sends == 4 && delays == 200);
    assert(!(regs[HD_IC_STATUS] & 1));
    int previous = writes;
    hd.error = 0;
    regs[HD_RIRB] = 2;
    assert(!hd_command(0xf0000) && hd.error && writes == previous);
    assert(regs[HD_CMD_BASE] == 0x30000 && regs[HD_SD + SD_LOW] == 0x32000);
    return 0;
}
