#pragma once
#ifdef PREVIEW
__attribute__((import_module("vuefi"), import_name("random"))) int vf_entropy(u8 *out, usize size);
#else
#include "../uefi/entropy.h"
#endif
// 64 equally likely symbols. Use the same distribution as nanoid() and
// propagate failure if no random bytes can be obtained on this platform.
static Text mod_nanoid(int length) {
    static const char alphabet[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
    u8 bytes[128];
    u16 result[129];
    if (length < 1 || length > 128) {
        check(0, L"Use nanoid with a length of 1..128");
        return L"";
    }
    if (!vf_entropy(bytes, (usize)length)) {
        check(0, L"No random source available for nanoid");
        return L"";
    }
    for (int i = 0; i < length; ++i)
        result[i] = (u16)alphabet[bytes[i] & 63];
    result[length] = 0;
    return concat(L"", result);
}
