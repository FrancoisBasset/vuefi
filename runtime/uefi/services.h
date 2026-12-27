#pragma once
// UEFI 2.11, x64. Clang's Windows target already uses the Microsoft x64 ABI.
// Unused entries stay opaque to preserve offsets. No EDK II SDK is required.
typedef u64 Status;
typedef void *Handle;
typedef struct {
    u32 a;
    u16 b, c;
    u8 d[8];
} Guid;
typedef struct {
    u64 signature;
    u32 revision, size, crc, reserved;
} Header;
typedef struct {
    u16 scan, character;
} Key;
typedef struct Input Input;
struct Input {
    void *reset;
    Status (*read)(Input *, Key *);
    Handle ready;
};
// EFI_SIMPLE_TEXT_INPUT_EX_PROTOCOL. An invalid shift-state mask means
// that the firmware supplied a character with no reliable modifier data.
static const Guid input_ex_id = {
    0xdd9e7534, 0x7762, 0x4698, {0x8c, 0x14, 0xf5, 0x85, 0x17, 0xa6, 0x25, 0xaa}};
typedef struct {
    Key key;
    u32 shift;
    u8 toggle;
} ExtendedKey;
_Static_assert(sizeof(ExtendedKey) == 12, "EFI_KEY_DATA x64 layout");
typedef struct InputEx InputEx;
struct InputEx {
    void *reset;
    Status (*read)(InputEx *, ExtendedKey *);
    Handle ready;
};
typedef struct Console Console;
struct Console {
    void *reset;
    Status (*print)(Console *, Text);
    void *unused[4];
    Status (*clear)(Console *);
    void *position;
    Status (*show)(Console *, u8);
};
typedef struct {
    u16 year;
    u8 month, day, hour, minute, second, pad;
    u32 ns;
    short zone;
    u8 dst, pad2;
} Time;
typedef struct {
    Header header;
    Status (*time)(Time *, void *);
} Runtime;
typedef struct {
    Header header;
    u64 (*raise)(u64);
    void (*restore)(u64);
    void *pages[2];
    Status (*map)(u64 *, void *, u64 *, u64 *, u32 *);
    Status (*alloc)(u32, u64, void **);
    Status (*free)(void *);
    Status (*event)(u32, u64, void *, void *, Handle *);
    Status (*timer)(Handle, u32, u64);
    Status (*wait)(u64, Handle *, u64 *);
    Status (*signal)(Handle);
    Status (*close)(Handle);
    Status (*check)(Handle);
    Status (*install)(Handle *, const Guid *, u32, void *);
    void *reinstall;
    Status (*uninstall)(Handle, const Guid *, void *);
    Status (*protocol)(Handle, const Guid *, void **);
    void *reserved;
    Status (*notify)(const Guid *, Handle, void **);
    void *misc[3];
    Status (*load)(u8, Handle, void *, void *, u64, Handle *);
    Status (*start)(Handle, u64 *, u16 **);
    void *exit;
    Status (*unload)(Handle);
    void *exit_services, *counter;
    Status (*stall)(u64);
    Status (*watchdog)(u64, u64, u64, u16 *);
    Status (*connect)(Handle, Handle *, void *, u8);
    void *disconnect;
    Status (*open_protocol)(Handle, const Guid *, void **, Handle, Handle, u32);
    Status (*close_protocol)(Handle, const Guid *, Handle, Handle);
    void *protocol_information, *per_handle;
    Status (*handles)(u32, const Guid *, void *, u64 *, Handle **);
    Status (*locate)(const Guid *, void *, void **);
    Status (*install_many)(Handle *, ...);
    Status (*uninstall_many)(Handle, ...);
} Boot;
typedef struct {
    Header header;
    Text vendor;
    u32 revision;
    Handle input_handle;
    Input *input;
    Handle output_handle;
    Console *output;
    Handle error_handle;
    Console *error;
    Runtime *runtime;
    Boot *boot;
} System;
typedef struct {
    u32 version, width, height, format, mask[4], stride;
} Info;
typedef struct {
    u32 count, index;
    Info *info;
    u64 info_size, framebuffer, size;
} Mode;
typedef struct Graphics Graphics;
struct Graphics {
    void *query;
    Status (*set)(Graphics *, u32);
    Status (*blit)(Graphics *, u32 *, u32, u64, u64, u64, u64, u64, u64, u64);
    Mode *mode;
};
typedef struct {
    int dx, dy, dz;
    u8 left, right;
} Motion;
typedef struct {
    u64 resolution_x, resolution_y, resolution_z;
    u8 left, right;
} PointerMode;
typedef struct Pointer Pointer;
struct Pointer {
    Status (*reset)(Pointer *, u8);
    Status (*read)(Pointer *, Motion *);
    Handle ready;
    PointerMode *mode;
};
typedef struct {
    u64 min_x, min_y, min_z, max_x, max_y, max_z;
    u32 attributes;
} AbsoluteMode;
typedef struct {
    u64 x, y, z;
    u32 buttons;
} Position;
typedef struct Absolute Absolute;
struct Absolute {
    Status (*reset)(Absolute *, u8);
    Status (*read)(Absolute *, Position *);
    Handle ready;
    AbsoluteMode *mode;
};
typedef struct {
    u32 revision;
    Handle parent;
    System *system;
    Handle device;
    void *path;
    void *reserved;
    u32 options_size;
    void *options, *base;
    u64 image_size;
    u32 code_type, data_type;
    Status (*unload)(Handle);
} Loaded;
_Static_assert(__builtin_offsetof(Loaded, unload) == 88, "EFI_LOADED_IMAGE_PROTOCOL");
typedef struct File File;
struct File {
    u64 revision;
    Status (*open)(File *, File **, Text, u64, u64);
    Status (*close)(File *);
    Status (*remove)(File *);
    Status (*read)(File *, u64 *, void *);
    Status (*write)(File *, u64 *, void *);
    Status (*position)(File *, u64 *);
    Status (*seek)(File *, u64);
    Status (*info)(File *, const Guid *, u64 *, void *);
    Status (*set_info)(File *, const Guid *, u64, void *);
    Status (*flush)(File *);
};
typedef struct Volume Volume;
struct Volume {
    u64 revision;
    Status (*root)(Volume *, File **);
};
typedef struct {
    u64 record_size, size, physical;
    Time created, accessed, changed;
    u64 attributes;
    u16 name[512];
} FileInfo;
typedef struct {
    u64 size;
    u8 readonly;
    u64 capacity, available;
    u32 block;
    u16 label[512];
} VolumeInfo;
_Static_assert(__builtin_offsetof(VolumeInfo, label) == 36, "File system info ABI");
typedef struct {
    u32 type, pad;
    u64 physical, virtual_address, pages, attributes;
} MemoryRange;

