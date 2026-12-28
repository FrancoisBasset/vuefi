/* SPDX-License-Identifier: GPL-2.0-only */
#include "driver.h"

// A switch event can be missed while the service timer is idle between
// a survey and Join. Check the input again before either operation.
Status check_radio(void) {
    if (!g_hw_ready || io_fault() || g_fw_error || g_hw_err) return FAULT;
    int state = iwl_check_rfkill();
    if (state)
        report(state < 0 ? L"9560 cannot read radio status"
                         : L"9560 radio blocked - check airplane mode, then Scan");
    return state ? FAULT : 0;
}

Status activate(void) {
    if (g_hw_failed || !device_available()) return NOT_READY;
    if (g_hw_ready) return check_radio();
    if (!g_fwblob.done) return NOT_READY;
    reset_error();
    Status s = enable_device();
    if (!s && !clock_start()) s = TIMEOUT;
    if (s)
        dd_err(s == DENIED        ? "PCI device unavailable"
               : s == NOT_READY   ? "PCI power unavailable"
               : s == TIMEOUT     ? "clock unavailable"
               : s == NO_MEDIA    ? "radio blocked before start"
               : s == UNSUPPORTED ? "PCI or DMA unsupported"
                                  : "PCI setup failed",
               (u32)s);
    else {
        int rc = hw_up();
        if (io_fault()) {
            dd_err("PCI or DMA error", 0);
            s = FAULT;
        } else if (rc == IWL_RADIO_UNREADABLE) {
            // Avoid further BAR writes on an unresponsive device. Quiesce
            // through the bus backend and leave bus mastering disabled.
            dd_bus_fault();
            s = FAULT;
        } else if (rc == IWL_RADIO_BLOCKED)
            s = NO_MEDIA;
        else if (rc || hw_fw_dead())
            s = FAULT;
    }
    drop_firmware();
    if (s) {
        g_hw_failed = 1;
        if (release_device()) {
            report(L"9560 cannot release PCI device");
            return FAULT;
        }
        return s;
    }
    fmemcpy(mode.mac, g_hw_mac, 6);
    fmemcpy(mode.permanent, g_hw_mac, 6);
    return 0;
}
