#pragma once
// Build stb_vorbis in a freestanding translation unit. Every open receives
// its own arena. There is deliberately no fallback allocation or file I/O.
#include <stddef.h>
#include <limits.h>
#ifndef _MSC_VER
#define __forceinline inline
#endif
#define assert(expr) ((void)0)
#define malloc(n) ((void *)0)
#define alloca(n) ((void *)0)
#define free(p) ((void)0)
#define sin v_sin
#define cos v_cos
#define ldexp vorbis_scale
#define qsort vorbis_sort
#define abs(v) ((v) < 0 ? -(v) : (v))

// A Vorbis codebook float has a 10-bit exponent biased by 788. Its
// entire power-of-two range fits in the exponent of an IEEE double.
static double vorbis_scale(double value, int exponent) {
    union {
        u64 word;
        double d;
    } scale = {.word = (u64)(exponent + 1023) << 52};
    return value * scale.d;
}
// The greatest integer r such that r^dimensions <= entries. Do not rely
// on logarithm rounding or allow overflow for a large dimension count.
static int vorbis_lookup_root(int entries, int dimensions) {
    if (entries < 1 || dimensions < 1) return -1;
    if (dimensions == 1 || entries == 1) return entries;
    int lo = 1, hi = entries;
    while (lo < hi) {
        int mid = lo + (hi - lo + 1) / 2;
        u64 p = 1;
        for (int i = 0; i < dimensions && p <= (unsigned)entries; i++)
            p *= mid;
        if (p <= (unsigned)entries)
            lo = mid;
        else
            hi = mid - 1;
    }
    return lo;
}
// Codewords and floor points use two different comparators. An in-place
// heapsort keeps the stack constant and needs no library support.
typedef int (*VorbisOrder)(const void *, const void *);
static void vorbis_swap(u8 *a, u8 *b, usize size) {
    for (usize i = 0; i < size; i++) {
        u8 tmp = a[i];
        a[i] = b[i];
        b[i] = tmp;
    }
}
static void vorbis_sift(u8 *a, usize i, usize n, usize size, VorbisOrder order) {
    while (2 * i + 1 < n) {
        usize child = 2 * i + 1;
        if (child + 1 < n && order(a + child * size, a + (child + 1) * size) < 0) child++;
        if (order(a + i * size, a + child * size) >= 0) break;
        vorbis_swap(a + i * size, a + child * size, size);
        i = child;
    }
}
static void vorbis_sort(void *buffer, usize n, usize size, VorbisOrder order) {
    u8 *a = buffer;
    for (usize i = n / 2; i > 0; i--)
        vorbis_sift(a, i - 1, n, size, order);
    for (usize k = n; k > 1; k--) {
        vorbis_swap(a, a + (k - 1) * size, size);
        vorbis_sift(a, 0, k - 1, size, order);
    }
}