_Static_assert(__builtin_offsetof(System, boot) == 96, "System table ABI");
_Static_assert(__builtin_offsetof(PointerMode, left) == 24, "Simple pointer mode ABI");
_Static_assert(__builtin_offsetof(Boot, locate) == 24 + 37 * 8, "Boot services ABI");
_Static_assert(__builtin_offsetof(Boot, notify) == 24 + 18 * 8, "Protocol notification ABI");
_Static_assert(__builtin_offsetof(Boot, load) == 24 + 22 * 8, "LoadImage ABI");
_Static_assert(__builtin_offsetof(File, seek) == 56, "File set position ABI");
_Static_assert(__builtin_offsetof(FileInfo, name) == 80, "File information ABI");

static const Guid graphics_id = {
    0x9042a9de, 0x23dc, 0x4a38, {0x96, 0xfb, 0x7a, 0xde, 0xd0, 0x80, 0x51, 0x6a}};
static const Guid pointer_id = {0x31878c87, 0x0b75, 0x11d5, {0x9a, 0x4f, 0, 0x90, 0x27, 0x3f, 0xc1, 0x4d}};
static const Guid absolute_id = {
    0x8d59d32b, 0xc655, 0x4ae9, {0x9b, 0x15, 0xf2, 0x59, 0x04, 0x99, 0x2a, 0x43}};
static const Guid loaded_id = {0x5b1b31a1, 0x9562, 0x11d2, {0x8e, 0x3f, 0, 0xa0, 0xc9, 0x69, 0x72, 0x3b}};
static const Guid file_info_id = {0x9576e92, 0x6d3f, 0x11d2, {0x8e, 0x39, 0x0, 0xa0, 0xc9, 0x69, 0x72, 0x3b}};
static const Guid volume_info_id = {
    0x9576e93, 0x6d3f, 0x11d2, {0x8e, 0x39, 0x0, 0xa0, 0xc9, 0x69, 0x72, 0x3b}};
static const Guid volume_id = {0x964e5b22, 0x6459, 0x11d2, {0x8e, 0x39, 0, 0xa0, 0xc9, 0x69, 0x72, 0x3b}};
static const Guid path_id = {0x09576e91, 0x6d3f, 0x11d2, {0x8e, 0x39, 0, 0xa0, 0xc9, 0x69, 0x72, 0x3b}};
