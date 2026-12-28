/* SPDX-License-Identifier: GPL-2.0-only */
/* Modified for the polled UEFI Intel 9560 driver, 2026-12-28. See ../../ORIGINS.md. */
/*
 * iwl_mvm.c - the firmware conversation of the iwlwifi "mvm" operation mode (7000/8000/9000 firmware):
 * bring-up (INIT image for NVM and calibration, then the runtime image), firmware paging, the global commands
 * (antennas, PHY configuration, Bluetooth coexistence, DQA, the auxiliary station, PHY context, power, regulatory,
 * scan configuration), the dispatch of everything the firmware sends, and the status lines.
 *
 * Port of OpenBSD if_iwm.c (ISC): iwm_preinit/iwm_run_init_mvm_ucode/iwm_init_hw/iwm_load_ucode_wait_alive/
 * iwm_save_fw_paging/iwm_send_paging_cmd/iwm_rx_pkt, cross-checked with Linux iwlwifi mvm/fw.c and mvm/ops.c.
 */
#include "iwl.h"

USHORT g_hw_ready, g_hw_failed, g_hw_state;
ULONG g_crf_id;
UCHAR  g_hw_mac[6], g_hw_nss = 1;
USHORT g_init_complete, g_calib_complete;
USHORT g_alive_len;                             /* length of the ALIVE notification (22000 family)           */
UCHAR  g_alive_hdr[16];
static USHORT g_unhandled, g_last_unhandled, g_fw_errors_seen;
static USHORT g_unh_qid, g_unh_idx, g_unh_len, g_unh_by[256];
static UCHAR  g_unh_d[24];
static ULONG  g_last_fw_err, g_last_fw_err_cmd;

/* ---- antennas --------------------------------------------------------------------------------------- */
/* An omitted NVM mask leaves the firmware selection intact. A nonzero
 * restriction with no common chain must never fall back to antenna A. */
UCHAR iwl_valid_tx_ant(void)
{
   UCHAR a;

   if (g_cfg && IWL_IS_DVM(g_cfg->family))
      return g_nvm_tx_ant ? g_nvm_tx_ant : (UCHAR)ANT_A;
   a = (UCHAR)((g_fw.phy_config >> FW_PHY_CFG_TX_CHAIN_POS) & 0xF);
   if (g_nvm_tx_ant)
      a &= g_nvm_tx_ant;
   return a;
}

UCHAR iwl_valid_rx_ant(void)
{
   UCHAR a;

   if (g_cfg && IWL_IS_DVM(g_cfg->family))
      return g_nvm_rx_ant ? g_nvm_rx_ant : (UCHAR)ANT_A;
   a = (UCHAR)((g_fw.phy_config >> FW_PHY_CFG_RX_CHAIN_POS) & 0xF);
   if (g_nvm_rx_ant)
      a &= g_nvm_rx_ant;
   return a;
}

static int send_tx_ant(void)
{
   static UCHAR b[4];
   UCHAR tx = iwl_valid_tx_ant(), rx = iwl_valid_rx_ant();

   if (!tx || !rx) {
      dd_err("no common firmware and NVM antenna", ((ULONG)g_nvm_rx_ant << 4) | g_nvm_tx_ant);
      return -1;
   }
   put32((UCHAR FAR *)b, (ULONG)tx);
   return iwl_cmd1(CMD_TX_ANT_CONFIGURATION, (UCHAR FAR *)b, 4);
}

static int send_phy_cfg(USHORT type)
{
   static phy_cfg_cmd_t c;
   const ULONG chains = (0xFUL << FW_PHY_CFG_TX_CHAIN_POS) | (0xFUL << FW_PHY_CFG_RX_CHAIN_POS);

   /* As in iwl_mvm_get_phy_config, narrow both chain fields for INIT and
    * runtime and preserve every non-chain bit in the firmware PHY SKU. */
   c.phy_cfg = (g_fw.phy_config & ~chains) |
               ((ULONG)iwl_valid_tx_ant() << FW_PHY_CFG_TX_CHAIN_POS) |
               ((ULONG)iwl_valid_rx_ant() << FW_PHY_CFG_RX_CHAIN_POS);
   c.flow_trigger = g_fw.img[type].flow_trigger;
   c.event_trigger = g_fw.img[type].event_trigger;
   return iwl_cmd1(CMD_PHY_CONFIGURATION, (UCHAR FAR *)&c, sizeof(c));
}

