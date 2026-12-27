// Simulate the order in which the NIC announces IPv6, DNS and an IPv4
// lease. Count real calls from the HTTP scheduler into a socket double.
#include <assert.h>
#include "base.h"
#include "net/stack.h"
#define NET_TIMEOUT 30000
#define NET_DHCP 1
#define NET_USB 1

static struct {
    int enabled, connected, connecting, needs_action, generation;
    Text error, ip, ipv6, dns;
} net = {1, 1, 0, 0, 0, L"", L"", L"2001:db8::1", L"192.0.2.1"};

static int started, stopped;
static void network_connect(void) {
    assert(!"already connected");
}
void vf_socket_start(int id, const char *host, unsigned short port) {
    ++started;
}
void vf_socket_stop(int id) {
    ++stopped;
}
int vf_socket_status(int id) {
    return TCP_DIALING;
}
int vf_socket_read(int id, unsigned char *dest, unsigned bytes) {
    return 0;
}
int vf_socket_write(int id, const unsigned char *data, unsigned bytes) {
    return 0;
}
#include "net/client.h"

static WebRequest *request(Text url) {
    WebRequest *r = web_acquire();
    assert(r);
    web_start(r, url, WEB_GET, 1500, 2048, 2);
    return r;
}
int main(void) {
    WebRequest *ipv4 = request(L"http://192.0.2.20/movie.mp4");
    WebRequest *name = request(L"http://example.org/list");
    WebRequest *ipv6 = request(L"http://[2001:db8::20]/");
    web_poll(100);
    assert(ipv4->state == HTTP_QUEUE && name->state == HTTP_QUEUE);
    assert(ipv6->state == HTTP_DIAL && started == 1);
    net.ip = L"192.0.2.15";
    web_poll(100);
    assert(ipv4->state == HTTP_DIAL && name->state == HTTP_DIAL && started == 3);
    web_poll(100);
    assert(started == 3);
    web_shutdown();
    assert(stopped == 3);

    net.ipv6 = L"";
    net.dns = L"2001:db8::2";
    ipv4 = request(L"http://192.0.2.20/");
    ipv6 = request(L"http://[2001:db8::20]/");
    name = request(L"http://example.org/");
    web_poll(100);
    assert(ipv4->state == HTTP_DIAL && ipv6->state == HTTP_QUEUE && name->state == HTTP_QUEUE);
    net.ipv6 = L"2001:db8::1";
    web_poll(100);
    assert(ipv6->state == HTTP_DIAL && name->state == HTTP_DIAL && started == 6);
    web_shutdown();
    assert(stopped == 6);

    net.ip = net.dns = L"";
    ipv4 = request(L"http://192.0.2.20/");
    name = request(L"http://example.org/");
    WebRequest *cancelled = request(L"http://example.org/other");
    int abort = 0;
    cancelled->signal = &abort;
    web_poll(100);
    abort = 1;
    web_poll(100);
    assert(equal(cancelled->error, L"Request aborted"));
    web_poll(1300);
    assert(equal(ipv4->error, L"Timed out waiting for IPv4"));
    assert(equal(name->error, L"No DNS server configured"));
    assert(started == 6);
    web_shutdown();
    assert(stopped == 6);

    // Following an IPv6 -> IPv4 redirect still has the original time budget.
    WebRequest *redirect = request(L"http://[2001:db8::20]/");
    web_poll(1000);
    assert(redirect->state == HTTP_DIAL && started == 7);
    const char *to = "http://192.0.2.20/";
    redirect->status = 302;
    assert(web_redirect(redirect, (WebField){to, web_length(to)}));
    web_close(redirect);
    web_poll(499);
    assert(redirect->state == HTTP_QUEUE && started == 7);
    web_poll(1);
    assert(equal(redirect->error, L"Timed out waiting for IPv4"));
    web_shutdown();
    assert(stopped == 7);
    return 0;
}
