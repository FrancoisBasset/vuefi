// Test-only device below EFI_PCI_IO_PROTOCOL. The application and driver
// are separate, unmodified EFI executables read from the build. OVMF owns
// the boot services, protocol discovery, driver loading and VirtIO uplink.
#include <stddef.h>
#include "base.h"
#include "codec.h"
#include "efi.h"
#include "uefi/snp.h"
#include "net/discovery.h"
#include "local-image.h"
#include "controller.h"
#include "handshake.h"

static void read_dir(void) {
    HW_CHECK(0); // No file browser in this launcher.
}

// This lab VM has one VirtIO NIC and no production Wi-Fi device. Keep
// outgoing buffers alive until its SNP explicitly returns ownership.
static struct {
    Snp *nic;
    struct {
        int busy;
        u8 data[1514];
    } tx[32];
    unsigned forwarded, received, attempts, stage, pn;
    Handle entropy_source;
} bridge;

static void drain_uplink(void) {
    for (int k = 0; k < 32; ++k) {
        void *done = NULL;
        if (bridge.nic->status(bridge.nic, NULL, &done) || !done) return;
        for (int i = 0; i < 32; ++i)
            if (done == bridge.tx[i].data) bridge.tx[i].busy = 0;
    }
}

static void bridge_tx(const u8 *frame, unsigned length, int protected) {
    HW_CHECK(length <= 1514 && length >= 14 && chip.assoc);
    if (length > 1514 || length < 14) return;
    if (frame[12] == 0x88 && frame[13] == 0x8e) {
        // Only these two synthetic EAPOL replies can advance the fixture.
        // Never forward an authentication frame to the VirtIO uplink.
        const u8 *reply = bridge.stage == 0 ? station_second : station_fourth;
        unsigned n = bridge.stage == 0 ? sizeof station_second : sizeof station_fourth;
        HW_CHECK(!protected && (bridge.stage == 0 || bridge.stage == 2));
        if (length == n && !memcmp(frame, reply, n))
            bridge.stage++;
        else
            HW_CHECK(0);
        return;
    }
    HW_CHECK(bridge.entropy_source ? (protected && chip.keys == 2 && bridge.stage == 3) : !protected);
    drain_uplink();
    for (int i = 0; i < 32; ++i) {
        if (bridge.tx[i].busy) continue;
        memcpy(bridge.tx[i].data, frame, length);
        if (!bridge.nic->transmit(bridge.nic, 0, length, bridge.tx[i].data, NULL, NULL, NULL)) {
            bridge.tx[i].busy = 1;
            bridge.forwarded++;
        }
        return;
    }
    HW_CHECK(0);
}

static void bridge_rx(void) {
    if (!chip.assoc || chip.assoc == chip.leaves) return;
    if (bridge.entropy_source) {
        if (bridge.stage == 0 && ++bridge.attempts % 20 == 0)
            receive_ethernet(ap_first, sizeof ap_first, 0, 0, 0, 3);
        if (bridge.stage == 1) {
            bridge.stage = 2;
            receive_ethernet(ap_third, sizeof ap_third, 0, 0, 0, 3);
        }
        if (bridge.stage != 3 || chip.keys != 2) return;
    }
    drain_uplink();
    for (int i = 0; i < 4; i++) {
        u8 frame[2048];
        u64 size = sizeof frame;
        if (bridge.nic->receive(bridge.nic, NULL, &size, frame, 0, 0, 0)) return;
        if (size >= 14 && size <= 1514) {
            // The mock models an already decrypted, MIC-checked RX descriptor.
            int secure = !!bridge.entropy_source;
            receive_ethernet(frame, size, secure, ++bridge.pn, frame[0] & 1, secure ? 0xa43 : 3);
            bridge.received++;
        }
    }
}

// On this fixture alone the switch opens between driver instances. Only
// permit another boot after validating the entire first DMA lifetime.
static void unblock_radio(void) {
    HW_CHECK(chip.radio_off && chip.images == 1 && chip.nvm == 5 && !chip.calibration);
    HW_CHECK(!chip.scans && !chip.auth && !chip.tx && !chip.keys && !(chip.config[4] & 4));
    HW_CHECK(chip.dma_maps && chip.unmaps == chip.dma_maps && chip.freed == chip.dma_maps);
    if (chip.fault) return;
    chip.images = chip.nvm = chip.dma_maps = chip.unmaps = chip.freed = 0;
    chip.radio_off = 0;
    chip.restored = NULL;
}

