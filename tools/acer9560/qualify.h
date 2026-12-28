// SPDX-License-Identifier: MIT
// Read-only gate for the PH317-52 V1.26 experiment. Run on the BSP before
// ExitBootServices. No address learned here becomes an I/O destination.
#pragma once

// VueFI's common System ends at BootServices. The remaining fields follow
// it in the actual x64 EFI_SYSTEM_TABLE (UEFI 2.10, section 4.3).
typedef struct {
    System prefix;
    u64 count, entries;
} QualSystem;
_Static_assert(offsetof(QualSystem, count) == 104 && sizeof(QualSystem) == 120,
               "EFI_SYSTEM_TABLE x64 layout");
_Static_assert(sizeof(Guid) == 16, "EFI_GUID size");

static const Guid qual_acpi2 = {0x8868e871, 0xe4f1, 0x11d3, {0xbc, 0x22, 0, 0x80, 0xc7, 0x3c, 0x88, 0x81}};
static const Guid qual_smbios = {
    0x03583ff6, 0xcb36, 0x4940, {0x94, 0x7e, 0xb9, 0xb3, 0x9f, 0x4a, 0xfa, 0xf7}};
static const Guid qual_rt = {0xeb66918a, 0x7eef, 0x402a, {0x84, 0x2e, 0x93, 0x1d, 0x21, 0xc3, 0x8a, 0xe9}};
typedef struct QualBios QualBios;
struct QualBios {
    void *unused[3];
    Status (*next)(const QualBios *, u16 *, u8 *, u8 **, Handle *);
};
_Static_assert(offsetof(QualBios, next) == 24, "EFI_SMBIOS_PROTOCOL.GetNext");

static int qual_equal(const u8 *a, const void *buf, unsigned n) {
    const u8 *b = buf;
    for (unsigned i = 0; i < n; i++)
        if (a[i] != b[i]) return 0;
    return 1;
}

// Do not assume natural alignment of firmware table fields.
static u32 qual32(const u8 *v) {
    return (u32)v[0] | (u32)v[1] << 8 | (u32)v[2] << 16 | (u32)v[3] << 24;
}
static u64 qual64(const u8 *v) {
    return qual32(v) | (u64)qual32(v + 4) << 32;
}
static int qual_checksum(const u8 *s, u32 n) {
    u8 sum = 0;
    for (u32 i = 0; i < n; i++)
        sum += s[i];
    return !sum;
}

// Capture separately from the loader's final GetMemoryMap call. Static
// storage keeps a large map off the firmware stack, without pool churn.
static struct {
    u64 data[16384], size, stride;
} qual_map;
static int qual_snapshot(void) {
    u64 key = 0;
    u32 version = 0;
    qual_map.stride = 0;
    qual_map.size = sizeof qual_map.data;
    if (bs->map(&qual_map.size, qual_map.data, &key, &qual_map.stride, &version)) return 0;
    return version == 1 && qual_map.size <= sizeof qual_map.data && qual_map.stride >= 40 &&
           qual_map.stride <= qual_map.size && !(qual_map.stride & 7) && !(qual_map.size % qual_map.stride);
}

// Only ACPI reclaim/NVS memory for ACPI tables. UEFI configuration
// entries and SMBIOS protocol records may also be boot/runtime pool data.
static const u8 *qual_span(u64 base, u32 n, int acpi) {
    const u64 limit = 1ULL << 47;
    if (base < 4096 || !n || base > limit - n) return NULL;
    u64 cursor = base, end = base + n;
    while (cursor < end) {
        u64 next = cursor;
        for (u64 i = 0; i < qual_map.size; i += qual_map.stride) {
            const u8 *d = (const u8 *)qual_map.data + i;
            u64 at = qual64(d + 8), pages = qual64(d + 24);
            if (at > cursor || !pages || (cursor - at) / 4096 >= pages) continue;
            u32 type = qual32(d);
            if (type != 9 && type != 10 && (acpi || (type != 4 && type != 6))) return NULL;
            if ((at & 4095) || pages > (limit - at) / 4096 || (qual64(d + 32) & 0x2000)) return NULL;
            if (next != cursor) return NULL; // ambiguous descriptors
            next = at + pages * 4096;
        }
        if (next == cursor) return NULL;
        cursor = next;
    }
    return (const u8 *)base;
}

static int qual_string(const u8 *record, unsigned field, const char *want) {
    unsigned which = record[field];
    if (!which || which > 16) return 0;
    u64 at = (u64)record + record[1];
    for (unsigned i = 1; i <= which; i++) {
        unsigned n = 0;
        for (; n < 128; n++) {
            const u8 *p = qual_span(at + n, 1, 0);
            if (!p) return 0;
            if (!*p) break;
        }
        if (!n || n == 128) return 0;
        if (i == which) {
            const u8 *s = (const u8 *)at;
            while (n && s[n - 1] == ' ')
                n--;
            for (unsigned k = 0; k < n; k++)
                if (!want[k] || s[k] != (u8)want[k]) return 0;
            return !want[n];
        }
        at += n + 1;
    }
    return 0;
}
static int qual_match(QualBios *bios, u8 type, const char *maker, const char *name) {
    u8 *r = NULL, request = type;
    u16 handle = 0xfffe;
    if (bios->next(bios, &handle, &request, &r, NULL) || !qual_span((u64)r, 6, 0) || r[0] != type ||
        r[1] < 6 || !qual_span((u64)r, r[1], 0))
        return 0;
    return qual_string(r, 4, maker) && qual_string(r, 5, name);
}

