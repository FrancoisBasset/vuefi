/* SPDX-License-Identifier: GPL-2.0-only */
#pragma once
#include <stddef.h>
#include <stdint.h>
typedef unsigned char u8;
typedef unsigned short u16;
typedef unsigned int u32;
typedef uint64_t u64;
typedef const u16 *Text;
#include "uefi/services.h"
#include "uefi/pci-io.h"
#include "uefi/snp.h"
#include "uefi/wireless.h"
#include "protocols.h"

// Only the device ABI is byte-packed. Protocol pointers above remain naturally aligned.
#pragma pack(push, 1)
#include "iwl.h"
#pragma pack(pop)
_Static_assert(sizeof(ULONG) == 4 && sizeof(DMA) == 12, "Intel transport ABI");

#define ERROR(n) ((1ULL << 63) | (n))
#define INVALID ERROR(2)
#define UNSUPPORTED ERROR(3)
#define BAD_SIZE ERROR(4)
#define TOO_SMALL ERROR(5)
#define NOT_READY ERROR(6)
#define FAULT ERROR(7)
#define NO_MEMORY ERROR(9)
#define NO_MEDIA ERROR(12)
#define NOT_FOUND ERROR(14)
#define DENIED ERROR(15)
#define TIMEOUT ERROR(18)
#define NOT_STARTED ERROR(19)
#define STARTED ERROR(20)
#define SECURITY ERROR(26)
#define FW_SIZE 1519568
#define COUNT(a) (sizeof(a) / sizeof((a)[0]))
#define FRAME_SIZE 1514

extern Boot *boot;
extern Handle image;
extern Snp nic;
extern SnpMode mode;
extern WifiProtocol radio;
extern Supplicant supplicant;
void packet_ready(Handle event, void *ctx);
int operation_pending(void);
void wipe(void *data, size_t n);
void *pool(size_t n);
void discard(void *ptr);
void *interface(Handle handle, const Guid *guid);
int entropy(u8 *out, size_t n);
int clock_start(void);
Status read_firmware(Handle volume);
void drop_firmware(void);
int firmware_valid(const u8 *data, size_t size);
Status claim_device(void);
Status enable_device(void);
int device_available(void);
Status check_radio(void);
Status activate(void);
Status publish_snp(void);
int io_fault(void);
void quiesce(void);
Status release_device(void);
void service(void);
void disconnect_station(void);
void clear_packets(void);
#if IWM_HEADLESS
static inline Text description(void) {
    return NULL;
}
static inline void report(Text reason) {}
static inline void reset_error(void) {}
#else
Text description(void);
void report(Text reason);
void reset_error(void);
#endif

// The controlled port stays closed until wpa_supplicant authorizes it.
int ap_mode(const net_t *ap);
enum { OPEN = 1, WPA2 = 2 };
int rsn_begin(const net_t *ap, const char *password);
int rsn_service(void);
void rsn_end(void);

// A station that owns the machine polls on one CPU, without firmware
// events. Its tokens carry an address of a completion flag. Normal EFI
// clients keep their own TPL, events and notification semantics.
#ifdef IWM_STATION
static inline u64 station_enter(void) {
    return 8;
}
static inline void station_leave(u64 tpl) {
    (void)tpl;
}
static inline Status station_signal(Handle event) {
    if (!event) return INVALID;
    *(int *)event = 1;
    return 0;
}
#else
static inline u64 station_enter(void) {
    return boot->raise(8);
}
static inline void station_leave(u64 tpl) {
    boot->restore(tpl);
}
static inline Status station_signal(Handle event) {
    return boot->signal(event);
}
#endif
