/* SPDX-License-Identifier: GPL-2.0-only */
#include "includes.h"
#include "common.h"
#include "rsn_supp/wpa.h"
#include "crypto/sha1.h"
#include "driver.h"

static struct {
    struct wpa_sm *sm;
    enum wpa_states state;
    int failed, group;
} session;

typedef struct {
    const u8 *rsn, *extension;
    int legacy;
} Security;

static int elements(const net_t *ap, Security *out) {
    if (!ap->len || ap->len > 32 || ap->ielen < 12 || ap->ielen > sizeof ap->ie) return 0;
    int named = 0;
    for (unsigned i = 12; i < ap->ielen;) {
        const u8 *e = ap->ie + i;
        if (ap->ielen - i < 2 || e[1] > ap->ielen - i - 2) return 0;
        switch (e[0]) {
        case WLAN_EID_SSID:
            if (named++ || e[1] != ap->len || !fmemeq(e + 2, ap->ssid, ap->len)) return 0;
            break;
        case WLAN_EID_RSN:
            if (out->rsn) return 0;
            out->rsn = e;
            break;
        case WLAN_EID_RSNX:
            if (out->extension || !e[1]) return 0;
            out->extension = e;
            break;
        case WLAN_EID_VENDOR_SPECIFIC:
            if (e[1] >= 4 && WPA_GET_BE32(e + 2) == WPA_IE_VENDOR_TYPE) out->legacy = 1;
            break;
        }
        i += e[1] + 2;
    }
    return named == 1;
}

int ap_mode(const net_t *ap) {
    Security ie = {0};
    if (!elements(ap, &ie)) return 0;
    if (!ap->sec) return ie.rsn || ie.extension || ie.legacy ? 0 : OPEN;
    struct wpa_ie_data rsn;
    if (!ie.rsn || ie.rsn[1] < 18 || wpa_parse_wpa_ie_rsn(ie.rsn, ie.rsn[1] + 2, &rsn) ||
        rsn.proto != WPA_PROTO_RSN || !(rsn.key_mgmt & WPA_KEY_MGMT_PSK) ||
        !(rsn.pairwise_cipher & WPA_CIPHER_CCMP) || rsn.group_cipher != WPA_CIPHER_CCMP ||
        (rsn.capabilities & WPA_CAPABILITY_MFPR))
        return 0;
    return WPA2;
}

static void set_state(void *ctx, enum wpa_states state) {
    session.state = state;
    g_authorized = state == WPA_COMPLETED && g_ptk_on && session.group && !session.failed;
}
static enum wpa_states get_state(void *ctx) {
    return session.state;
}
static void abort_auth(void *ctx) {
    session.failed = 1;
    g_authorized = 0;
}
static void deauthenticate(void *ctx, u16 reason) {
    abort_auth(ctx);
}
static void *network(void *ctx) {
    return ctx;
}
static int bssid(void *ctx, u8 *out) {
    fmemcpy(out, g_jbssid, 6);
    return 0;
}
static int set_key(void *ctx, int link, enum wpa_alg alg, const u8 *address, int index, int tx, const u8 *seq,
                   size_t seq_len, const u8 *key, size_t len, enum key_flag flags) {
    static const u8 broadcast[6] = {255, 255, 255, 255, 255, 255};
    // hostap first probes an optional RX-only slot. The 9560 uses a
    // single PTK slot. Decline the probe and wait for the real RX+TX key.
    if (flags == KEY_FLAG_PAIRWISE_NEXT) return -1;
    int unicast = !!(flags & KEY_FLAG_PAIRWISE);
    if (link != -1 || alg != WPA_ALG_CCMP || !key || len != 16 || !seq || seq_len != 6 || !address ||
        !fmemeq(address, unicast ? g_jbssid : broadcast, 6) ||
        (unicast ? (index || !tx || flags != KEY_FLAG_PAIRWISE_RX_TX)
                 : (index < 0 || index > 3 || !(flags & KEY_FLAG_GROUP) || !(flags & KEY_FLAG_RX))) ||
        sta_key_add((u8 *)key, len, unicast, index)) {
        abort_auth(ctx);
        return -1;
    }
    sta_set_rsc(unicast, index, seq);
    if (!unicast) session.group = 1;
    return 0;
}
static int send_eapol(void *ctx, const u8 *dest, u16 proto, const u8 *payload, size_t n) {
    u8 packet[1536];
    if (proto != ETH_P_EAPOL || n > sizeof(packet) - 14 || !fmemeq(dest, g_jbssid, 6)) return -1;
    fmemcpy(packet, dest, 6);
    fmemcpy(packet + 6, g_mymac, 6);
    WPA_PUT_BE16(packet + 12, proto);
    fmemcpy(packet + 14, payload, n);
    int rc = sta_eapol_tx(packet, n + 14);
    wipe(packet, n + 14);
    if (rc) abort_auth(ctx);
    return rc;
}
static u8 *alloc_eapol(void *ctx, u8 type, const void *data, u16 len, size_t *n, void **body) {
    *n = 4 + len;
    u8 *p = os_zalloc(*n);
    if (!p) return NULL;
    p[0] = 2;
    p[1] = type;
    WPA_PUT_BE16(p + 2, len);
    if (data) fmemcpy(p + 4, data, len);
    if (body) *body = p + 4;
    return p;
}
static int protection(void *ctx, const u8 *ap, int type, int key_type) {
    return fmemeq(ap, g_jbssid, 6) ? 0 : -1;
}
static int beacon(void *ctx) {
    return -1;
} // The selected beacon is pinned before association.
static void cancel_timeout(void *ctx) {}
static int add_pmkid(void *ctx, void *nc, const u8 *ap, const u8 *id, const u8 *fils, const u8 *pmk,
                     size_t len, u32 lifetime, u8 threshold, int akmp) {
    return -1;
}
static int remove_pmkid(void *ctx, void *nc, const u8 *ap, const u8 *id, const u8 *fils) {
    return -1;
}

