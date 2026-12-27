#pragma once
#include "memory_files.h"
#include "decode.h"
#include "direct.h"

// Small originals occupy a temporary window. Larger ones are read
// directly into the decoder's bounded buffers using an open descriptor.
__attribute__((export_name("check_media"))) Text probe(int i, const u8 *data, u32 bytes, u32 high) {
    if ((u32)i >= COUNT(inputs)) return L"Unknown project source";
#if USE_HOST_FILES
    probe_id = data ? 0 : i + 1;
    probe_size = ((u64)high << 32) | bytes;
#endif
    const Clip source = {.data = data, .bytes = bytes, .path = inputs[i].path};
    const FilePolicy policy = {L"Select a file", L"Check the extension", &inputs[i].type, 1};
    return direct_check(&source, &policy, inputs[i].video);
}
