/* SPDX-License-Identifier: GPL-2.0-only */
/* Modified for the polled UEFI Intel 9560 driver, 2026-12-27. See ../../ORIGINS.md. */
/*
 * iwl_scan.c - scanning with the firmware's UMAC scan (SCAN_CFG_CMD once, SCAN_REQ_UMAC per scan).
 *
 * Port of OpenBSD if_iwm.c iwm_config_umac_scan / iwm_umac_scan / iwm_fill_probe_req (ISC), offsets checked
 * against gcc's layout of the iwm structures (iwm_scan_req_umac v1/v7/v8, tails v1/v2). Use only passive discovery on the NVM channel list. Beacons and probe responses arrive as ordinary received frames (REPLY_RX_MPDU) and go to the
 * station's scan table; the scan ends with SCAN_COMPLETE_UMAC.
 */
#include "iwl.h"

USHORT g_scan_done, g_scan_n;
static DMA    g_sbuf;
static USHORT g_sbuf_ok;

static const UCHAR g_rates24[12] = { 0x82, 0x84, 0x8B, 0x96, 0x0C, 0x12, 0x18, 0x24, 0x30, 0x48, 0x60, 0x6C };
static const UCHAR g_rates5[8]   = { 0x8C, 0x12, 0x98, 0x24, 0xB0, 0x48, 0x60, 0x6C };

static int buf(void)
{
   if (!g_sbuf_ok) {
      if (dma_get(2048, &g_sbuf))
         return -1;
      g_sbuf_ok = 1;
   }
   fmemset(DPTR(g_sbuf), 0, 2048);
   return 0;
}

int iwl_scan_config(void)
{
   UCHAR FAR *c;
   USHORT n, i;

   if (buf())
      return -1;
   c = DPTR(g_sbuf);
   if (IWL_IS_GEN2(g_cfg->family) && FW_API(56)) {   /* API_REDUCED_SCAN_CONFIG: enable_cam, promisc, bcast_sta_id (0xFF), reserved, tx_chains, rx_chains */
      c[2] = (UCHAR)(g_cmdver[CV_SCANCFG] >= 5 ? 0 : 0xFF);   /* SCAN_CFG version 5 and up: the broadcast station field is deprecated */
      put32(c + 4, (ULONG)iwl_valid_tx_ant());
      put32(c + 8, (ULONG)iwl_valid_rx_ant());
      return iwl_cmd1(WIDE_ID(LONG_GROUP, CMD_SCAN_CFG), c, 12);
   }
   n = (g_nvm_nchan < g_fw.n_scan_channels) ? g_nvm_nchan : g_fw.n_scan_channels;
   put32(c + 4, (ULONG)iwl_valid_tx_ant());        /* tx_chains                                             */
   put32(c + 8, (ULONG)iwl_valid_rx_ant());        /* rx_chains                                             */
   put32(c + 12, SCAN_CONFIG_RATES_ALL | (SCAN_CONFIG_RATES_ALL << 16));   /* legacy and supported rates    */
   c[24] = 10;                                     /* dwell: active, passive, fragmented, extended (UNASSOC) */
   c[25] = 110;
   c[26] = 44;
   c[27] = 90;
   fmemcpy(c + 28, (UCHAR FAR *)g_hw_mac, 6);
   c[34] = AUX_STA_ID;                             /* bcast_sta_id                                          */
   c[35] = 0;                                      /* channel_flags                                         */
   for (i = 0; i < n; i++)
      c[36 + i] = g_nvm_chan[i];
   put32(c, SCAN_CONFIG_FLAG_ACTIVATE | SCAN_CONFIG_FLAG_ALLOW_CHUB_REQS | SCAN_CONFIG_FLAG_SET_TX_CHAINS |
            SCAN_CONFIG_FLAG_SET_RX_CHAINS | SCAN_CONFIG_FLAG_SET_AUX_STA_ID | SCAN_CONFIG_FLAG_SET_ALL_TIMES |
            SCAN_CONFIG_FLAG_SET_LEGACY_RATES | SCAN_CONFIG_FLAG_SET_MAC_ADDR | SCAN_CONFIG_FLAG_SET_CHANNEL_FLAGS |
            ((ULONG)n << 26) | SCAN_CONFIG_FLAG_CLEAR_FRAGMENTED);
   return iwl_cmd1(WIDE_ID(LONG_GROUP, CMD_SCAN_CFG), c, (USHORT)(36 + g_fw.n_scan_channels));
}

