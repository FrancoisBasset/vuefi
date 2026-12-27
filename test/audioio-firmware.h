// Only built in a separate, temporary QEMU fixture. Load a supplied,
// checksum-verified driver into OVMF and bind it to the emulated HDA
// controller before invoking the unchanged application entry point.
#undef efi_main
#include "driver.h"
Status efi_main(Handle handle, System *system) {
    st = system;
    bs = st->boot;
    Handle driver = 0;
    Status status = bs->load(0, handle, 0, (void *)driver_bytes, sizeof driver_bytes, &driver);
    if (!status) status = bs->start(driver, 0, 0);
    Handle *list = 0;
    u64 count = 0;
    if (!status && !bs->handles(2, &pci_io_id, 0, &count, &list)) {
        for (u64 i = 0; i < count; i++) {
            PciIo *io = protocol(list[i], &pci_io_id);
            u32 cls = 0;
            if (io && !io->config(io, 2, 8, 1, &cls) && (cls >> 16) == 0x0403) bs->connect(list[i], 0, 0, 1);
        }
        bs->free(list);
    }
    return audioio_test_entry(handle, system);
}
