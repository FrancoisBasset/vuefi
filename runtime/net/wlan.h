#pragma once
// UEFI 802.11 Wireless MAC Connection II and Supplicant, x64.
static const Guid wifi_id = {0x1b0fb9bf, 0x699d, 0x4fdd, {0xa7, 0xc3, 0x25, 0x46, 0x68, 0x1b, 0xf6, 0x3b}};
static const Guid supplicant_id = {
    0x54fcc43e, 0xaa89, 0x4333, {0x9a, 0x85, 0xcd, 0xea, 0x24, 0x05, 0x1e, 0x9e}};
static const Guid supplicant_binding_id = {
    0x45bcd98e, 0x59ad, 0x4174, {0x95, 0x46, 0x34, 0x4a, 0x07, 0x48, 0x58, 0x98}};
typedef struct {
    u8 size, raw[32];
} Ssid;
typedef struct {
    u8 oui[3], type;
} Suite;
typedef struct {
    u16 count;
    Suite suites[1];
} Suites;
typedef struct {
    u32 bss;
    Ssid ssid;
    Suites *auth, *cipher;
} WirelessService;
typedef struct {
    WirelessService service;
    u8 quality;
} ServiceInfo;
typedef struct {
    u8 count;
    ServiceInfo list[1];
} ScanResult;
typedef struct {
    u32 count;
    Ssid hidden[1];
} ScanOptions;
typedef struct {
    WirelessService *service;
    u32 seconds;
} JoinOptions;
typedef struct {
    Handle event;
    Status status;
} WirelessToken;
typedef struct {
    WirelessToken token;
    ScanOptions *options;
    ScanResult *result;
} ScanToken;
typedef struct {
    WirelessToken token;
    JoinOptions *options;
    u32 result;
} JoinToken;
typedef struct WifiProtocol WifiProtocol;
struct WifiProtocol {
    Status (*scan)(WifiProtocol *, ScanToken *);
    Status (*join)(WifiProtocol *, JoinToken *);
    Status (*leave)(WifiProtocol *, WirelessToken *);
};
typedef struct Supplicant Supplicant;
struct Supplicant {
    void *build, *process;
    Status (*set)(Supplicant *, u32, void *, u64);
    Status (*get)(Supplicant *, u32, void *, u64 *);
};
typedef struct ServiceBinding ServiceBinding;
struct ServiceBinding {
    Status (*create)(ServiceBinding *, Handle *);
    Status (*destroy)(ServiceBinding *, Handle);
};
_Static_assert(sizeof(Ssid) == 33 && sizeof(WirelessService) == 56, "EFI_80211_NETWORK");
_Static_assert(__builtin_offsetof(ScanResult, list) == 8 && sizeof(ServiceInfo) == 64,
               "EFI_80211_NETWORK_DESCRIPTION");
_Static_assert(sizeof(JoinToken) == 32 && sizeof(ScanToken) == 32, "EFI_80211 token layout");

enum { WIFI_OPEN = 1, WIFI_PSK = 2, WIFI_SAE = 3 };
typedef struct {
    Ssid ssid;
    int mode, hidden;
    u8 password[64];
} WirelessProfile;
static int ssid_display(u16 *out, const Ssid *name) {
    if (!name->size || name->size > 32) return 0;
    for (int i = 0; i < name->size; i++)
        if (name->raw[i] < 32 || name->raw[i] == 127) return 0;
    return net_decode(out, 33, name->raw, name->size);
}
static int same_ssid(const Ssid *a, const Ssid *b) {
    return a->size == b->size && a->size <= 32 && !memcmp(a->raw, b->raw, a->size);
}

static int wifi_password_valid(const WirelessProfile *p) {
    int n = 0;
    while (n < 64 && p->password[n]) {
        if (p->password[n] < 32 || p->password[n] > 126) return 0;
        n++;
    }
    return p->mode == WIFI_OPEN ? n == 0 : n >= 8 && n <= 63;
}

// A separate file is read only on the application's own boot volume.
// Every field is bounded and parsed once. There is no shell expansion.
static int wifi_parse(WirelessProfile *out, u8 *bytes, int n) {
    const char *names[] = {"VUEFI-WIFI-1", "security=", "hidden=", "ssid=", "password="};
    int at = 0;
    for (int i = 0; i < COUNT(names); i++) {
        int len = strlen(names[i]);
        if (len > n - at || memcmp(bytes + at, names[i], len)) return 0;
        at += len;
        int first = at;
        while (at < n && bytes[at] != 10 && bytes[at] != 13) {
            if (!bytes[at]) return 0;
            at++;
        }
        int count = at - first;
        if (at < n && bytes[at] == 13) at++;
        if (at < n && bytes[at++] != 10) return 0;
        if (i == 0 && count) return 0;
        if (i == 1) {
            if (count != 4) return 0;
            out->mode = !memcmp(bytes + first, "open", 4)   ? WIFI_OPEN
                        : !memcmp(bytes + first, "wpa2", 4) ? WIFI_PSK
                        : !memcmp(bytes + first, "wpa3", 4) ? WIFI_SAE
                                                            : 0;
            if (!out->mode) return 0;
        } else if (i == 2) {
            if (count != 1 || (bytes[first] != '1' && bytes[first] != '0')) return 0;
            out->hidden = bytes[first] == '1';
        } else if (i == 3) {
            if (!count || count > 32) return 0;
            out->ssid.size = count;
            memcpy(out->ssid.raw, bytes + first, count);
            u16 tmp[33];
            if (!ssid_display(tmp, &out->ssid)) return 0;
        } else if (i == 4) {
            if (count > 63) return 0;
            memcpy(out->password, bytes + first, count);
            out->password[count] = 0;
        }
    }
    return at == n && wifi_password_valid(out);
}

static int wifi_read(WirelessProfile *profile) {
    Loaded *app = protocol(image_handle, &loaded_id);
    Volume *v = app && app->device ? protocol(app->device, &volume_id) : 0;
    File *root = 0, *f = 0;
    if (!v || v->root(v, &root)) return 0;
    Status status = root->open(root, &f, L"\\EFI\\WIFI.CFG", 1, 0);
    root->close(root);
    if (status) return 0;
    u8 data[257] = {0};
    u64 length = sizeof data;
    int ok = !f->read(f, &length, data) && length < sizeof(data) && wifi_parse(profile, data, (int)length);
    f->close(f);
    net_clear(data, sizeof data);
    if (!ok) net_clear(profile, sizeof(*profile));
    return ok;
}
static int contains_suite(const Suites *s, int type) {
    if (!s || s->count > 64) return 0;
    for (int i = 0; i < s->count; i++) {
        const Suite *v = s->suites + i;
        if (v->oui[0] == 0 && v->oui[1] == 15 && v->oui[2] == 172 && v->type == type) return 1;
    }
    return 0;
}
static int wifi_modes(const WirelessService *s) {
    if (s->bss != 0) return 0;
    if ((!s->auth || !s->auth->count) && (!s->cipher || !s->cipher->count)) return 1 << WIFI_OPEN;
    if (!contains_suite(s->cipher, 4)) return 0;
    // Never reinterpret a protected or unknown suite as an open network.
    return (contains_suite(s->auth, 2) ? 1 << WIFI_PSK : 0) |
           (contains_suite(s->auth, 8) ? 1 << WIFI_SAE : 0);
}
static Text security_name(int mode) {
    return mode == WIFI_OPEN  ? L"Open"
           : mode == WIFI_PSK ? L"WPA2"
           : mode == WIFI_SAE ? L"WPA3"
                              : L"Unsupported";
}
