/* SPDX-License-Identifier: GPL-2.0-only */
/* Modified for the polled UEFI Intel 9560 driver, 2026-12-28. See ../../ORIGINS.md. */
/*
 * Keep the INIT calibration sections for the runtime image. The INIT firmware may send the
 * highest channel group first. Runtime needs CFG, NCH, PAPD and TXP in ascending group order.
 */
#include "iwl.h"

#define PHYDB_MAX 24

/* cmd_queue copies the complete section into its own DMA buffer. Keeping these records in
 * ordinary memory also lets a group grow on replacement without consuming a second slot. */
static UCHAR g_sections[PHYDB_MAX][MAX_CMD_PAYLOAD_SIZE];
typedef struct { USHORT type, grp, slot, len; } phyent_t;
static phyent_t g_ent[PHYDB_MAX];
USHORT          g_phydb_n;
static USHORT   g_phydb_invalid;

void iwl_phydb_reset(void)
{
   g_phydb_n = 0;
   g_phydb_invalid = 0;
}

/* p: { USHORT type; USHORT length; data } */
void iwl_phydb_store(UCHAR FAR *p, USHORT len)
{
   USHORT type, dl, grp = 0, i, j;
   phyent_t *e;

   if (len < 4) {
      g_phydb_invalid = 1;
      return;
   }
   type = get16(p);
   dl = get16(p + 2);
   if (type != PHY_DB_CFG && type != PHY_DB_CALIB_NCH &&
       type != PHY_DB_CALIB_CHG_PAPD && type != PHY_DB_CALIB_CHG_TXP)
      return;
   if (!dl || dl > len - 4 || dl > MAX_CMD_PAYLOAD_SIZE - 4) {
      g_phydb_invalid = 2;
      return;
   }
   if (type == PHY_DB_CALIB_CHG_PAPD || type == PHY_DB_CALIB_CHG_TXP) {
      if (dl < 2) {
         g_phydb_invalid = 3;
         return;
      }
      grp = get16(p + 4);
   }

   /* Sort only the small index. Repeated (type, group) records replace their old payload. */
   for (i = 0; i < g_phydb_n; i++)
      if (g_ent[i].type > type || (g_ent[i].type == type && g_ent[i].grp >= grp))
         break;
   if (i == g_phydb_n || g_ent[i].type != type || g_ent[i].grp != grp) {
      if (g_phydb_n == PHYDB_MAX) {
         g_phydb_invalid = 4;
         return;
      }
      for (j = g_phydb_n; j > i; j--)
         g_ent[j] = g_ent[j - 1];
      g_ent[i].slot = g_phydb_n++;
      g_ent[i].type = type;
      g_ent[i].grp = grp;
   }
   e = &g_ent[i];
   e->len = (USHORT)(dl + 4);
   fmemcpy(g_sections[e->slot], p, e->len);
}

int iwl_phydb_send(void)
{
   USHORT i;

   if (g_phydb_invalid) {
      dd_err("PHY DB: incomplete or oversized calibration", (ULONG)g_phydb_invalid);
      return -1;
   }
   if (g_phydb_n < 1 || g_ent[0].type != PHY_DB_CFG) {
      dd_err("PHY DB: no CFG section from the INIT firmware", (ULONG)g_phydb_n);
      return -1;
   }
   if (g_phydb_n < 2 || g_ent[1].type != PHY_DB_CALIB_NCH) {
      dd_err("PHY DB: no CALIB_NCH section from the INIT firmware", (ULONG)g_phydb_n);
      return -2;
   }
   for (i = 0; i < g_phydb_n; i++) {
      phyent_t *e = &g_ent[i];

      if (iwl_cmd1(CMD_PHY_DB, g_sections[e->slot], e->len)) {
         dd_err("PHY DB: calibration command failed", ((ULONG)e->type << 16) | e->grp);
         return -3;
      }
   }
   return 0;
}