static const u8 *qual_sdt(u64 address, const char *sig, u8 rev, u32 min, u32 max) {
    const u8 *s = qual_span(address, 36, 1);
    if (!s || !qual_equal(s, sig, 4) || s[8] != rev || !qual_equal(s + 10, "ACRSYSACRPRDCT", 14)) return NULL;
    u32 len = qual32(s + 4);
    if (len < min || len > max || !qual_span(address, len, 1) || !qual_checksum(s, len)) return NULL;
    return s;
}

// Require agreement between the legacy fields and the extended System
// I/O GAS in the original Acer FADT. X_PM1b_CNT must have no address.
static int qual_gas(const u8 *g, u32 port, u8 bits, u8 access) {
    return g[0] == 1 && g[1] == bits && g[2] == 0 && g[3] == access && qual64(g + 4) == port;
}
static Text qual_fixed(const u8 *f) {
    if ((qual32(f + 112) & (1u << 20)) || f[46] != 9 || f[47] != 0) return L"Mode ACPI non reconnu";
    if (qual32(f + 48) != 0xb2 || f[52] != 0xa0 || f[53] != 0xa1) return L"Commande ACPI non reconnue";
    if (qual32(f + 64) != 0x1804 || qual32(f + 68) || f[89] != 2 || !qual_gas(f + 172, 0x1804, 16, 2) ||
        qual64(f + 188))
        return L"Controle ACPI PM1 non reconnu";
    if (qual32(f + 76) != 0x1808 || f[91] != 4 || !qual_gas(f + 208, 0x1808, 32, 3))
        return L"Horloge ACPI non reconnue";
    u64 dsdt = qual64(f + 140), legacy = qual32(f + 40);
    if (dsdt && legacy && dsdt != legacy) return L"Adresses DSDT incoherentes";
    if (!qual_sdt(dsdt ? dsdt : legacy, "DSDT", 2, 226251, 226251)) return L"DSDT non reconnue";
    return NULL;
}

static const u8 *qual_xsdt;
static Text qualify(void) {
    qual_xsdt = NULL;
    if (!st || st->header.signature != 0x5453595320494249ULL || st->header.size < sizeof(QualSystem) || !bs ||
        st->boot != bs || !bs->map || !bs->locate)
        return L"Table UEFI incomplete";
    QualBios *bios = protocol(NULL, &qual_smbios);
    if (!bios || !bios->next) return L"SMBIOS absent";
    if (!qual_snapshot()) return L"Carte memoire UEFI invalide";
    if (!qual_match(bios, 1, "Acer", "Predator PH317-52")) return L"Modele Acer non reconnu";
    if (!qual_match(bios, 2, "CFL", "Sienna_CFS")) return L"Carte mere non reconnue";
    if (!qual_match(bios, 0, "Insyde Corp.", "V1.26")) return L"BIOS non reconnu";

    const u8 *base = (const u8 *)st;
    u64 count = qual64(base + offsetof(QualSystem, count));
    if (!count || count > 1024) return L"Configuration UEFI absente";
    const u8 *entries = qual_span(qual64(base + offsetof(QualSystem, entries)), (u32)count * 24, 0);
    if (!entries) return L"Configuration UEFI invalide";
    const u8 *rsdp = NULL;
    const u8 *properties = NULL;
    for (u64 i = 0; i < count; i++) {
        const u8 *e = entries + i * 24;
        // UEFI 2.10 EFI_RT_PROPERTIES_TABLE. Presence is optional, but a
        // declared lack of ResetSystem support rules out this experiment.
        if (qual_equal(e, &qual_rt, sizeof(Guid))) {
            if (properties) return L"Proprietes UEFI en double";
            properties = qual_span(qual64(e + 16), 8, 0);
            if (!properties || qual32(properties) != 0x00080001u) return L"Proprietes UEFI invalides";
            if (!(qual32(properties + 4) & 0x400u)) return L"ResetSystem non pris en charge";
            continue;
        }
        if (!qual_equal(e, &qual_acpi2, sizeof(Guid))) continue;
        if (rsdp) return L"ACPI 2 en double";
        rsdp = qual_span(qual64(e + 16), 36, 1);
        if (!rsdp || !qual_equal(rsdp, "RSD PTR ", 8) || !qual_equal(rsdp + 9, "ACRSYS", 6) ||
            rsdp[15] != 2 || qual32(rsdp + 20) != 36 || !qual_checksum(rsdp, 20) || !qual_checksum(rsdp, 36))
            return L"RSDP invalide";
    }
    if (!rsdp) return L"ACPI 2 absent";
    const u8 *xsdt = qual_sdt(qual64(rsdp + 24), "XSDT", 1, 44, 36 + 512 * 8);
    if (!xsdt || (qual32(xsdt + 4) - 36) % 8) return L"XSDT invalide";
    const u8 *f = NULL;
    for (u32 i = 36; i < qual32(xsdt + 4); i += 8) {
        u64 address = qual64(xsdt + i);
        const u8 *signature = qual_span(address, 4, 1);
        if (!signature) return L"Entree XSDT invalide";
        if (!qual_equal(signature, "FACP", 4)) continue;
        if (f) return L"FADT en double";
        f = qual_sdt(address, "FACP", 5, 268, 268);
        if (!f) return L"FADT non reconnue";
    }
    if (!f) return L"FADT absente";
    Text error = qual_fixed(f);
    if (!error) qual_xsdt = xsdt;
    return error;
}
