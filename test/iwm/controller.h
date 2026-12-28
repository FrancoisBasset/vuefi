// A test PCI I/O controller for the CNVi protocol, not a radio emulator.
// No driver symbols or CPU addresses are used to locate the rings. This
// same fixture runs on Linux and inside OVMF, below the production .EFI.
#pragma once
static struct {
    Boot *fw;
    u8 config[256], mac[6], bssid[6], queue[16];
    u32 bar[4096], free_ring, used_ring, status, next_rx;
    int writes, fault, dma_maps, unmaps, freed, images, interrupts, chunks, bytes;
    int scans, auth, assoc, keys, tx, data, rx, nvm, calibration, paging, leaves;
    int wrong_dma, short_dma, no_clock, no_alive, radio_off, no_scan, reject, no_mac, no_nvm;
    int power_writes, stuck_power;
    int country, bad_profile, changed, no_claim, no_stop, no_unmap, no_key, no_memory, no_channel, bad_read,
        invalid_nvm;
    void *blocks[16];
    void (*sent)(const u8 *frame, unsigned length, int protected);
    void (*poll)(void);
    u32 (*read_gp)(u32 value);
    void (*restored)(void);
} chip;
static const u8 sample_rsn[22] = {48, 20,  1, 0, 0, 15, 172, 4,   1, 0, 0,
                                  15, 172, 4, 1, 0, 0,  15,  172, 2, 0, 0};
static const u8 sample_ap[6] = {2, 3, 4, 5, 6, 7};
static const u8 open_ap[6] = {2, 3, 4, 5, 6, 8};
static const u8 sample_mac[6] = {2, 0x24, 0x43, 0x65, 0x66, 0x10};

#define HW_CHECK(c)                                                                                          \
    do {                                                                                                     \
        if (!(c) && !chip.fault) chip.fault = __LINE__;                                                      \
    } while (0)
static u32 rd(const u8 *p) {
    return p[0] | p[1] << 8 | p[2] << 16 | (u32)p[3] << 24;
}
static void w16(u8 *p, u16 n) {
    p[0] = n;
    p[1] = n >> 8;
}
static void w32(u8 *p, u32 n) {
    w16(p, n);
    w16(p + 2, n >> 16);
}

static void new_chip(Boot *fw) {
    memset(&chip, 0, sizeof chip);
    chip.fw = fw;
    memcpy(chip.mac, sample_mac, 6);
    w32(chip.config, 0xa3708086);
    w32(chip.config + 4, 0x00100002);
    w32(chip.config + 8, 0x02800010);
    w32(chip.config + 0x2c, 0x00348086);
    chip.config[0x34] = 0x50;
    chip.config[0x41] = 0x55;
    chip.config[0x50] = 0x10;
    chip.config[0x60] = 3;
}

// OVMF probes every PCI function with bulk reads during ConnectController.
// A positive EFI warning would leave other drivers looking at stale IDs.
#define MODEL_ERROR(code) ((1ULL << 63) | (code))
static Status config_read(PciIo *io, u32 width, u32 offset, u64 n, void *out) {
    if (!out || width > 2 || offset >= sizeof chip.config || n > (sizeof chip.config - offset) >> width)
        return MODEL_ERROR(2);
    memcpy(out, chip.config + offset, n << width);
    return 0;
}
static Status config_write(PciIo *io, u32 width, u32 offset, u64 n, void *value) {
    if (offset == 0x74) {
        u16 pm;
        memcpy(&pm, value, sizeof pm);
        HW_CHECK(width == 1 && n == 1 && !(pm & 0x8100) && (pm & 8) && !(chip.config[4] & 4));
        chip.power_writes++;
        if (!chip.stuck_power) w16(chip.config + offset, (chip.config[0x75] & 0x80) << 8 | pm);
        return 0;
    }
    HW_CHECK((offset == 4 || offset == 0x60) ? width == 1 : offset == 0x41 && width == 0);
    HW_CHECK(!(chip.config[0x74] & 3));
    if (width > 2 || n != 1 || offset > 256 - (1u << width)) return MODEL_ERROR(2);
    memcpy(chip.config + offset, value, 1u << width);
    chip.writes++;
    return 0;
}
static Status attributes(PciIo *io, u32 which, u64 bits, u64 *out) {
    u64 flags = (chip.config[4] & 6) << 8;
    if (!which) {
        *out = flags;
        return 0;
    }
    if (which == 3 && (bits & 1024) && chip.no_stop) return MODEL_ERROR(7);
    HW_CHECK(!(bits & ~0x600ULL) && which <= 3);
    flags = which == 1 ? bits : which == 2 ? flags | bits : flags & ~bits;
    chip.config[4] = (chip.config[4] & ~6u) | (flags >> 8);
    chip.writes++;
    if (which == 1 && chip.restored) chip.restored();
    return 0;
}