/* ---- smart FIFO ------------------------------------------------------------------------------------- */
int iwl_send_sf(ULONG state, USHORT assoc)
{
   static sf_cfg_cmd_t c;
   static const ULONG def[5][2]  = { { 400, 160 }, { 400, 160 }, { 400, 160 }, { 400, 160 }, { 400, 160 } };
   static const ULONG full[5][2] = { { 2016, 320 }, { 2016, 320 }, { 10016, 2016 }, { 2016, 320 }, { 2016, 320 } };
   USHORT i;

   fmemset((UCHAR FAR *)&c, 0, sizeof(c));
   c.state = state;
   c.watermark[0] = 4096;                          /* SF_LONG_DELAY_ON: IWM_SF_W_MARK_SCAN                  */
   c.watermark[1] = assoc ? (g_jht && g_jht_mcs[1] && g_hw_nss >= 2 ? 8192UL : 4096UL) : 8192UL;   /* FULL_ON */
   for (i = 0; i < 5; i++) {
      c.long_delay_timeouts[i][0] = 1000000UL;      /* IWM_SF_LONG_DELAY_AGING_TIMER                          */
      c.long_delay_timeouts[i][1] = 1000000UL;
      c.full_on_timeouts[i][0] = assoc ? full[i][0] : def[i][0];
      c.full_on_timeouts[i][1] = assoc ? full[i][1] : def[i][1];
   }
   return iwl_cmd1(CMD_REPLY_SF_CFG, (UCHAR FAR *)&c, sizeof(c));
}

/* ---- PHY context (one: id 0, color 0) ----------------------------------------------------------------- */
int iwl_send_phy_ctxt(USHORT action, UCHAR ch, UCHAR cs, UCHAR cd, UCHAR width, UCHAR ctrl)
{
   static phy_ctx_cmd_uhb_t u;
   static phy_ctx_cmd_t c;
   ULONG rx = ((ULONG)iwl_valid_rx_ant() << PHY_RX_CHAIN_VALID_POS) | ((ULONG)cs << PHY_RX_CHAIN_CNT_POS) |
              ((ULONG)cd << PHY_RX_CHAIN_MIMO_CNT_POS);
   UCHAR band = (UCHAR)(ch > 14 ? PHY_BAND_5 : PHY_BAND_24);

   if (g_cmdver[CV_PHY] >= 3) {                    /* firmware 77: PHY_CONTEXT_CMD v3/v4: id, action, channel info (8 bytes), lmac_id, rxchain_info, dsp_cfg_flags, reserved */
      static UCHAR p3[32], rl[32];
      int rc;

      fmemset((UCHAR FAR *)p3, 0, sizeof(p3));
      put32((UCHAR FAR *)p3, ID_AND_COLOR(0, 0));
      put32((UCHAR FAR *)p3 + 4, (ULONG)action);
      put32((UCHAR FAR *)p3 + 8, (ULONG)ch);
      p3[12] = band; p3[13] = width; p3[14] = ctrl;
      if (!g_cmdver[CV_RLC])
         put32((UCHAR FAR *)p3 + 20, rx);
      rc = iwl_cmd1(CMD_PHY_CONTEXT, (UCHAR FAR *)p3, sizeof(p3));
      if (rc || g_cmdver[CV_RLC] != 2)
         return rc;
      fmemset((UCHAR FAR *)rl, 0, sizeof(rl));        /* RLC_CONFIG_CMD v2: phy_id, rx_chain_info, ... */
      put32((UCHAR FAR *)rl + 4, rx);
      return iwl_cmd1(WIDE_ID(DATA_PATH_GROUP, 0x08), (UCHAR FAR *)rl, sizeof(rl));
   }
   if (FW_CAPA(CAPA_ULTRA_HB_CHANNELS)) {         /* the wider channel-info layout                          */
      fmemset((UCHAR FAR *)&u, 0, sizeof(u));
      u.id_and_color = ID_AND_COLOR(0, 0);
      u.action = (ULONG)action;
      u.ci.channel = ch;
      u.ci.band = band;
      u.ci.width = width;
      u.ci.ctrl_pos = ctrl;
      u.txchain_info = iwl_valid_tx_ant();
      u.rxchain_info = rx;
      return iwl_cmd1(CMD_PHY_CONTEXT, (UCHAR FAR *)&u, sizeof(u));
   }
   fmemset((UCHAR FAR *)&c, 0, sizeof(c));
   c.id_and_color = ID_AND_COLOR(0, 0);
   c.action = (ULONG)action;
   c.ci.band = band;
   c.ci.channel = ch;
   c.ci.width = width;
   c.ci.ctrl_pos = ctrl;
   c.txchain_info = iwl_valid_tx_ant();
   c.rxchain_info = rx;
   return iwl_cmd1(CMD_PHY_CONTEXT, (UCHAR FAR *)&c, sizeof(c));
}

/* ---- power: constantly awake (CAM); no power save at all in this version ------------------------------ */
int iwl_send_power(void)
{
   static device_power_cmd_t d;

   d.flags = g_powersave ? DEVICE_POWER_FLAGS_POWER_SAVE_ENA_MSK : 0;   /* 0: continuously aware mode (CAM)    */
   d.reserved = 0;
   return iwl_cmd1(CMD_POWER_TABLE, (UCHAR FAR *)&d, sizeof(d));
}

