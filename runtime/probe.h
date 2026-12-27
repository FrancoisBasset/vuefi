#pragma once
#include "memory_files.h"
#include "decode.h"
#include "direct.h"

// The host copies one source into a window after the module's static
// storage. Only the extension, media kind and reader policy are compiled.
__attribute__((export_name("check_media"))) Text probe(int i, const u8 *data, u32 bytes) {
    if ((u32)i >= COUNT(inputs)) return L"Unknown project source";
    const Clip source = {.data = data, .bytes = bytes, .path = inputs[i].path};
    const FilePolicy policy = {L"Select a file", L"Check the extension", &inputs[i].type, 1};
    return direct_check(&source, &policy, inputs[i].video);
}
