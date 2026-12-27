/* SPDX-License-Identifier: GPL-2.0-only */
/* Modified for the polled UEFI Intel 9560 driver, 2026-12-27. See ../../ORIGINS.md. */
/*
 * iwl_cfg.c - the devices this back end knows, their configuration, and the back end's identity functions.
 *
 * PCI ids and family assignments follow Linux iwlwifi (pcie/drv.c, cfg/7000.c, cfg/8000.c, cfg/9000.c) and
 * OpenBSD if_iwm.c (iwm_attach). To add a device of a family that is already supported, add a line to
 * g_devs[]. To add a family, see docs/ADDING-A-DEVICE.md: the family-specific code paths are marked with
 * g_cfg->family tests (firmware download, NVM layout, interrupt work-arounds, receive queue type).
 */
#include "iwl.h"

/* ---- compile-time checks of the firmware structures (sizes from OpenBSD if_iwmreg.h, gcc) ------------ */
#define SIZE_IS(t, n)  typedef char chk_##t[(sizeof(t) == (n)) ? 1 : -1]
SIZE_IS(alive_v1_t, 44);
SIZE_IS(alive_v2_t, 64);
SIZE_IS(alive_v3_t, 68);
SIZE_IS(nvm_access_cmd_t, 8);
SIZE_IS(phy_cfg_cmd_t, 12);
SIZE_IS(sf_cfg_cmd_t, 92);
SIZE_IS(scd_txq_cfg_cmd_t, 12);
SIZE_IS(add_sta_cmd_t, 48);
SIZE_IS(add_sta_key_cmd_t, 76);
SIZE_IS(phy_ctx_cmd_t, 36);
SIZE_IS(phy_ctx_cmd_uhb_t, 40);
SIZE_IS(binding_cmd_t, 28);
SIZE_IS(mac_ctx_cmd_t, 148);
SIZE_IS(mac_data_sta_t, 44);
SIZE_IS(time_event_cmd_t, 36);
SIZE_IS(time_event_resp_t, 16);
SIZE_IS(device_power_cmd_t, 4);
SIZE_IS(mac_power_cmd_t, 40);
SIZE_IS(beacon_filter_cmd_t, 44);
SIZE_IS(mcast_filter_cmd_t, 12);
SIZE_IS(mcc_update_cmd_t, 28);
SIZE_IS(lq_cmd_t, 88);
SIZE_IS(tx_cmd_t, 56);
SIZE_IS(tx_resp_t, 40);
SIZE_IS(rx_phy_info_t, 68);
SIZE_IS(scan_config_t, 36);
SIZE_IS(scan_chan_umac_t, 8);
SIZE_IS(missed_beacons_notif_t, 20);
SIZE_IS(error_resp_t, 20);
SIZE_IS(temp_report_ths_cmd_t, 20);
SIZE_IS(bt_coex_cmd_t, 8);
SIZE_IS(rx_transfer_desc_t, 16);
SIZE_IS(rx_completion_desc_t, 32);
SIZE_IS(tx_cmd_gen3_t, 28);
SIZE_IS(context_info_gen3_t, 104);
SIZE_IS(prph_scratch_t, 1660);
SIZE_IS(dvm_rxon_t, 50);
SIZE_IS(dvm_timing_t, 20);
SIZE_IS(dvm_node_t, 92);
SIZE_IS(dvm_tx_cmd_t, 56);
SIZE_IS(dvm_lq_cmd_t, 88);
SIZE_IS(dvm_scan_hdr_t, 28);
SIZE_IS(dvm_scan_essid_t, 34);
SIZE_IS(dvm_scan_chan_t, 12);
SIZE_IS(dvm_rx_stat_t, 60);
SIZE_IS(dvm_tx_stat_t, 36);
SIZE_IS(dvm_calib_cfg_t, 92);
SIZE_IS(dvm_wimax_coex_t, 68);
SIZE_IS(dvm_pmgt_t, 36);
SIZE_IS(dvm_btcoex_t, 12);
SIZE_IS(dvm_crit_temp_t, 12);
SIZE_IS(dvm_txpower_t, 4);

static const iwl_cfg_t cfg_9560 = { IWL_FAM_9000, IWL_NVM_EXT, 0, 1, 32768U, "iwlwifi-9000-pu-b0-jf-b0-46.ucode", 1, (char *)0, 0, 0, 0, 650 };   /* CNVi, "Jefferson Peak" radio */

const iwl_cfg_t *g_cfg;

int hw_pci_match(USHORT ven, USHORT dev, USHORT subven, USHORT subdev)
{
   if (ven != 0x8086 || dev != 0xA370 || subven != 0x8086 || subdev != 0x0034)
      return 0;
   g_cfg = &cfg_9560;
   return 1;
}