/* ---- time quotas: the whole schedule for our binding (firmware without dynamic quota) ----------------- */
int iwl_send_quota(USHORT running)
{
   static quota_t q[MAX_BINDINGS];
   USHORT i, v1 = (USHORT)!FW_API(API_QUOTA_LOW_LATENCY);

   if (FW_CAPA(CAPA_DYNAMIC_QUOTA))
      return 0;
   fmemset((UCHAR FAR *)q, 0, sizeof(q));
   for (i = 0; i < MAX_BINDINGS; i++)
      q[i].id_and_color = FW_CTXT_INVALID;
   q[0].id_and_color = ID_AND_COLOR(0, 0);         /* binding 0 = PHY context 0                              */
   q[0].quota = running ? (ULONG)MAX_QUOTA : 0UL;
   if (v1) {                                       /* v1: 12-byte entries                                    */
      static UCHAR b[MAX_BINDINGS * 12];

      for (i = 0; i < MAX_BINDINGS; i++) {
         put32((UCHAR FAR *)b + i * 12, q[i].id_and_color);
         put32((UCHAR FAR *)b + i * 12 + 4, q[i].quota);
         put32((UCHAR FAR *)b + i * 12 + 8, q[i].max_duration);
      }
      return iwl_cmd1(CMD_TIME_QUOTA, (UCHAR FAR *)b, sizeof(b));
   }
   return iwl_cmd1(CMD_TIME_QUOTA, (UCHAR FAR *)q, sizeof(q));
}

/* ---- auxiliary station (scanning), Bluetooth, regulatory ------------------------------------------------- */
static int add_aux_sta(void)
{
   static add_sta_cmd_t c;
   ULONG st = ADD_STA_SUCCESS;
   USHORT qid = (USHORT)(FW_CAPA(CAPA_DQA_SUPPORT) ? DQA_AUX_QUEUE : LEGACY_AUX_QUEUE);
   static const ULONG qbit[16] = { 1UL, 2UL, 4UL, 8UL, 0x10UL, 0x20UL, 0x40UL, 0x80UL, 0x100UL, 0x200UL, 0x400UL,
                                   0x800UL, 0x1000UL, 0x2000UL, 0x4000UL, 0x8000UL };
   int rc;

   if (!IWL_IS_GEN2(g_cfg->family) && iwl_enable_txq(AUX_STA_ID, qid, TX_FIFO_MCAST, MAX_TID_COUNT))
      return -1;
   fmemset((UCHAR FAR *)&c, 0, sizeof(c));
   c.sta_id = AUX_STA_ID;
   if (FW_API(API_STA_TYPE))
      c.station_type = STA_AUX_ACTIVITY;
   c.mac_id_n_color = ID_AND_COLOR(MAC_INDEX_AUX, 0);
   if (!IWL_IS_GEN2(g_cfg->family))               /* gen2/gen3: queues are created by a command, after the station exists */
      c.tfd_queue_msk = qbit[qid];
   c.tid_disable_tx = 0xFFFF;
   rc = iwl_cmd_status(CMD_ADD_STA, (UCHAR FAR *)&c, (USHORT)(FW_API(API_STA_TYPE) ? sizeof(c) : ADD_STA_CMD_V7_SIZE), &st);
   if (rc == 0 && (st & 0xFF) != ADD_STA_SUCCESS)
      rc = -2;
   if (rc == 0 && IWL_IS_GEN2(g_cfg->family)) {
      USHORT q;

      if (iwl22_txq_alloc(AUX_STA_ID, MAX_TID_COUNT, 16, &q))   /* the auxiliary station's queue, 16 descriptors */
         rc = -3;
   }
   return rc;
}

UCHAR g_btmode = 3;                                    /* PROTOCOL.INI BTCOEX = n: 0 disable, 1 NW, 2 BT, 3 WIFI (default), 4 do not send the command (diagnostic) */

static int send_bt_init(void)
{
   static bt_coex_cmd_t c;

   if (g_btmode == 4)
      return 0;
   c.mode = (ULONG)g_btmode;
   c.enabled_modules = (IWL_IS_GEN2(g_cfg->family) || g_btmode == 0) ? 0UL : BT_COEX_HIGH_BAND_RET;   /* iwx enables no module on 22000/AX210; Linux sends 0 with BT_COEX_DISABLE */
   return iwl_cmd1(CMD_BT_CONFIG, (UCHAR FAR *)&c, sizeof(c));
}

/* Ask for the current hardware profile. Never set a country on behalf of
 * the user. A CHUB event invalidates the snapshot, including during scan. */