enum { STRIDE = 0x40000, BASE = 0x24000000 };
static u8 *device_memory(u32 addr, u32 length) {
    u32 id = (addr - BASE) / STRIDE, offset = (addr - BASE) % STRIDE;
    if (id >= 16 || !chip.blocks[id] || length > STRIDE - offset) {
        HW_CHECK(0);
        return NULL;
    }
    HW_CHECK(chip.config[4] & 4);
    return (u8 *)chip.blocks[id] + offset;
}
static Status allocate_dma(PciIo *io, u32 type, u32 memory, u64 pages, void **out, u64 flags) {
    HW_CHECK(type == 0 && memory == 4 && pages * 4096 == STRIDE && flags == 0);
    return chip.no_memory ? MODEL_ERROR(9) : chip.fw->alloc(memory, pages * 4096, out);
}
static Status map_dma(PciIo *io, u32 op, void *ptr, u64 *bytes, u64 *bus, void **token) {
    int i = chip.dma_maps;
    if (i >= 16) return MODEL_ERROR(9);
    HW_CHECK(op == 2 && *bytes == STRIDE);
    chip.blocks[i] = ptr;
    *token = ptr;
    *bus = BASE + i * STRIDE + (chip.wrong_dma ? 0x100000000ULL : 0);
    if (chip.short_dma) *bytes /= 2;
    chip.dma_maps++;
    return 0;
}
static Status unmap_dma(PciIo *io, void *token) {
    HW_CHECK(!(chip.config[4] & 4));
    if (chip.no_unmap) return MODEL_ERROR(7);
    for (int i = 0; i < chip.dma_maps; ++i) {
        if (chip.blocks[i] != token) continue;
        chip.blocks[i] = NULL;
        chip.unmaps++;
        return 0;
    }
    HW_CHECK(0);
    return MODEL_ERROR(7);
}
static Status free_dma(PciIo *io, u64 pages, void *p) {
    HW_CHECK(chip.freed < chip.unmaps && !(chip.config[4] & 4));
    for (unsigned i = 0; i < STRIDE; i++)
        HW_CHECK(!((u8 *)p)[i]);
    chip.freed++;
    return chip.fw->free(p);
}

// Fill a posted 4 KiB buffer and return its hardware ID in the used ring.
// The status write is the only way the production driver sees completion.
static void deliver(u16 code, u8 queue, u8 index, const void *data, u32 n, u32 flags) {
    u32 slot = chip.next_rx;
    u8 *free_entry = device_memory(chip.free_ring + slot * 8, 8);
    u8 *used_entry = device_memory(chip.used_ring + slot * 4, 4);
    u8 *status = device_memory(chip.status, 2);
    if (!free_entry || !used_entry || !status) return;
    u32 desc = rd(free_entry), id = desc & 4095;
    u8 *frame = device_memory(desc & ~4095u, 4096);
    HW_CHECK(slot != chip.bar[0x1c80 / 4] && id && id <= 256 && !rd(free_entry + 4) && n <= 4088);
    if (!frame || n > 4088) return;
    w32(frame, (n + 4) | flags);
    w16(frame + 4, code);
    frame[6] = index;
    frame[7] = queue;
    if (n) memcpy(frame + 8, data, n);
    w32(used_entry, id);
    chip.next_rx = (slot + 1) & 511;
    w16(status, chip.next_rx);
    chip.bar[2] |= 0x80000000u;
    chip.interrupts++;
}

