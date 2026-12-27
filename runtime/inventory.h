#pragma once
// Only hardware identifiers and bounded, driver-defined strings enter reports.
// No PCI serial numbers, MAC addresses, credentials or application input.
typedef struct {
    void *handle;
    u16 id[10], class_id[7], codec[10], state[9];
    Text type, driver, status;
    int rate, pin, dac, mixer;
} Hardware;
static Hardware pci_inventory[48];
static int num_pci_devices, device_limit;
static void hw_hex(u16 *to, u32 value, int digits) {
    to[digits] = 0;
    for (int i = digits - 1; i >= 0; --i, value >>= 4)
        to[i] = L"0123456789ABCDEF"[value & 15];
}
static void hw_id(u16 *to, u32 vendor, u32 device_id) {
    hw_hex(to, vendor, 4);
    to[4] = ':';
    hw_hex(to + 5, device_id, 4);
}
static Hardware *hardware(void *handle) {
    for (int i = 0; i < num_pci_devices; i++)
        if (pci_inventory[i].handle == handle) return pci_inventory + i;
    return 0;
}
static void hw_stage(void *handle, Text driver, Text stage) {
    Hardware *d = hardware(handle);
    if (!d) return;
    d->driver = driver;
    d->status = stage;
}
static Hardware *hw_add(void *handle, u32 id, u32 class_id, Text type) {
    if (num_pci_devices == COUNT(pci_inventory)) {
        device_limit = 1;
        return 0;
    }
    Hardware *d = &pci_inventory[num_pci_devices++];
    memset(d, 0, sizeof(*d));
    d->handle = handle;
    hw_id(d->id, id, id >> 16);
    hw_hex(d->class_id, class_id, 6);
    d->type = type;
    d->status = L"Not claimed";
    d->driver = L"None";
    return d;
}