static USHORT refresh_country = 1;
int iwl_country_update(void)
{
   mcc_update_cmd_t c;
   if (!FW_CAPA(CAPA_LAR_SUPPORT) || !refresh_country) return 0;
   fmemset(&c, 0, sizeof(c));
   c.mcc = (USHORT)(('Z' << 8) | 'Z');
   c.source_id = MCC_SOURCE_GET_CURRENT;
   USHORT v3 = !!FW_CAPA(CAPA_LAR_SUPPORT_V3);
   refresh_country = 0;
   if (iwl_cmd(CMD_MCC_UPDATE, (UCHAR *)&c, v3 ? sizeof(c) : MCC_UPDATE_CMD_V1_SIZE,
               (UCHAR *)0, 0, CMDF_WANT_RESP) ||
       iwl_apply_channels(g_resp, g_resp_len, v3 ? 16 : 12)) {
      refresh_country = 1;
      dd_err("invalid channel profile", g_resp_len);
      return -1;
   }
   return refresh_country ? -1 : 0;
}

/* ---- firmware paging (the CPU2 image lives in host memory; 8000 family) ------------------------------------ */
static DMA    g_pg[NUM_OF_FW_PAGING_BLOCKS];
static USHORT g_pg_nblk, g_pg_last;

static int setup_paging(void)
{
   static UCHAR cmd[12 + NUM_OF_FW_PAGING_BLOCKS * 4];
   fwimg_t *im = &g_fw.img[UCODE_REGULAR];
   USHORT  sec, i, pages;
   ULONG   off = 0;

   if (!im->paging_size)
      return 0;
   for (sec = 0; sec < im->nsec; sec++)
      if (im->sec[sec].devoff == PAGING_SEPARATOR_SECTION)
         break;
   sec++;
   if (sec + 1 >= im->nsec) {
      dd_err("paging: CSS or paging section missing", (ULONG)sec);
      return -1;
   }
   pages = (USHORT)(im->paging_size >> PAGE_2_EXP_SIZE);
   g_pg_nblk = (USHORT)(((pages - 1) >> 3) + 1);
   g_pg_last = (USHORT)(pages - ((g_pg_nblk - 1) << 3));
   if (g_pg_nblk + 1 > NUM_OF_FW_PAGING_BLOCKS)
      return -2;
   if (!g_pg[0].phys) {                            /* first bring-up: CSS block + paging blocks              */
      if (dma_big_alloc((ULONG)FW_PAGING_SIZE, 4096, &g_pg[0]) != 0)
         return -3;
      for (i = 1; i <= g_pg_nblk; i++)
         if (dma_big_alloc(PAGING_BLOCK_SIZE, 4096, &g_pg[i]) != 0)
            return -3;
   }
   /* CSS: the section right after the separator */
   if (blob_read(&g_fwblob, im->sec[sec].off, g_pg[0].va,
                 (USHORT)(im->sec[sec].len < FW_PAGING_SIZE ? im->sec[sec].len : FW_PAGING_SIZE)))
      return -4;
   sec++;
   for (i = 1; i <= g_pg_nblk; i++) {
      USHORT n = (i < g_pg_nblk) ? (USHORT)PAGING_BLOCK_SIZE : (USHORT)(g_pg_last << PAGE_2_EXP_SIZE);

      if (off + n > im->sec[sec].len)
         n = (USHORT)(im->sec[sec].len - off);
      if (blob_read(&g_fwblob, im->sec[sec].off + off, g_pg[i].va, n))
         return -4;
      off += n;
   }
   fmemset((UCHAR FAR *)cmd, 0, sizeof(cmd));
   put32((UCHAR FAR *)cmd, PAGING_CMD_IS_SECURED | PAGING_CMD_IS_ENABLED | (ULONG)g_pg_last);
   put32((UCHAR FAR *)cmd + 4, (ULONG)BLOCK_2_EXP_SIZE);
   put32((UCHAR FAR *)cmd + 8, (ULONG)g_pg_nblk);
   for (i = 0; i <= g_pg_nblk; i++)
      put32((UCHAR FAR *)cmd + 12 + i * 4, g_pg[i].phys >> PAGE_2_EXP_SIZE);
   return iwl_cmd1(WIDE_ID(LONG_GROUP, CMD_FW_PAGING_BLOCK), (UCHAR FAR *)cmd, sizeof(cmd));
}