static void mpdu(const u8 *f, unsigned n, u16 check, u8 channel, u8 padding, u32 flags) {
    u8 payload[2048] = {0};
    HW_CHECK(n <= sizeof payload - 48);
    if (n > sizeof payload - 48) return;
    w16(payload, n);
    payload[3] = padding;
    w16(payload + 12, check);
    payload[32] = chip.scans > 1 ? 76 : 57;
    payload[33] = chip.scans > 1 ? 75 : 61;
    payload[34] = channel;
    w32(payload + 36, 1234567);
    memcpy(payload + 48, f, n);
    deliver(0xc1, 128, 0, payload, n + 48, flags);
    chip.rx++;
}
static void announce(const u8 *ap, const char *name, int secure, u8 channel) {
    u8 f[256] = {0x80};
    memset(f + 4, 255, 6);
    memcpy(f + 10, ap, 6);
    memcpy(f + 16, ap, 6);
    w16(f + 32, 100);
    f[34] = secure ? 0x11 : 1;
    int len = 0;
    while (name[len])
        len++;
    HW_CHECK(len <= 32);
    if (len > 32) return;
    f[37] = len;
    memcpy(f + 38, name, len);
    u8 *end = f + 38 + len;
    static const u8 rates[] = {1, 4, 0x82, 0x84, 0x8b, 0x96, 3, 1};
    memcpy(end, rates, sizeof rates);
    end += sizeof rates;
    *end++ = channel;
    if (secure) {
        memcpy(end, sample_rsn, sizeof sample_rsn);
        if (secure == 2) end[19] = 8;    // SAE only
        if (secure == 3) end[20] = 0xc0; // management protection required
        end += sizeof sample_rsn;
    }
    mpdu(f, end - f, 3, channel, 0, 0);
}

static void receive_ethernet(const u8 *eth, unsigned n, int secure, u32 pn, u8 key, u16 checks) {
    u8 f[1600] = {8, 2};
    HW_CHECK(n >= 14 && n <= 1514);
    if (n < 14 || n > 1514) return;
    memcpy(f + 4, eth, 6);
    memcpy(f + 10, chip.bssid, 6);
    memcpy(f + 16, eth + 6, 6);
    unsigned offset = 24;
    if (secure) {
        f[1] |= 64;
        w16(f + 24, pn);
        f[27] = (key << 6) | 32;
        w16(f + 28, pn >> 16);
        offset += 8;
    }
    f[offset] = f[offset + 1] = 170;
    f[offset + 2] = 3;
    memcpy(f + offset + 6, eth + 12, n - 12);
    mpdu(f, offset + 6 + n - 12, checks, 6, 0, secure ? 0x04000000 : 0);
}

static void simulate_tx(u8 q, u8 idx, const u8 *cmd, u32 n) {
    HW_CHECK(n >= 84);
    if (n < 84) return;
    const u8 *f = cmd + 60;
    u8 ack[40] = {1};
    ack[36] = 1;
    deliver(0x1c, q, idx, ack, sizeof ack, 0);
    chip.tx++;
    HW_CHECK(!memcmp(f + 10, chip.mac, 6));
    if (f[0] == 0xb0 || f[0] == 0) {
        u8 reply[48] = {0};
        memcpy(chip.bssid, f + 4, 6);
        memcpy(reply + 4, chip.mac, 6);
        memcpy(reply + 10, chip.bssid, 6);
        memcpy(reply + 16, chip.bssid, 6);
        unsigned len = 30;
        if (f[0] == 0xb0) {
            chip.auth++;
            reply[0] = 0xb0;
            reply[26] = 2;
            if (chip.reject) reply[28] = 17;
        } else {
            chip.assoc++;
            reply[0] = 0x10;
            reply[24] = 1;
            w16(reply + 28, 0xc001);
            reply[30] = 1;
            reply[31] = 2;
            reply[32] = 0x82;
            reply[33] = 0x84;
            len = 34;
        }
        mpdu(reply, len, 3, 6, 0, 0);
    } else if (f[0] == 0xc0)
        chip.leaves++;
    else if (f[0] == 8) {
        chip.data++;
        int encrypted = !!(f[1] & 64);
        unsigned off = 84 + (encrypted ? 8 : 0);
        if (n < off + 8 || n > off + 1508) {
            HW_CHECK(0);
            return;
        }
        HW_CHECK((f[1] & 3) == 1 && !memcmp(f + 4, chip.bssid, 6) && cmd[off] == 170 && cmd[off + 2] == 3);
        u8 eth[1514];
        memcpy(eth, f + 16, 6);
        memcpy(eth + 6, f + 10, 6);
        memcpy(eth + 12, cmd + off + 6, n - off - 6);
        if (chip.sent) chip.sent(eth, n - off + 6, encrypted);
    }
}

