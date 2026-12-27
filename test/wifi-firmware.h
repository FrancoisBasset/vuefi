// Test-only device double. The loaded application gets a private copy
// of two service tables. All other calls go to OVMF, including timer
// events, file access and real Virtio Ethernet. No virtual radio is claimed.
#undef efi_main
static Boot *firmware;
static int supplied_ssid, supplied_psk, associated, left;
static const Ssid test_names[] = {{6, "Beacon"}, {4, "Wave"}, {4, "Cafe"}, {7, "Blocked"}};
static Suites psk = {1, {{{0, 15, 172}, 2}}}, sae = {1, {{{0, 15, 172}, 8}}}, ccmp = {1, {{{0, 15, 172}, 4}}};
static Suites unknown = {1, {{{0, 15, 172}, 1}}};
static Status finish_test(WirelessToken *t, int status) {
    t->status = status;
    return ((Status (*)(Handle))bs->signal)(t->event);
}
static Status test_survey(WifiProtocol *w, ScanToken *s) {
#if NET_INTEL9560
    // A prior attempt to load the (absent) fallback would set intel_problem.
    if (intel_problem || intel_image) return 1;
#endif
    if (!s->options) return 1;
    if (s->options->count && (s->options->count != 1 || !same_ssid(s->options->hidden, &test_names[0])))
        return 2;
    // On rescan, put the active AP beyond the 32 visible results.
    // The following, weaker duplicate must never overwrite its signal.
    int count = associated ? 36 : 4;
    u64 bytes = sizeof(ScanResult) + sizeof(ServiceInfo) * (count - 1);
    if (bs->alloc(2, bytes, (void **)&s->result)) return 3;
    memset(s->result, 0, bytes);
    s->result->count = count;
    for (int i = 0; i < count; i++) {
        ServiceInfo *found = &s->result->list[i];
        if (associated && (!i || i >= 4)) {
            if (i < 34) {
                found->service.ssid = (Ssid){3, {'A', '0' + i / 10, '0' + i % 10}};
                found->quality = 41;
            } else {
                found->service.ssid = test_names[0];
                found->service.auth = &psk;
                found->service.cipher = &ccmp;
                found->quality = i == 34 ? 72 : 50;
            }
            continue;
        }
        found->quality = 65 + 5 * i;
        found->service.ssid = test_names[i];
        if (i != 2) {
            found->service.auth = i == 0 ? &psk : i == 1 ? &sae : &unknown;
            found->service.cipher = &ccmp;
        }
    }
    return finish_test(&s->token, 0);
}
static Status test_set(Supplicant *s, u32 field, void *data, u64 size) {
    // A rescan during an established link must not resubmit a key.
    if (associated) return 1;
    if (field == 4 && size == 33) {
        supplied_ssid = same_ssid(data, &test_names[0]) ? 1 : same_ssid(data, &test_names[1]) ? 2 : 0;
        return !supplied_ssid;
    }
    if (field == 3 && (supplied_ssid == 1 || supplied_ssid == 2)) {
        // A syntactically valid key can be accepted by the driver but
        // rejected by the network when association completes.
        supplied_psk = size == 12 && !memcmp(data, "test-token!", 12);
        if (size == 12 && !memcmp(data, "denied-key!", 12)) supplied_psk = 2;
        return !supplied_psk;
    }
    return 1;
}
static Status test_get(Supplicant *s, u32 field, void *data, u64 *size) {
    if (field != 12 || *size < 10) return 1;
    *size = 10;
    Suites *types = data;
    types->count = 2;
    types->suites[0] = psk.suites[0];
    memcpy((u8 *)data + 6, sae.suites, 4);
    return 0;
}
static Status test_join(WifiProtocol *w, JoinToken *j) {
    WirelessService *ap = j->options->service;
    if (j->options->seconds < 5 || associated || ap->bss != 0) return 1;
    int success = 0;
    if (same_ssid(&ap->ssid, &test_names[0])) {
        success = supplied_ssid == 1 && supplied_psk == 1 && contains_suite(ap->auth, 2) &&
                  contains_suite(ap->cipher, 4);
    } else if (same_ssid(&ap->ssid, &test_names[1])) {
        success = supplied_ssid == 2 && supplied_psk == 1 && contains_suite(ap->auth, 8) &&
                  contains_suite(ap->cipher, 4) && left;
    } else if (same_ssid(&ap->ssid, &test_names[2])) {
        success = !ap->auth && !ap->cipher && !supplied_psk && !supplied_ssid && left;
    }
    supplied_psk = supplied_ssid = 0;
    associated = success;
    j->result = success ? 0 : 1;
    return finish_test(&j->token, 0);
}
static Status test_leave(WifiProtocol *w, WirelessToken *t) {
    if (!associated) return 1;
    associated = 0;
    left++;
    return finish_test(t, 0);
}
static WifiProtocol fake_wifi = {test_survey, test_join, test_leave};
static Supplicant fake_supplicant = {.set = test_set, .get = test_get};
static Status test_protocol(Handle h, const Guid *id, void **result) {
    if (!memcmp(id, &wifi_id, sizeof(Guid)))
        *result = &fake_wifi;
    else if (!memcmp(id, &supplicant_id, sizeof(Guid)))
        *result = &fake_supplicant;
    else
        return firmware->protocol(h, id, result);
    return 0;
}
static Status test_handles(u32 kind, const Guid *id, void *key, u64 *n, Handle **handles) {
    if (id && !memcmp(id, &wifi_id, sizeof(Guid))) id = &snp_id;
    return firmware->handles(kind, id, key, n, handles);
}
Status efi_main(Handle handle, System *system) {
    firmware = system->boot;
    Boot boot = *firmware;
    boot.protocol = test_protocol;
    boot.handles = test_handles;
    System local = *system;
    local.boot = &boot;
    return wifi_test_entry(handle, &local);
}
