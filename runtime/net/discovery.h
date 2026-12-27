#pragma once
#include "../pci.h"
#include "../protocols.h"

// A firmware taking the short USB boot path may not have bound its
// network driver yet. Ask it to connect just the network controllers.
static void network_drivers(int all_controllers) {
    if (!bs->connect || (!all_controllers && protocol(0, &snp_id))) return;
    Handle *list = 0;
    u64 count = 0;
    if (bs->handles(2, &pci_io_id, 0, &count, &list)) return;
    for (u64 i = 0; i < count; i++) {
        PciIo *io = protocol(list[i], &pci_io_id);
        u32 class;
        if (io && io->config && !io->config(io, 2, 8, 1, &class) && (class >> 24) == 2)
            bs->connect(list[i], 0, 0, 1);
    }
    if (list) bs->free(list);
}