void rsn_end(void) {
    if (session.sm) wpa_sm_deinit(session.sm);
    wipe(&session, sizeof session);
    g_authorized = 0;
}

int rsn_begin(const net_t *ap, const char *password) {
    Security ie = {0};
    if (ap_mode(ap) != WPA2 || !elements(ap, &ie) || session.sm) return -1;
    struct wpa_sm_ctx *ctx = os_zalloc(sizeof *ctx);
    if (!ctx) return -1;
    *ctx = (struct wpa_sm_ctx){.ctx = &session,
                               .get_state = get_state,
                               .set_state = set_state,
                               .deauthenticate = deauthenticate,
                               .reconnect = abort_auth,
                               .get_network_ctx = network,
                               .get_bssid = bssid,
                               .set_key = set_key,
                               .ether_send = send_eapol,
                               .alloc_eapol = alloc_eapol,
                               .get_beacon_ie = beacon,
                               .mlme_setprotection = protection,
                               .cancel_auth_timeout = cancel_timeout,
                               .add_pmkid = add_pmkid,
                               .remove_pmkid = remove_pmkid};
    struct wpa_sm *sm = session.sm = wpa_sm_init(ctx);
    if (!sm) {
        os_free(ctx);
        return -1;
    }
    u8 pmk[32];
    int failed = pbkdf2_sha1(password, (const u8 *)ap->ssid, ap->len, 4096, pmk, sizeof pmk) ||
                 wpa_sm_set_param(sm, WPA_PARAM_PROTO, WPA_PROTO_RSN) ||
                 wpa_sm_set_param(sm, WPA_PARAM_PAIRWISE, WPA_CIPHER_CCMP) ||
                 wpa_sm_set_param(sm, WPA_PARAM_GROUP, WPA_CIPHER_CCMP) ||
                 wpa_sm_set_param(sm, WPA_PARAM_KEY_MGMT, WPA_KEY_MGMT_PSK) ||
                 wpa_sm_set_param(sm, WPA_PARAM_RSN_ENABLED, 1) ||
                 wpa_sm_set_param(sm, WPA_PARAM_DENY_PTK0_REKEY, 1) ||
                 wpa_sm_set_assoc_wpa_ie(sm, g_rsn, sizeof g_rsn) ||
                 wpa_sm_set_ap_rsn_ie(sm, ie.rsn, 2 + ie.rsn[1]) ||
                 (ie.extension && wpa_sm_set_ap_rsnxe(sm, ie.extension, 2 + ie.extension[1]));
    if (!failed) {
        wpa_sm_set_own_addr(sm, g_mymac);
        wpa_sm_set_ssid(sm, (const u8 *)ap->ssid, ap->len);
        wpa_sm_set_pmk(sm, pmk, sizeof pmk, NULL, NULL);
        session.state = WPA_ASSOCIATED;
        wpa_sm_notify_assoc(sm, ap->bssid);
    }
    wipe(pmk, sizeof pmk);
    if (failed) rsn_end();
    return failed ? -1 : 0;
}

int rsn_service(void) {
    if (!session.sm) return 0;
    // Keep draining after association, including group-key updates.
    for (int i = 0; i < 4 && !session.failed; ++i) {
        u8 packet[1536];
        USHORT protected;
        size_t n = sta_eapol_get(packet, sizeof packet, &protected);
        if (!n) break;
        const u8 *p = packet + 14;
        if (n >= 21 && protected == !!g_ptk_on && fmemeq(packet + 6, g_jbssid, 6) &&
            p[1] == IEEE802_1X_TYPE_EAPOL_KEY && p[4] == EAPOL_KEY_TYPE_RSN &&
            (WPA_GET_BE16(p + 5) & WPA_KEY_INFO_TYPE_MASK) == WPA_KEY_INFO_TYPE_HMAC_SHA1_AES) {
            wpa_sm_rx_eapol(session.sm, packet + 6, p, n - 14,
                            protected ? FRAME_ENCRYPTED : FRAME_NOT_ENCRYPTED);
        }
        wipe(packet, n);
    }
    return session.failed ? -1 : 0;
}