/* ---- notifications and answers --------------------------------------------------------------------------- */
void iwl_rx_pkt(USHORT code, UCHAR qid, UCHAR idx, UCHAR FAR *p, USHORT len)
{
   if (g_cfg && IWL_IS_DVM(g_cfg->family)) {
      iwl6_rx_pkt(code, qid, idx, p, len);
      return;
   }
   (void)idx;
   switch (code) {
   case CMD_ALIVE:
      if (IWL_IS_GEN2(g_cfg->family) && len >= 68) {   /* mvm_alive_resp v3..v6: status, flags, lmac (48B x 2), umac (16B), sku_id (12B @116), imr (16B @128) */
         g_alive_len = len;
         g_err_table = get32(p + 20);
         g_sched_base = get32(p + 40);
         g_umac_err_table = get32(p + (len == 68 ? 60 : 108));
         if (len >= 128) {
            g_sku_id[0] = get32(p + 116);
            g_sku_id[1] = get32(p + 120);
            g_sku_id[2] = get32(p + 124);
         } else {
            g_sku_id[0] = g_sku_id[1] = g_sku_id[2] = 0UL;
         }
         g_alive_ok = (USHORT)(get16(p) == 0xCAFE);
         fmemcpy((UCHAR FAR *)g_alive_hdr, p, 16);
      } else if (len == sizeof(alive_v3_t)) {
         alive_v3_t FAR *a = (alive_v3_t FAR *)p;

         g_err_table = a->error_event_table_ptr;
         g_umac_err_table = a->error_info_addr;
         g_sched_base = a->scd_base_ptr;
         g_alive_ok = (USHORT)(a->status == ALIVE_STATUS_OK);
      } else if (len == sizeof(alive_v2_t)) {
         alive_v2_t FAR *a = (alive_v2_t FAR *)p;

         g_err_table = a->v1.error_event_table_ptr;
         g_umac_err_table = a->error_info_addr;
         g_sched_base = a->v1.scd_base_ptr;
         g_alive_ok = (USHORT)(a->v1.status == ALIVE_STATUS_OK);
      } else if (len == sizeof(alive_v1_t)) {
         alive_v1_t FAR *a = (alive_v1_t FAR *)p;

         g_err_table = a->error_event_table_ptr;
         g_sched_base = a->scd_base_ptr;
         g_alive_ok = (USHORT)(a->status == ALIVE_STATUS_OK);
      } else
         dd_err("ALIVE of unknown length", (ULONG)len);
      g_alive = 1;
      break;
   case CMD_CALIB_RES_NOTIF_PHY_DB:
      iwl_phydb_store(p, len);
      g_calib_complete = 1;
      break;
   case CMD_INIT_COMPLETE_NOTIF:
      g_init_complete = 1;
      break;
   case CMD_STATISTICS_NOTIF:                     /* sent every few hundred ms; not used                    */
   case CMD_MFUART_LOAD_NOTIF:
      break;
   case CMD_MCC_CHUB_UPDATE:
      refresh_country = 1;
      break;
   case CMD_REPLY_RX_PHY:
      iwl_rx_phy(p, len);
      break;
   case CMD_REPLY_RX_MPDU:
      if (g_cfg->family >= IWL_FAM_9000)
         iwl_rx_mpdu_mq(p, len);
      else
         iwl_rx_mpdu(p, len);
      break;
   case CMD_BA_NOTIF:
      if (IWL_IS_GEN2(g_cfg->family))
         iwl22_ba_notif(p, len);
      else
         txa_ba_notif(p, len);
      break;
   case CMD_TX:
      iwl_tx_done(qid, idx, p, len);
      break;
   case CMD_MISSED_BEACONS_NOTIF:
      if (len >= sizeof(missed_beacons_notif_t) &&
          ((missed_beacons_notif_t FAR *)p)->consec_missed_beacons_since_last_rx > 24UL)
         sta_lost();                               /* about 2.5 s without a beacon from the AP               */
      break;
   case WIDE_ID(0, CMD_SCAN_COMPLETE_UMAC):
   case WIDE_ID(LONG_GROUP, CMD_SCAN_COMPLETE_UMAC):
      iwl_scan_done(p, len);
      break;
   case CMD_TIME_EVENT_NOTIF:
      iwl_te_notif(p, len);
      break;
   case CMD_REPLY_ERROR:
      if (len >= sizeof(error_resp_t)) {
         g_fw_errors_seen++;
         g_last_fw_err = ((error_resp_t FAR *)p)->error_type;
         g_last_fw_err_cmd = ((error_resp_t FAR *)p)->cmd_id;
         dd_err("firmware reports an error for command", g_last_fw_err_cmd);
      }
      break;
   case WIDE_ID(REGULATORY_AND_NVM_GROUP, CMD_PNVM_INIT_COMPLETE):
      g_pnvm_complete = 1;
      break;
   case WIDE_ID(DATA_PATH_GROUP, 0xF8):           /* undocumented AX210 fw 77 notification                  */
      break;
   case WIDE_ID(PHY_OPS_GROUP, CMD_CT_KILL_NOTIF):
      dd_err("the adapter is at its critical temperature", (ULONG)get16(p));
      g_fw_error++;
      break;
   default:
      if (qid & 0x80) {                            /* an unsolicited notification we do not use              */
         g_unhandled++;
         g_last_unhandled = code;
         g_unh_qid = qid;
         g_unh_idx = idx;
         g_unh_len = len;
         fmemcpy((UCHAR FAR *)g_unh_d, p, (USHORT)(len < 24 ? len : 24));
         if (code < 256 && g_unh_by[code] < 0xFFFF)
            g_unh_by[code]++;
      }
      break;
   }
}

