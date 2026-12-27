#pragma once
// Shared decoder for indexed files and live MPEG Layer III streams.
#include "codec.h"
#define MINIMP3_IMPLEMENTATION
#define MINIMP3_ONLY_MP3
#define MINIMP3_NO_SIMD
#include "vendor/minimp3.h"
