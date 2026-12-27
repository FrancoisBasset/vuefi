#pragma once
// UEFI 802.11 Wireless MAC Connection II and Supplicant, x64.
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
    Status (*build)(Supplicant *, u8 *, u64, u8 *, u64 *);
    Status (*process)(Supplicant *, void **, u32 *, u32);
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