/* ---- bring-up ------------------------------------------------------------------------------------------- */
static void step(USHORT n)
{
   g_hw_state = n;
   tcom('['); tcom('i'); th8((UCHAR)n); tcom(']');
}

static int fail(const char *what, ULONG v)
{
   dd_err(what, v);
   if (g_fw_error)
      iwl_dump_fw_error();
   g_hw_failed = 1;
   return -1;
}

/* 9560: keep the complete low nibble for CSR_HW_IF_CONFIG_REG. The
 * auxiliary MAC stepping override in Linux is for BZ, not Cannon Lake. */
static int read_hw_rev(void)
{
   ULONG wfpm, initial, gp;

   g_hw_rev = iwl_rd(CSR_HW_REV);
   if (!g_hw_rev || iwl_invalid_read(g_hw_rev)) {
      dd_bus_fault();
      return fail("invalid MAC revision", g_hw_rev);
   }
   iwl_wr(CSR_INT_MASK, 0);
   iwl_wr(CSR_INT, 0xFFFFFFFFUL);
   iwl_wr(CSR_FH_INT_STATUS, 0xFFFFFFFFUL);
   if (iwl_prepare_card_hw())
      return fail("PCI ownership unavailable", g_hw_rev);
   initial = iwl_rd(CSR_GP_CNTRL);
   if (iwl_invalid_read(initial)) {
      dd_bus_fault();
      return fail("MAC unavailable", initial);
   }
   iwl_set(CSR_GP_CNTRL, CSR_GP_CNTRL_REG_FLAG_INIT_DONE);
   if (!iwl_poll(CSR_GP_CNTRL, CSR_GP_CNTRL_REG_FLAG_MAC_CLOCK_READY,
                 CSR_GP_CNTRL_REG_FLAG_MAC_CLOCK_READY, 25000) || !iwl_nic_lock()) {
      /* No rings are active during this early probe. Undo only the
       * INIT_DONE and access requests that this probe actually added. */
      gp = iwl_rd(CSR_GP_CNTRL);
      if (iwl_invalid_read(gp))
         dd_bus_fault();
      else
         iwl_clr(CSR_GP_CNTRL, ~initial & (CSR_GP_CNTRL_REG_FLAG_INIT_DONE |
                                             CSR_GP_CNTRL_REG_FLAG_MAC_ACCESS_REQ));
      return fail("MAC clock not ready", gp);
   }
   wfpm = iwl_prph_rd(PRPH_WFPM_CTRL_REG);
   if (iwl_invalid_read(wfpm)) {
      dd_bus_fault();
      iwl_nic_unlock();
      return fail("WFPM unavailable", wfpm);
   }
   iwl_prph_wr(PRPH_WFPM_CTRL_REG, wfpm | PRPH_ENABLE_WFPM);
   /* Read the companion and CNVi IDs under MAC access before RF_ID. */
   g_crf_id = iwl_prph_rd(PRPH_SD_REG_VER);
   (void)iwl_prph_rd(PRPH_AUX_MISC_REG);
   (void)iwl_prph_rd(PRPH_WFPM_OTP_CFG1);
   iwl_nic_unlock();
   g_hw_rf_id = iwl_rd(CSR_HW_RF_ID);
   if (iwl_invalid_read(g_hw_rf_id)) {
      dd_bus_fault();
      return fail("RF ID unavailable", g_hw_rf_id);
   }
   /* Linux iwl_pci_gen1_2_probe reasserts PCI ownership and OS_ALIVE
    * after identification. Keep this separate from start_hw's check
    * before touching HPM and resetting the device. */
   if (iwl_prepare_card_hw())
      return fail("PCI ownership unavailable after probe", g_hw_rf_id);
   return 0;
}

static int load_init_image(void)
{
   int   rc;

   g_init_complete = g_calib_complete = 0;
   iwl_phydb_reset();
   rc = iwl_load_ucode(UCODE_INIT);
   if (rc == IWL_RADIO_UNREADABLE || rc == IWL_RADIO_BLOCKED)
      return rc;
   if (rc)
      return fail("the INIT firmware did not start", (ULONG)(USHORT)(-rc));
   if (iwl_post_alive())
      return fail("post-ALIVE setup failed (INIT)", 0UL);
   return 0;
}

