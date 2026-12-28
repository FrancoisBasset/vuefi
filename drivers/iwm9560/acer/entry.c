/* SPDX-License-Identifier: GPL-2.0-only */
// This dedicated EFI application owns the handoff. The ordinary boot
// service driver never includes this entry point.
#include "station.h"
#include "platform.h"
#include "target.h"
#include "board.h"

#define TARGET_TITLE L"Acer Predator PH317-52   /   Intel 9560   /   PCI 2"
static Hardware hardware;

static Text check_board(void) {
    Text reason = check_target();
    if (reason) return reason;
    if (!check_dmar(qual_xsdt, hardware.dma)) return L"Table de protection DMA non reconnue";
    hardware.bar = (u64)gp_register - CSR_GP_CNTRL;
    return NULL;
}
#include "loader.h"
