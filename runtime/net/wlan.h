#pragma once
#include "../protocols.h"
#include "../uefi/wireless.h"

#include "profile-reader.h"
static Text security_name(int mode) {
    return mode == WIFI_OPEN  ? L"Open"
           : mode == WIFI_PSK ? L"WPA2"
           : mode == WIFI_SAE ? L"WPA3"
                              : L"Unsupported";
}
