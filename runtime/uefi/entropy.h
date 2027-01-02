#pragma once
#if !NET_ACER_APP
#include "snp.h"
#endif
// Shared by the TLS adapter and optional ID generation. After ExitBootServices
// the firmware RNG cannot be called. Keep the CPU feature and failure checks.
static int cpu_random(void) {
    u32 a = 1, b, c, d;
    __asm__ volatile("cpuid" : "+a"(a), "=b"(b), "=c"(c), "=d"(d) : "c"(0));
    return (c >> 30) & 1;
}

// Secure consumers must propagate a failure. Never seed TLS from the clock.
int vf_entropy(unsigned char *out, usize len) {
#if !NET_ACER_APP
    RandomProtocol *rng = protocol(0, &random_id);
    if (rng && rng->fill && !rng->fill(rng, 0, len, out)) return 1;
#endif
    if (!cpu_random()) return 0;
    while (len) {
        u64 v;
        u8 ok = 0;
        for (int i = 0; i < 16 && !ok; i++)
            __asm__ volatile("rdrand %0; setc %1" : "=r"(v), "=qm"(ok)::"cc");
        if (!ok) return 0;
        usize n = len < 8 ? len : 8;
        memcpy(out, &v, n);
        out += n;
        len -= n;
    }
    return 1;
}
