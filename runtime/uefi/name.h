#pragma once
// EFI_COMPONENT_NAME2_PROTOCOL
static const Guid name_id = {0x6a7a5cff, 0xe8d9, 0x4f70, {0xba, 0xda, 0x75, 0xab, 0x30, 0x25, 0xce, 0x14}};
typedef struct ComponentName ComponentName;
struct ComponentName {
    Status (*driver)(ComponentName *, const char *, Text *);
    Status (*controller)(ComponentName *, Handle, Handle, const char *, Text *);
    const char *languages;
};
