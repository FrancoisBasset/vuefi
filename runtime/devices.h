#pragma once
#include "net/discovery.h"

static void driver_inventory(void) {
    firmware_drivers.snp = protocol(0, &snp_id) != 0;
    firmware_drivers.managedNetwork = protocol(0, &net_binding_id) != 0;
    firmware_drivers.wifi = protocol(0, &wifi_id) != 0;
    firmware_drivers.supplicant =
        protocol(0, &supplicant_binding_id) != 0 || protocol(0, &supplicant_id) != 0;
    firmware_drivers.audioIo = protocol(0, &audio_io_id) != 0;
}

static void detect_network_drivers(void) {
    network_drivers(1);
    driver_inventory();
    sys.status = firmware_drivers.snp || firmware_drivers.wifi || firmware_drivers.managedNetwork
                     ? L"UEFI network protocols detected"
                     : L"No UEFI network protocol found. Try USB tethering.";
}

static void scan_hardware(void) {
    driver_inventory();
    num_pci_devices = device_limit = 0;
    Handle *list = 0;
    u64 n = 0;
    if (bs->handles(2, &pci_io_id, 0, &n, &list)) return;
    for (u64 i = 0; i < n; ++i) {
        PciIo *io = protocol(list[i], &pci_io_id);
        u32 id, class;
        if (!io || io->config(io, 2, 0, 1, &id) || io->config(io, 2, 8, 1, &class)) continue;
        Text type;
        switch (class >> 16) {
        case 0x0401:
            type = L"Audio";
            break;
        case 0x0403:
            type = L"HD Audio";
            break;
        case 0x0480:
            type = L"Multimedia";
            break;
        case 0x0200:
            type = L"Ethernet";
            break;
        case 0x0280:
            type = L"Network";
            break;
        default:
            continue;
        }
        hw_add(list[i], id, class >> 8, type);
        if ((class >> 24) == 2)
            hw_stage(list[i], L"Not queried", L"PCI device found. Check the UEFI protocols.");
    }
    if (list) bs->free(list);
}

#if USE_REPORT
// The only writer exposed by this API builds a fixed ASCII report. Never
// accept a user filename or reuse an existing file, even if it is empty.
static u8 report_body[16384];
static int diagnostics_length;
static void report_text(Text text) {
    while (text && *text && diagnostics_length < COUNT(report_body)) {
        int c = *text++;
        report_body[diagnostics_length++] = (u8)((c >= 32 && c <= 126) || c == '\r' || c == '\n' ? c : '?');
    }
}
static void report_number(int n) {
    u16 buf[16];
    int i = COUNT(buf) - 1;
    buf[i] = 0;
    do {
        buf[--i] = '0' + n % 10;
        n /= 10;
    } while (n > 0);
    report_text(buf + i);
}
static void report_protocol(Text name, int present) {
    report_text(L"\r\n");
    report_text(name);
    report_text(present ? L": present" : L": absent");
}
static void report_build(void) {
    driver_inventory();
    diagnostics_length = 0;
    report_text(L"VueFI hardware report\r\nUEFI ");
    report_text(sys.version);
    report_text(L" / GOP ");
    report_number(sys.width);
    report_text(L"x");
    report_number(sys.height);
    report_text(L"\r\nAudio output: ");
    report_text(sys.audio_device);
    report_text(L"\r\nAudio status: ");
    report_text(audio_status());
    if (sys.usb_audio) {
        report_text(L"\r\nUSB audio: ");
        report_text(sys.usb_audio);
    }
    report_protocol(L"UEFI Audio I/O", firmware_drivers.audioIo);
    report_protocol(L"Simple Network", firmware_drivers.snp);
    report_protocol(L"Managed Network Service Binding", firmware_drivers.managedNetwork);
    report_protocol(L"Wi-Fi 2", firmware_drivers.wifi);
    report_protocol(L"Supplicant", firmware_drivers.supplicant);
    report_text(L"\r\nPCI devices: ");
    report_number(num_pci_devices);
    if (device_limit) report_text(L" (truncated)");
    for (int i = 0; i < num_pci_devices; ++i) {
        Hardware *d = pci_inventory + i;
        report_text(L"\r\n\r\n");
        report_text(d->type);
        report_text(L" ");
        report_text(d->id);
        report_text(L" class=");
        report_text(d->class_id);
        report_text(L"\r\nDriver: ");
        report_text(d->driver);
        report_text(L"\r\nStatus: ");
        report_text(d->status);
        if (d->state[0]) {
            report_text(L"\r\nSTATESTS=");
            report_text(d->state);
        }
        if (d->codec[0]) {
            report_text(L"\r\nCodec: ");
            report_text(d->codec);
        }
        if (d->rate) {
            report_text(L"\r\nPCM stereo 16-bit Hz=");
            report_number(d->rate);
            report_text(L" pin=");
            report_number(d->pin);
            report_text(L" mixer=");
            report_number(d->mixer);
            report_text(L" DAC=");
            report_number(d->dac);
        }
    }
    report_text(L"\r\n");
}
static Text report_write(File *dir) {
    static u16 name[] = {'V', 'U', 'E', 'F', 'I', '0', '0', '1', '.', 'T', 'X', 'T', 0};
    static u16 result[32];
    for (int i = 1; i < 1000; ++i) {
        name[5] = '0' + i / 100;
        name[6] = '0' + i / 10 % 10;
        name[7] = '0' + i % 10;
        File *target = 0;
        Status s = dir->open(dir, &target, name, 1, 0);
        if (!s) {
            target->close(target);
            continue;
        }
        if (s != 0x800000000000000eULL) return L"Cannot check destination";
        if (dir->open(dir, &target, name, 0x8000000000000003ULL, 0)) return L"Cannot create report";
        u64 size = diagnostics_length;
        s = target->write(target, &size, report_body);
        if (!s && target->flush) s = target->flush(target);
        Status closed = target->close(target);
        if (s || closed || size != (u64)diagnostics_length) return L"Incomplete report";
        copy(result, L"Saved ", COUNT(result));
        copy(result + 6, name, COUNT(result) - 6);
        return result;
    }
    return L"Report names exhausted";
}
static void export_report(int index) {
    if (fault) return;
    if ((u32)index >= (u32)sys.volume_count || sys.volumes[index].read_only) {
        sys.status = L"Choose a writable volume";
        return;
    }
    report_build();
    Volume *volume = protocol(sys.volumes[index].handle, &volume_id);
    File *dir;
    if (diagnostics_length >= COUNT(report_body))
        sys.status = L"Report too large";
    else if (!volume || volume->root(volume, &dir))
        sys.status = L"Cannot access volume";
    else {
        sys.status = report_write(dir);
        dir->close(dir);
    }
}
#endif