/* The probe request template: v2 has three band segments, v1 two. Returns its size. */
static void fill_preq(UCHAR FAR *pr, USHORT nbands)
{
   UCHAR FAR *b = pr + 4 + nbands * 4 + 4;         /* buf[]: after mac_header, band_data[], common_data     */
   USHORT k = 0, s, i;
   UCHAR FAR *seg = pr + 4;                        /* band_data[0]                                          */

   b[k++] = 0x40; b[k++] = 0;                      /* probe request, no flags                               */
   k += 2;                                         /* duration: filled by the hardware                       */
   for (i = 0; i < 6; i++) b[k++] = 0xFF;          /* DA                                                    */
   fmemcpy(b + k, (UCHAR FAR *)g_hw_mac, 6); k += 6;
   for (i = 0; i < 6; i++) b[k++] = 0xFF;          /* BSSID                                                 */
   k += 2;                                         /* sequence: filled by the hardware                       */
   b[k++] = 0; b[k++] = 0;                         /* SSID element (the hardware inserts the SSID)          */
   put16(pr, 0);                                   /* mac_header.offset                                     */
   put16(pr + 2, k);                               /* mac_header.len                                        */

   s = k;                                          /* 2.4 GHz: rates, extended rates, [DS parameter set]    */
   b[k++] = 1; b[k++] = 8;
   for (i = 0; i < 8; i++) b[k++] = g_rates24[i];
   b[k++] = 50; b[k++] = 4;
   for (i = 8; i < 12; i++) b[k++] = g_rates24[i];
   if (FW_CAPA(CAPA_DS_PARAM_SET_IE_SUPPORT)) {
      b[k++] = 3; b[k++] = 1; b[k++] = 0;
   }
   put16(seg, s);
   put16(seg + 2, (USHORT)(k - s));

   if (g_nvm_5ghz) {                               /* 5 GHz: rates                                          */
      s = k;
      b[k++] = 1; b[k++] = 8;
      for (i = 0; i < 8; i++) b[k++] = g_rates5[i];
      put16(seg + 4, s);
      put16(seg + 6, (USHORT)(k - s));
   }

   s = k;                                          /* both bands: HT capabilities (20 MHz, short GI 20)     */
   if (g_nvm_11n) {
      b[k++] = 45; b[k++] = 26;
      b[k++] = 0x2C; b[k++] = 0x00;                /* SM power save disabled, short GI 20                   */
      b[k++] = 0x03;                               /* A-MPDU parameters                                     */
      b[k++] = 0xFF;                               /* rx MCS 0-7                                            */
      b[k++] = (UCHAR)(((iwl_valid_rx_ant() & 3) == 3) ? 0xFF : 0x00);   /* rx MCS 8-15                       */
      for (i = 0; i < 21; i++) b[k++] = 0;
   }
   put16(pr + 4 + nbands * 4, s);                  /* common_data                                           */
   put16(pr + 4 + nbands * 4 + 2, (USHORT)(k - s));
}

/* A passive UMAC request may use only the intersection of the factory
 * table and the latest firmware profile. The controller's global scan
 * configuration retains the hardware ceiling for later profile updates. */
static USHORT pick_scan_chans(UCHAR *out, USHORT max)
{
   USHORT i, n = 0;
   for (i = 0; i < g_nvm_nchan && n < max; i++)
      if (iwl_channel_allowed(g_nvm_chan[i]))
         out[n++] = g_nvm_chan[i];
   return n;
}