static int run_init_image(void)
{
   ULONG t0;
   int rc = load_init_image();
   if (rc)
      return rc;
   step(0x10);
   if (iwl_nvm_init())
      return fail("the NVM could not be read", 0UL);
   /* Split-image 9560 probe. Linux stops the probe without calibration
    * under RF-kill and starts a fresh INIT on interface open. UEFI has
    * no background rfkill service. Wait once, with the MAC stopped, and
    * keep only this activation's validated factory data for the retry. */
   if (g_hw_err || g_fw_error)
      return fail("device fault after NVM", 0UL);
   rc = iwl_check_rfkill();
   if (rc < 0)
      return rc;
   if (rc == IWL_RADIO_BLOCKED) {
      step(0x13);
      if (iwl_stop_device(0))
         return -1;
      if ((rc = iwl_wait_idle_radio()) != 0)
         return rc;
      step(0x14);
      if (iwl_start_hw())
         return fail("restart after probe failed", iwl_rd(CSR_GP_CNTRL));
      if ((rc = iwl_wait_radio()) != 0 || (rc = load_init_image()) != 0)
         return rc;
   }
   if ((rc = iwl_wait_radio()) != 0)
      return rc;
   step(0x11);
   if (send_tx_ant() || send_phy_cfg(UCODE_INIT))
      return fail("INIT configuration commands failed", 0UL);
   step(0x12);
   t0 = dd_ms();
   while (!(g_init_complete && g_calib_complete)) {   /* the firmware calibrates, sends PHY DB sections      */
      hw_wait(g_init_complete ? &g_calib_complete : &g_init_complete, 100);
      if (g_fw_error)
         return fail("firmware error during calibration", g_err_table);
      if ((long)(dd_ms() - t0) > 2000L)
         return fail(g_init_complete ? "no PHY calibration from INIT" : "no INIT_COMPLETE from the firmware",
                     (ULONG)((g_init_complete << 1) | g_calib_complete));
   }
   return 0;
}

static void send_soc_conf(void)
{
   static UCHAR soc[8];                            /* SOC_CONFIGURATION_CMD (SYSTEM_GROUP 1): discrete vs integrated CNVi */
   ULONG soc_fl = 0UL;

   fmemset((UCHAR FAR *)soc, 0, sizeof(soc));
   if (!g_cfg->integrated) {
      soc_fl = 1UL;                                /* SOC_CONFIG_CMD_FLAGS_DISCRETE                          */
   } else {
      if (g_cfg->ltr_delay)
         soc_fl |= ((ULONG)g_cfg->ltr_delay << 2) & 0x0CUL;
      if (g_cfg->low_latency)
         soc_fl |= 2UL;                            /* SOC_CONFIG_CMD_FLAGS_LOW_LATENCY                       */
   }
   put32((UCHAR FAR *)soc + 0, soc_fl);
   put32((UCHAR FAR *)soc + 4, (ULONG)g_cfg->xtal_latency);
   if (iwl_cmd1(WIDE_ID(SYSTEM_GROUP, CMD_SOC_CONFIGURATION), (UCHAR FAR *)soc, 8))
      tstr("[iwl: SOC configuration command refused]");
}

int hw_fw_dead(void)
{
   return g_hw_ready && (g_fw_error || g_hw_err || g_rfkill);
}

void hw_recover(void)
{
   /* No automatic radio reset or retransmission after a device fault. */
}

