// Exercise the shared network state machine with a controllable DHCP lease.
#include <assert.h>
#include "base.h"
#define NET_ENABLED 1
#define NET_RETRY 1
#define NET_TIMEOUT 1000
#define NET_SPINNER 2
#define NET_ACER_APP 1
#define NET_AUTO automatic
static int automatic = 1;
#include "net/online.h"

static void read_dir(void) {}
static void app_network(int event) {}
static int assigned;
static int address(NetAddress *out) {
    *out = (NetAddress){.ip = "192.0.2.1"};
    return assigned;
}
static void stop(int channel) {}
static void start(void) {
    static const SessionLink station = {.address = address, .stop = stop};
    session = &station;
    assigned = 0;
    memset(&net, 0, sizeof net);
    network_init();
    network_update(0);
}
int main(void) {
    start();
    assert(wifi_starting());
    network_step(400);
    assert(wifi_starting());
    assigned = 1;
    network_step(100);
    assert(net.connected && !wifi_starting());
    network_reconnect();
    assert(net.connecting && !wifi_starting());

    start();
    assigned = -1;
    network_step(100);
    assert(!net.connecting && !wifi_starting());

    start();
    network_failed(L"Link lost");
    network_step(5000);
    assert(net.attempts == 2 && net.connecting && !wifi_starting());

    start();
    network_step(NET_TIMEOUT - 1);
    assert(wifi_starting());
    network_step(1);
    assert(net.connecting && !wifi_starting());

    automatic = 0;
    start();
    network_connect();
    assert(net.attempts == 1 && net.connecting && !wifi_starting());
    return 0;
}
