#pragma once
#include <stdint.h>

typedef struct {
    const uint8_t *y, *u, *v;
    unsigned width, height, pitch;
    unsigned full, matrix;
} AvcSurface;

#define AVC_RESERVE(blocks) (65536u + 2200u * (blocks))
#define AVC_MAX_BLOCKS 8192u
#define AVC_MAX_BYTES AVC_RESERVE(AVC_MAX_BLOCKS)

int avc_start(void *space, unsigned int capacity, unsigned width, unsigned height, uint8_t *config,
              unsigned length);
int avc_decode(void *space, uint8_t *packet, unsigned size, unsigned id, int key, AvcSurface *out);
int avc_rgb(const AvcSurface *surface, uint16_t *pixels, unsigned matrix, unsigned range);