int hw_up(void)
{
   USHORT ac;
   int   rc;
   static const UCHAR fifo[4] = { TX_FIFO_BE, TX_FIFO_BK, TX_FIFO_VI, TX_FIFO_VO };

   g_hw_failed = 0;
   g_hw_ready = 0;
   step(1);
   if (!g_cfg)
      return fail("no supported adapter", 0UL);
   if (IWL_IS_3945(g_cfg->family))
      return iwl39_up();
   if (IWL_IS_DVM(g_cfg->family))
      return iwl6_up();
   if (!g_fwblob.done)
      return fail("the firmware file has not been written to the device", 0UL);
   step(2);
   if (iwl_fw_parse())
      return fail("the firmware file is not usable", g_fwblob.len);
   if (g_cmdver[CV_TLC] >= 4)                      /* firmware 77: no LQ_CMD (the firmware's rate scaling is mandatory); RX block ack uses RX_BAID_ALLOCATION_CONFIG_CMD (capability BAID_ML = 63 is set; ADD_STA with a BA tid made firmware 77 assert) */
      g_ax_tlc = 1;
   step(3);
   /* PCI IO and DMA mapping are owned by the EFI binding. */
   step(5);
   if (iwl_trans_alloc())
      return fail("not enough DMA memory for the rings", (ULONG)dma_free_bytes());
   step(6);
   if (read_hw_rev())
      return -1;
   step(7);
   if (iwl_start_hw())
      return fail("the adapter could not be started", iwl_rd(CSR_GP_CNTRL));
   step(8);
   if ((rc = run_init_image()) != 0)
      return rc;
   step(0x20);
   if (iwl_stop_device(0))
      return -1;
   if (iwl_start_hw())
      return fail("the adapter could not be restarted after INIT", iwl_rd(CSR_GP_CNTRL));
   if ((rc = iwl_wait_radio()) != 0)
      return rc;
   step(0x21);
   rc = iwl_load_ucode(UCODE_REGULAR);
   if (rc == IWL_RADIO_UNREADABLE || rc == IWL_RADIO_BLOCKED)
      return rc;
   if (rc)
      return fail("the runtime firmware did not start", (ULONG)(USHORT)(-rc));
   if (iwl_post_alive())
      return fail("post-ALIVE setup failed", 0UL);
   if ((rc = iwl_wait_radio()) != 0)
      return rc;
   step(0x22);
   if (setup_paging())
      return fail("firmware paging setup failed", g_fw.img[UCODE_REGULAR].paging_size);
   step(0x23);
   /* The 9560 uses separate images. Configure Smart FIFO on the runtime
    * image after paging, not on the calibration image. */
   if (iwl_send_sf(SF_INIT_OFF, 0))
      return fail("runtime Smart FIFO setup failed", 0UL);
   if (send_tx_ant() || iwl_phydb_send() || send_phy_cfg(UCODE_REGULAR) || send_bt_init())
      return fail("runtime configuration (antennas, PHY DB, PHY, BT) failed", 0UL);
   if (FW_CAPA(CAPA_SOC_LATENCY_SUPPORT))
      send_soc_conf();
   step(0x24);
   if (FW_CAPA(CAPA_DQA_SUPPORT)) {
      static UCHAR dqa[4];

      put32((UCHAR FAR *)dqa, (ULONG)DQA_CMD_QUEUE);
      if (iwl_cmd1(WIDE_ID(DATA_PATH_GROUP, CMD_DQA_ENABLE), (UCHAR FAR *)dqa, 4))
         return fail("DQA_ENABLE failed", 0UL);
   }
   if (add_aux_sta())
      return fail("the auxiliary station could not be added", 0UL);
   step(0x25);
   if (iwl_send_phy_ctxt((USHORT)FW_CTXT_ACTION_ADD, g_nvm_nchan ? g_nvm_chan[0] : 1, 1, 1, 0, 0))
      return fail("PHY context add failed", 0UL);
   if (FW_CAPA(CAPA_CT_KILL_BY_FW)) {
      static temp_report_ths_cmd_t ths;            /* no thresholds (num_temps 0): the firmware handles CT-kill  */

      if (iwl_cmd1(WIDE_ID(PHY_OPS_GROUP, CMD_TEMP_REPORTING_THRESHOLDS), (UCHAR FAR *)&ths, sizeof(ths)))
         tstr("[iwl: temperature thresholds refused]");
   }
   if (iwl_send_power())
      return fail("POWER_TABLE failed", 0UL);
   step(0x26);
   if (!g_nvm_nchan || iwl_country_update())
      return fail("no regulatory channel table", 0);
   if (FW_CAPA(CAPA_UMAC_SCAN) && iwl_scan_config())   /* the LMAC scan (7000 family) needs no configuration */
      return fail("scan configuration failed", 0UL);
   step(0x27);
   for (ac = 0; ac < 4; ac++)
      if (iwl_enable_txq(STATION_ID, (USHORT)((FW_CAPA(CAPA_DQA_SUPPORT) ? DQA_MIN_MGMT_QUEUE : 0) + ac),
                         fifo[ac], TID_NON_QOS))
         return fail("a data queue could not be enabled", (ULONG)ac);
   {
      static beacon_filter_cmd_t bf;               /* all zero: beacon filtering off                         */

      iwl_cmd1(CMD_REPLY_BEACON_FILTERING, (UCHAR FAR *)&bf, sizeof(bf));
   }
   iwl_mac_reset();
   fmemcpy(g_mymac, g_hw_mac, 6);
   g_hw_nss = (UCHAR)(((iwl_valid_rx_ant() & 3) == 3) ? 2 : 1);
   if ((rc = iwl_wait_radio()) != 0)
      return rc;
   step(0x64);
   g_hw_ready = 1;
   tstr("[iwl: ready, firmware "); tstr(g_fw.version); tstr("]"); tnl();
   return 0;
}

void hw_down(void)
{
   if (g_cfg && IWL_IS_3945(g_cfg->family)) {
      iwl39_down();
      return;
   }
   if (!g_hw_ready && !g_hw_state)
      return;
   if (g_joined)
      sta_leave();
   g_hw_ready = 0;
   iwl_stop_device(1);
   iwl_trans_off();
   g_hw_state = 0;
}
