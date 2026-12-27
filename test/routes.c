// Replays a standard two-pin analog topology captured from a Realtek
// ALC255. Test-only register bank. All discovery and programming logic
// comes from the same header compiled for the UEFI image.
#include <assert.h>
#include "base.h"
#include "efi.h"
#include "hdapath.h"

static struct {
    int codec, routes, undo_count, error, tag;
    Text power_error;
    u32 stream_tags, converter_tags;
    Route paths[HD_MAX_ROUTES];
    u32 undo[180];
} hd;
static u32 hd_command(u32 verb);
#include "hdacodec.h"

typedef struct {
    u32 power, format, stream, select, control, eapd, amp[2], input[16][2];
} State;
static State bank[128], before[128];
static int plugged, no_mute, occupied, loop, selector, calls, fail, test_list;
static int wake_delay, power_refused, elapsed_us;
static Status delay_power(u64 us) {
    elapsed_us += (int)us;
    return 0;
}
static u32 get_parameter(int node, int param_id) {
    if (!node) {
        if (!param_id) return 0x10ec0255;
        if (param_id == HD_CHILDREN) return 0x10001;
    }
    if (node == 1) {
        if (param_id == HD_GROUP) return 1;
        if (param_id == HD_CHILDREN) return 0x20022;
    }
    if (param_id == HD_WIDGET) {
        switch (node) {
        case 2:
        case 3:
            return 0x41d;
        case 6:
            return 0x611; // Digital output can still receive a stream tag.
        case 12:
        case 13:
            return 0x20010b;
        case 20:
        case 33:
            return 0x40058d;
        case 15:
            return 0x300101;
        default:
            return 0;
        }
    }
    if (param_id == HD_PIN_CAP) return node == 33 ? 0x1001c : 0x10014;
    if (param_id == HD_AMP_IN) return no_mute ? 0 : 0x80000000;
    if (param_id == HD_AMP_OUT) return node < 4 ? 0x00025757 : 0x80000000;
    if (param_id == HD_CONNECTIONS) return test_list ? test_list : node == 20 ? 1 : 2;
    if (param_id == HD_FORMATS) return 1;
    if (param_id == HD_PCM) return 0xe0060;
    return 0;
}
static u32 hd_command(u32 verb) {
    if (hd.error) return 0;
    if (++calls == fail) {
        hd.error = 1;
        return 0;
    }
    assert(!(verb >> 28));
    int node = verb >> 20 & 127;
    State *s = &bank[node];
    u32 value = verb & 255;
    switch (verb & 0xfff00) {
    case 0xf0000:
        return get_parameter(node, value);
    case 0xf1c00:
        return node == 20 ? 0x90171120 : 0x02211030;
    case 0xf0900:
        return plugged ? 0x80000000 : 0;
    case 0xf0100:
        return s->select;
    case 0xf0200:
        if (test_list == 0x82) return 0x80050002; // 2, 3, 4, 5
        if (test_list == 3) return 0x0b8402;      // 2, 3, 4, 11
        if (test_list == 4) return 0x02030381;    // range without first entry
        if (node == 20) return selector ? 15 : 12;
        if (node == 33) return 0x0d0c;
        if (node == 15) return 0x0c0f;
        return loop ? 0x0c0d : node == 12 ? 0x0b02 : 0x0b03;
    case 0xf0500:
        if (node == 1 && !s->power) {
            if (power_refused) return 0x100;
            if (elapsed_us < wake_delay) return 0x30;
        }
        return s->power | (s->power << 4);
    case 0xf0600:
        return occupied ? 0x20 : s->stream;
    case 0xf0700:
        return s->control;
    case 0xf0c00:
        return s->eapd;
    case 0xa0000:
        return s->format;
    case 0x70100:
        s->select = value;
        return 0;
    case 0x70500:
        s->power = value;
        return 0;
    case 0x70600:
        s->stream = value;
        return 0;
    case 0x70700:
        s->control = value;
        return 0;
    case 0x70c00:
        s->eapd = value;
        return 0;
    }
    switch (verb >> 16 & 15) {
    case 2:
        s->format = verb & 65535;
        return 0;
    case 11:
        if (verb & 0x8000) return s->amp[!(verb & 0x2000)];
        return s->input[verb & 15][!(verb & 0x2000)];
    case 3: {
        int side = !(verb & 0x2000);
        assert((verb & 0x3000) == (side ? 0x1000 : 0x2000));
        if (verb & 0x8000)
            s->amp[side] = value;
        else {
            assert(verb & 0x4000);
            s->input[verb >> 8 & 15][side] = value;
        }
        return 0;
    }
    }
    assert(0);
    return 0;
}
static void check_restore(void) {
    hd_restore();
    assert(!hd.undo_count);
    for (int i = 0; i < sizeof(bank); ++i)
        assert(((u8 *)bank)[i] == ((u8 *)before)[i]);
}
int main(void) {
    for (int i = 0; i < 128; i++) {
        bank[i].power = 3;
        for (int j = 0; j < 2; j++) {
            bank[i].amp[j] = 128;
            bank[i].input[0][j] = 128;
            bank[i].input[1][j] = 3;
        }
    }
    bank[33].select = 1;
    bank[20].eapd = 4;
    memcpy(before, bank, sizeof(bank));
    Route r = hd_route(1);
    assert(!hd.error && hd.routes == 2 && r.pin == 20 && r.dac == 2 && r.group == 1);
    assert(r.count == 1 && r.path[0].node == 12 && r.path[0].index == 0);
    hd_connect(r);
    assert(!hd.error && !bank[1].power && !bank[2].power && !bank[20].power);
    assert(bank[2].format == 17 && bank[2].stream == 16);
    assert(bank[20].control == 64 && bank[20].eapd == 6);
    for (int i = 0; i < 2; i++) {
        assert(bank[2].amp[i] == 71 && !bank[20].amp[i]);
        assert(!bank[12].input[0][i] && bank[12].input[1][i] == 131);
        assert(bank[33].amp[i] == 128);
    }
    check_restore();
    // A sleeping group can take longer than a normal EPSS transition.
    // Wait for PS-Act, without delaying a controller that is already awake.
    static Boot boot;
    boot.stall = delay_power;
    bs = &boot;
    for (int i = 0; i < 4; ++i) {
        const int times[] = {0, 10000, 64000, 200000};
        wake_delay = times[i];
        elapsed_us = 0;
        hd_connect(r);
        assert(!hd.error && elapsed_us == wake_delay && bank[2].stream == 16);
        check_restore();
    }
    wake_delay = 201000;
    elapsed_us = 0;
    hd_connect(r);
    assert(hd.error && !bank[2].stream && elapsed_us == 200000);
    assert(equal(hd.power_error, L"HD Audio codec wake timeout"));
    check_restore();
    hd.error = 0;
    wake_delay = elapsed_us = 0;
    power_refused = 1;
    hd_connect(r);
    assert(hd.error && !bank[2].stream && !elapsed_us);
    assert(equal(hd.power_error, L"HD Audio codec refused power state D0"));
    check_restore();
    power_refused = hd.error = 0;
    // Firmware reserved #2 on another stream descriptor. Even with
    // DMA stopped, a digital DAC is still listening on stream #1.
    hd.stream_tags = 1u << 2;
    before[6].stream = bank[6].stream = 16;
    r = hd_route(1);
    assert(r.pin == 20 && !hd.error);
    hd_connect(r);
    assert(bank[2].stream == 48 && bank[6].stream == 16);
    check_restore();
    hd.stream_tags = 0xfffc;
    assert(!hd_route(1).pin && !hd.routes && !hd.error);
    hd.stream_tags = 0;
    before[6].stream = bank[6].stream = 0;
    // A channel number with stream zero is an unassigned converter.
    before[2].stream = bank[2].stream = 2;
    r = hd_route(1);
    assert(r.pin == 20);
    hd_connect(r);
    assert(bank[2].stream == 16);
    check_restore();
    before[2].stream = bank[2].stream = 0;
    plugged = 1;
    r = hd_route(1);
    assert(r.pin == 33 && r.dac == 3 && r.path[0].node == 13 && r.index == 1);
    hd_connect(r);
    assert(!hd.error && bank[33].control == 0xc0 && bank[33].eapd == 2);
    check_restore();
    plugged = 0;
    selector = 1;
    r = hd_route(1);
    assert(r.count == 2 && r.path[0].node == 15 && r.path[1].node == 12);
    hd_connect(r);
    assert(!hd.error && bank[15].select == 1);
    check_restore();
    fail = calls + 14;
    hd_connect(r);
    assert(hd.error && hd.undo_count);
    check_restore();
    hd.error = 0;
    selector = 0;
    occupied = 1;
    assert(!hd_route(1).pin);
    occupied = 0;
    loop = 1;
    assert(!hd_route(1).pin && !hd.error);
    loop = 0;
    no_mute = 1;
    assert(!hd_route(1).pin);
    int links[HD_MAX_CONNECTIONS];
    test_list = 0x82;
    assert(hd_connections(20, links) == 4 && links[0] == 2 && links[3] == 5);
    test_list = 3;
    assert(hd_connections(20, links) == 4 && links[1] == 3 && links[2] == 4 && links[3] == 11);
    test_list = 4;
    assert(!hd_connections(20, links));
    return 0;
}
