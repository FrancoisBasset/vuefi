/* SPDX-License-Identifier: GPL-2.0-only */
#include "driver.h"

#if !IWM_HEADLESS
static Text diagnostic;
static u16 detail[96];

Text description(void) {
    return diagnostic ? diagnostic : L"Intel Wireless-AC 9560";
}
void reset_error(void) {
    diagnostic = NULL;
}
void report(Text reason) {
    diagnostic = reason;
}
static void hex(unsigned *i, u32 v, int width) {
    for (int j = width - 1; j >= 0; --j)
        detail[(*i)++] = "0123456789ABCDEF"[(v >> (j * 4)) & 15];
}
void dd_err(const char *why, ULONG value) {
    if (diagnostic) return;
    unsigned i = 0;
    for (const char *s = "9560 "; *s; ++s)
        detail[i++] = *s;
    hex(&i, g_hw_state, 2);
    detail[i++] = ' ';
    hex(&i, value, 8);
    detail[i++] = ' ';
    while (i + 1 < COUNT(detail) && *why)
        detail[i++] = *why++;
    // Keep the post-probe reading and the probed silicon IDs together.
    // These are chip versions, never the MAC address or a network name.
    if (g_hw_state == 0x13 && i + 34 < COUNT(detail)) {
        for (const char *s = " rev "; *s; s++)
            detail[i++] = *s;
        hex(&i, g_hw_rev, 4);
        for (const char *s = " CRF "; *s; s++)
            detail[i++] = *s;
        hex(&i, g_crf_id, 8);
        for (const char *s = " RF "; *s; s++)
            detail[i++] = *s;
        hex(&i, g_hw_rf_id, 8);
    }
    detail[i] = 0;
    report(detail);
}
#endif