static void nvm_read(const u8 *cmd, u8 *p, unsigned *n) {
    // All values are invented for this fixture. Only channels 6 and 36 exist.
    unsigned section = cmd[6];
    chip.nvm++;
    HW_CHECK(cmd[4] == 0 && !cmd[8] && !cmd[9] && !cmd[10] && cmd[11] == 8);
    *n = 16;
    w16(p + 2, 8);
    w16(p + 4, section);
    if (chip.no_nvm)
        w16(p + 6, 1);
    else if (chip.invalid_nvm)
        w16(p + 2, 0xffff);
    else if (section == 11 && !chip.no_mac)
        memcpy(p + 10, chip.mac, 6);
    else if (section == 1)
        w16(p + 8, 0xe39);
    else if (section == 12) {
        p[11] = 0x33;
        p[12] = 15;
    } else if (section == 3) {
        *n = 110;
        w16(p + 2, 102);
        if (!chip.no_channel) {
            w16(p + 8 + 5 * 2, 9);
            w16(p + 8 + 14 * 2, 9);
        }
    }
}

static void firmware_command(const u8 *cmd, unsigned n) {
    if (n < 4) {
        HW_CHECK(0);
        return;
    }
    u16 code = cmd[0] | (cmd[1] << 8);
    HW_CHECK(!chip.radio_off || code == 0x88); // Only read NVM under RF-kill.
    u8 idx = cmd[2], q = cmd[3];
    if (code == 0x1c) {
        simulate_tx(q, idx, cmd, n);
        return;
    }
    u8 p[256] = {0};
    unsigned bytes = 4;
    HW_CHECK(q == 0);
    if (cmd[1]) HW_CHECK((cmd[4] + 256u * cmd[5]) + 8 == n);
    switch (code) {
    case 0x88:
        HW_CHECK(chip.bar[0x24 / 4] & 0x04000000); // RF-kill wake, independent of switch state
        nvm_read(cmd, p, &bytes);
        break;
    case 0xc8: // MCC_UPDATE v3, never widen the factory channel set
        HW_CHECK(n == 32 && cmd[6] == 16);
        chip.country++;
        bytes = 16 + 51 * 4;
        w32(p + 12, chip.bad_profile ? 52 : 51);
        if (!chip.changed) w32(p + 16 + 5 * 4, 9);
        w32(p + 16 + 12 * 4, 9); // channel 13 absent from the NVM
        w32(p + 16 + 14 * 4, 9);
        break;
    case 0x17: // ADD_STA_KEY
        chip.keys++;
        p[0] = !chip.no_key;
        break;
    case 0x18:
        p[0] = 1;
        break;
    case 0x29:
        bytes = 16;
        p[8] = 42;
        break;
    case 0x14f:
        HW_CHECK(n >= 24 && rd(cmd + 16) > 0 && device_memory(rd(cmd + 20) << 12, 4096));
        chip.paging++;
        break;
    case 0x6a: // PHY_CONFIGURATION, once in INIT and once in runtime
        chip.calibration++;
        break;
    case 0x10d:
        HW_CHECK(chip.images == 2 && (cmd[20] & 8)); // UMAC, passive only
        HW_CHECK(n > 76 && cmd[57] == (chip.changed ? 1 : 2));
        HW_CHECK(cmd[64] == (chip.changed ? 36 : 6) && (chip.changed || cmd[72] == 36));
        chip.scans++;
        break;
    }
    deliver(code, q, idx, p, bytes, 0);
    if (code == 0x6a && chip.images == 1) {
        u8 calibration[8] = {1, 0, 4, 0, 1, 2, 3, 4};
        deliver(0x6b, 128, 0, calibration, 8, 0);
        calibration[0] = 2;
        deliver(0x6b, 128, 0, calibration, 8, 0);
        deliver(4, 128, 0, NULL, 0, 0);
    } else if (code == 0x10d && !chip.no_scan) {
        announce(sample_ap, "Aurora", 1, 6);
        announce(open_ap, "Lantern", 0, 6);
        const u8 other[6] = {2, 3, 4, 5, 6, 9};
        announce(other, "SAE", 2, 36);
        const u8 foreign[6] = {2, 3, 4, 5, 6, 10};
        announce(foreign, "Unavailable", 0, 13);
        deliver(0x10f, 128, 0, NULL, 0, 0);
    }
}

