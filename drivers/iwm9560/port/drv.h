/* SPDX-License-Identifier: GPL-2.0-only */
/* One station. UEFI polls at TPL_CALLBACK, without an ISR or OS runtime. */
#ifndef DRV_H
#define DRV_H
#include <stdint.h>
#include <stddef.h>

#define FAR
typedef void *PVOID;
typedef uint8_t UCHAR;
typedef uint16_t USHORT;
typedef uint32_t ULONG;
typedef union {
    ULONG l;
    USHORT w[2];
    UCHAR b[4];
} U32;
#define LO16(x) ((USHORT)(x))
#define HI16(x) ((USHORT)((ULONG)(x) >> 16))
#define rt_imul16(a, b) ((ULONG)(a) * (ULONG)(b))
#define rt_setmem fmemset
#define rt_irq_save() 0
#define rt_irq_restore(flags) ((void)(flags))
#define rt_cpu_id() 0

static inline int rt_lock_acquire(USHORT *owner, USHORT id) {
    if (*owner) return 1;
    *owner = id;
    return 0;
}
#define rt_lock_try rt_lock_acquire
#define rt_lock_release(owner) (*(owner) = 0)

#define tstr(s) ((void)0)
#define tcom(c) ((void)0)
#define th8(c) ((void)0)
#define th16(c) ((void)0)
#define th32(c) ((void)0)
#define tnl() ((void)0)
// Only the production application companion omits the station UI. The
// standalone station and ordinary firmware driver's status API stay intact.
#if defined(IWM_APP) && !VUEFI_DEV
#define IWM_HEADLESS 1
// Still evaluate any register accesses passed as arguments.
static inline void dd_err(const char *why, ULONG value) {}
#else
#define IWM_HEADLESS 0
void dd_err(const char *why, ULONG value);
#endif
void dd_bus_fault(void);
void dd_msleep(USHORT ms);
void dd_parked_sleep(USHORT ms);
void dd_iodelay(ULONG us);
ULONG dd_ms(void);
ULONG u32_div(ULONG n, ULONG d);
void put16(UCHAR *p, USHORT v);
void put32(UCHAR *p, ULONG v);
USHORT get16(const UCHAR *p);
ULONG get32(const UCHAR *p);
void fmemcpy(void *dst, const void *src, size_t n);
void fmemset(void *dst, UCHAR v, size_t n);
int fmemeq(const void *a, const void *b, size_t n);

typedef struct {
    UCHAR *va;
    ULONG phys;
} DMA;
#define DPTR(d) ((d).va)
int dma_big_alloc(ULONG size, USHORT alignment, DMA *d);
#define dma_get_al dma_big_alloc
#define dma_get(size, d) dma_big_alloc(size, 16, d)
ULONG dma_free_bytes(void);

typedef struct {
    ULONG len;
    USHORT done;
    const UCHAR *data;
} BLOB;
extern BLOB g_fwblob;
int blob_read(const BLOB *b, ULONG off, UCHAR *out, USHORT n);
ULONG blob_rd32(const BLOB *b, ULONG off);
ULONG mmio_rd(ULONG offset);
void mmio_wr(ULONG offset, ULONG value);
void mmio_wr8(ULONG offset, UCHAR value);
extern UCHAR g_mymac[6];
UCHAR *ndis_rx_get(USHORT *index);
void ndis_rx_put(USHORT index, USHORT length);

#include "hw.h"
#include "wlan.h"
#endif