int hw_scan(void)
{
   UCHAR ch[52];
   UCHAR FAR *r, FAR *d, FAR *tail;
   USHORT base, tlen, n, i, ext = (USHORT)FW_API(API_SCAN_EXT_CHAN_VER), chanoff;
   USHORT gf;

   if (!g_hw_ready || !FW_CAPA(CAPA_UMAC_SCAN) || g_cmdver[CV_SCAN] >= 12 ||
       g_fw.n_scan_channels > sizeof(ch) || iwl_country_update())
      return -1;
   if (buf())
      return -2;
   r = DPTR(g_sbuf);
   if (FW_API(API_ADAPTIVE_DWELL_V2))      { base = SCAN_REQ_UMAC_SIZE_V8; chanoff = 48; }
   else if (FW_API(API_ADAPTIVE_DWELL))    { base = SCAN_REQ_UMAC_SIZE_V7; chanoff = 44; }
   else                                    { base = SCAN_REQ_UMAC_SIZE_V1; chanoff = 32; }
   tlen = (USHORT)(ext ? SCAN_TAIL_V2_SIZE : SCAN_TAIL_V1_SIZE);
   if ((USHORT)(base + 8 * g_fw.n_scan_channels + tlen) > 2048)
      return -3;

   put32(r + 8, SCAN_PRIORITY_HIGH);               /* ooc_priority                                          */
   if (FW_API(API_ADAPTIVE_DWELL)) {
      r[19] = 2;                                   /* adwell default APs (low band), social channels         */
      r[20] = 10;
      put16(r + 22, 300);                          /* adwell_max_budget for a full scan                     */
      put32(r + 40, SCAN_PRIORITY_HIGH);
      if (FW_API(API_ADAPTIVE_DWELL_V2)) {
         r[16] = 10;                               /* active_dwell[LB]                                       */
         if (IWL_IS_GEN2(g_cfg->family)) {
            r[17] = 10;                            /* active_dwell[HB] (second LMAC)                         */
            r[18] = 8;                             /* v9: adwell_default_hb_n_aps (reserved in v8)            */
         }
         r[21] = 0x02;                             /* general_flags2: ALLOW_CHNL_REORDER                    */
         r[44] = 110;                              /* passive_dwell[LB]                                     */
         if (IWL_IS_GEN2(g_cfg->family))
            r[45] = 110;                           /* passive_dwell[HB]                                     */
      } else {
         r[16] = 10; r[17] = 110; r[18] = 44;      /* active, passive, fragmented                           */
      }
   } else {
      r[16] = 90; r[17] = 10; r[18] = 110; r[19] = 44;   /* extended, active, passive, fragmented          */
      put32(r + 28, SCAN_PRIORITY_HIGH);
   }

   if (IWL_IS_GEN2(g_cfg->family)) {              /* Linux: IWL_SCAN_PRIORITY_EXT_6 for a regular scan       */
      put32(r + 8, 6UL);
      put32(r + 40, 6UL);
   }
   d = r + base;                                   /* channel configurations                                */
   n = pick_scan_chans(ch, g_fw.n_scan_channels);
   if (!n) return -1;
   for (i = 0; i < n; i++) {
      d[i * 8 + 4] = ch[i];                        /* channel_num                                           */
      if (ext) {                                   /* channel config v2: channel_num, band (2.4 GHz = 1, 5 GHz = 0), iter_count, iter_interval */
         d[i * 8 + 5] = (UCHAR)(ch[i] <= 14 ? 1 : 0);
         d[i * 8 + 6] = 1;
      } else
         d[i * 8 + 5] = 1;                         /* v1: iter_count                                        */
   }
   r[chanoff + 1] = (UCHAR)n;                      /* channel.count                                         */

   gf = UMAC_SCAN_GEN_FLAGS_PASSIVE | UMAC_SCAN_GEN_FLAGS_PASS_ALL | UMAC_SCAN_GEN_FLAGS_ITER_COMPLETE;
   if (FW_CAPA(CAPA_DS_PARAM_SET_IE_SUPPORT) && FW_CAPA(CAPA_WFA_TPC_REP_IE_SUPPORT))
      gf |= UMAC_SCAN_GEN_FLAGS_RRM_ENABLED;
   gf |= FW_API(API_ADAPTIVE_DWELL) ? UMAC_SCAN_GEN_FLAGS_ADAPTIVE_DWELL : UMAC_SCAN_GEN_FLAGS_EXTENDED_DWELL;
   put16(r + 12, gf);                              /* general_flags                                         */

   tail = d + 8 * g_fw.n_scan_channels;
   tail[2] = 1;                                    /* schedule[0]: interval 0, one iteration                 */
   fill_preq(tail + 12, (USHORT)(ext ? 3 : 2));

   tlen = (USHORT)(base + 8 * g_fw.n_scan_channels + tlen);
   g_scan_done = SCAN_PENDING;
   sta_age();
   if (iwl_cmd1(WIDE_ID(LONG_GROUP, CMD_SCAN_REQ_UMAC), r, tlen))
      return -4;
   g_scan_n++;
   return 0; /* The owner pumps the reply ring until the final notification. */
}

void hw_scan_cancel(void)
{
   static UCHAR ab[8];
   iwl_cmd1(WIDE_ID(LONG_GROUP, CMD_SCAN_ABORT_UMAC), ab, 8);
}

/* SCAN_COMPLETE_NTF_UMAC_API_S_VER_1. A single foreground scan
 * uses uid 0. Ignore unrelated notifications. A completed iteration is
 * not the final result and may still be followed by an abort. */
void iwl_scan_done(const UCHAR FAR *p, USHORT len)
{
   if (g_scan_done != SCAN_PENDING || (len >= 4 && get32(p) != 0))
      return;
   if (len < 16 || (p[6] != 1 && p[6] != 2)) {
      dd_err("invalid scan completion", len < 16 ? len : p[6]);
      g_scan_done = SCAN_MALFORMED;
      return;
   }
   g_scan_done = p[6] == 1 ? SCAN_FINISHED : SCAN_ABORTED;
}