static void ring(u32 bell) {
    unsigned queue = bell >> 8;
    if (queue > 15) {
        HW_CHECK(0);
        return;
    }
    while (chip.queue[queue] != (u8)bell) {
        u8 idx = chip.queue[queue]++;
        u32 base = chip.bar[0x19d0 / 4 + queue] << 8;
        u8 *tfd = device_memory(base + idx * 128, 128);
        if (!tfd || tfd[3] < 1 || tfd[3] > 3) {
            HW_CHECK(0);
            return;
        }
        u8 cmd[4096];
        unsigned n = 0;
        for (int i = 0; i < tfd[3]; ++i) {
            u8 *e = tfd + 4 + 6 * i;
            u16 length = (e[4] >> 4) + (e[5] << 4);
            u8 *part = device_memory(rd(e), length);
            if (!part || !length || (e[4] & 15) || length > sizeof(cmd) - n) {
                HW_CHECK(0);
                return;
            }
            memcpy(cmd + n, part, length);
            n += length;
        }
        HW_CHECK(n >= 4 && cmd[2] == idx && cmd[3] == queue);
        firmware_command(cmd, n);
    }
}

static Status bar_write(PciIo *io, u32 width, u8 bar, u64 offset, u64 n, void *data) {
    HW_CHECK(!bar && n == 1 && offset < 0x4000 && (chip.config[4] & 6) == 6 && (chip.config[5] & 4));
    if (offset >= 0x4000) return MODEL_ERROR(7);
    chip.writes++;
    if (!width) {
        ((u8 *)chip.bar)[offset] = *(u8 *)data;
        return 0;
    }
    HW_CHECK(width == 2 && !(offset & 3));
    u32 value = *(u32 *)data;
    if (offset == 8 || offset == 0x10)
        chip.bar[offset / 4] &= ~value;
    else
        chip.bar[offset / 4] = value;
    switch (offset) {
    case 0x20:
        if (value & 0x80) {
            chip.next_rx = 0;
            memset(chip.queue, 0, sizeof chip.queue);
            chip.bar[0x1af0 / 4] = 0;
            chip.bar[8 / 4] = 0;
        }
        break;
    case 0x44c:
        switch (chip.bar[0x444 / 4] & 0xfffff) {
        case 0x8000:
            chip.free_ring = value;
            break;
        case 0x8100:
            chip.used_ring = value;
            break;
        case 0x8200:
            chip.status = value;
            break;
        case 0x9800:
            HW_CHECK(value == 3);
            break;
        }
        break;
    case 0x1e20: // FH transmit channel 9, completion requested
        if (value & 0x100000) {
            u32 addr = chip.bar[0x1948 / 4], bytes = chip.bar[0x194c / 4];
            HW_CHECK(bytes && bytes <= 32768 && device_memory(addr, bytes));
            chip.chunks++;
            chip.bytes += bytes;
            chip.bar[2] |= 0x08000000;
        }
        break;
    case 0x1af0:
        if (value == 0xffffffffu && !chip.no_alive) {
            u8 alive[68] = {0xfe, 0xca};
            w32(alive + 40, 0x80000);
            chip.images++;
            deliver(1, 128, 0, alive, sizeof alive, 0);
            chip.bar[2] |= 1;
        }
        break;
    case 0x460:
        ring(value);
        break;
    }
    return 0;
}

static Status bar_read(PciIo *io, u32 width, u8 bar, u64 offset, u64 n, void *data) {
    HW_CHECK(!bar && width == 2 && n == 1 && !(offset & 3) && (chip.config[4] & 2));
    if (offset >= 0x4000 || chip.bad_read) return MODEL_ERROR(7);
    if (offset == 8 && chip.poll) chip.poll();
    u32 value = chip.bar[offset / 4];
    switch (offset) {
    case 0x20:
        if (value & 512) value |= 256;
        break;
    case 0x24:
        value &= ~0x08000001u;
        if (!chip.no_clock) value |= 1;
        if (!chip.radio_off) value |= 0x08000000;
        if (chip.read_gp) value = chip.read_gp(value);
        break;
    case 0x28:
        value = 0x312;
        break;
    case 0x450:
        value = (chip.bar[0x448 / 4] & 0xfffff) == 0x2c00 ? 0x80000 : 0;
        break;
    case 0x1eb0:
        value = 0xffff0000;
        break;
    case 0x1c44:
        value = 0x01000000;
        break;
    }
    *(u32 *)data = value;
    return 0;
}
static PciIo model = {.mem_read = bar_read,
                      .mem_write = bar_write,
                      .config = config_read,
                      .set_config = config_write,
                      .map = map_dma,
                      .unmap = unmap_dma,
                      .alloc = allocate_dma,
                      .free = free_dma,
                      .attrs = attributes};