// Model a firmware probe that cannot exit RF-kill while INIT is running.
// Only an actual OVMF notification at TPL_CALLBACK can change the input.
// If the driver masks that TPL until Scan returns this callback is too late.
static Handle platform_event;
static void platform_ready(Handle event, void *ctx) {
    HW_CHECK(chip.radio_off && chip.images == 1 && chip.idle_reads == 12);
    HW_CHECK(chip.resets == 3 && !chip.calibration && !chip.scans && !chip.tx);
    chip.radio_off = 0;
}

static u32 release_when_idle(u32 value) {
    if (chip.images == 1 && chip.resets == 3 && chip.os_alive && chip.bar[3] == 128 &&
        (value & 0x04000004) == 0x04000000 && ++chip.idle_reads == 12) {
        HW_CHECK(!bs->signal(platform_event));
        HW_CHECK(chip.radio_off);
    }
    return chip.radio_off ? value & ~0x08000000u : value | 0x08000000u;
}

static int enable_uplink(void) {
    network_drivers(1);
    Snp *s = bridge.nic = protocol(0, &snp_id);
    if (!s || !s->mode) return 0;
    if (!s->mode->state && s->start(s)) return 0;
    if (s->mode->state == 1 && s->init(s, 0, 0)) return 0;
    if (s->filters(s, 5, 0, 0, 0, 0)) return 0;
    memcpy(chip.mac, s->mode->mac, 6);
    static const u8 retry_mac[] = {2, 0x24, 0x43, 0x65, 0x66, 0x11};
    if (!memcmp(chip.mac, retry_mac, 6)) {
        chip.bar[0x24 / 4] = 0x40000;
        chip.radio_off = 1;
        chip.restored = unblock_radio;
    }
    static const u8 idle_mac[] = {2, 0x24, 0x43, 0x65, 0x66, 0x15};
    if (!memcmp(chip.mac, idle_mac, 6)) {
        if (bs->event(0x200, 8, platform_ready, NULL, &platform_event)) return 0;
        chip.bar[0x24 / 4] = 0x40000;
        chip.radio_off = chip.reload = 1;
        chip.read_gp = release_when_idle;
    }
    // Only the isolated test VM with our fictional MAC has no hardware RNG.
    // Install a fixture provider there. Never replace a platform provider.
    if (!memcmp(chip.mac, sample_mac, 6)) {
        if (protocol(0, &random_id) || bs->install(&bridge.entropy_source, &random_id, 0, &fixture_rng))
            return 0;
    }
    chip.sent = bridge_tx;
    chip.poll = bridge_rx;
    return 1;
}

static void disable_uplink(void) {
    if (platform_event) HW_CHECK(!bs->close(platform_event));
    if (bridge.entropy_source) {
        HW_CHECK(chip.keys == 2 && bridge.stage == 3);
        HW_CHECK(!bs->uninstall(bridge.entropy_source, &random_id, &fixture_rng));
    }
    drain_uplink();
    bridge.nic->shutdown(bridge.nic);
    bridge.nic->stop(bridge.nic);
}

// Mark the screen after *returning* from VueFI, so the QMP assertion also
// covers teardown. No extra protocol or test hook exists in the driver.
Status efi_main(Handle handle, System *system) {
    bs = system->boot;
    new_chip(bs);
    Handle device = 0;
    if (!enable_uplink()) return MODEL_ERROR(7);
    if (bs->install(&device, &pci_io_id, 0, &model)) return MODEL_ERROR(7);
    image_handle = handle;
    Loaded *self = protocol(handle, &loaded_id);
    Handle child = NULL;
    if (!self || !self->device || load_local_image(self->device, L"\\EFI\\STATION.EFI", &child))
        return MODEL_ERROR(14);
    Status result = bs->start(child, NULL, NULL);
    HW_CHECK(!result && !protocol(0, &wifi_id));
    HW_CHECK(chip.images == 2 + chip.reload && chip.chunks > 10 && chip.bytes > 200000 && chip.nvm == 5);
    HW_CHECK(chip.calibration == 2 && (!chip.reload || chip.idle_reads >= 13));
    HW_CHECK(chip.scans && chip.auth && chip.assoc && chip.leaves && bridge.forwarded && bridge.received);
    HW_CHECK(chip.unmaps == chip.dma_maps && chip.freed == chip.dma_maps);
    HW_CHECK(chip.config[4] == 2 && !chip.config[5] && rd(chip.config + 0x40) == 0x00928010 &&
             !chip.config[0x50]);
    HW_CHECK(!bs->uninstall(device, &pci_io_id, &model));
    disable_uplink();
    u32 color = chip.fault ? 0xdd0000u + chip.fault : 0x28cead;
    display = system->output_handle ? protocol(system->output_handle, &graphics_id) : NULL;
    if (!display) display = protocol(NULL, &graphics_id);
    if (display) display->blit(display, &color, 0, 0, 0, 0, 0, 96, 96, 0);
    for (;;)
        bs->stall(50000);
}
