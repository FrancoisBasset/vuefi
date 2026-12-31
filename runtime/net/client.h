#pragma once
#include "http.h"
// Each active request owns exactly one channel and one response buffer.
// A completed request may be inspected until its owner releases the slot.
static WebRequest web_channels[VF_CHANNELS];
static unsigned web_sequence;
static u8 web_incoming[16384];
static WebRequest *web_acquire(void) {
    for (int i = 0; i < COUNT(web_channels); i++) {
        WebRequest *r = web_channels + i;
        if (r->state != HTTP_FREE) continue;
        memset(r, 0, __builtin_offsetof(WebRequest, headers));
        r->state = HTTP_QUEUE;
        r->generation = net.generation;
#if RECORD_TRAFFIC
        r->began = net.now;
        ++net_stats.requests;
        ++net_stats.pendingRequests;
        net_stats.dirty = 1;
#endif
        r->channel = i;
        r->limit = WEB_ENTITY;
        r->timeout = NET_TIMEOUT;
        r->redirect_limit = 5;
        r->token = (int)(++web_sequence & 0x7fffffffu);
        if (!r->token) r->token = ++web_sequence & 0x7fffffffu;
        r->custom[0] = 0;
        r->error = L"";
        return r;
    }
    return 0;
}
// Streaming owners drain the queue at their own pace. Never read more
// from the socket than can be appended, even when headers and the first
// body bytes arrive in the same segment.
static int web_room(const WebRequest *r) {
    return r->flowing ? min_i(r->limit - r->used, sizeof web_incoming) : sizeof web_incoming;
}
static void web_drain(WebRequest *r, int count) {
    if (!r->flowing || count < 0 || count > r->used) return web_fail(r, L"Invalid HTTP queue position");
    if (!count) return;
    if (count < r->used) memmove(r->data, r->data + count, r->used - count);
    r->used -= count;
    net_clear(r->data + r->used, count);
}
static void web_start(WebRequest *r, Text url, int method, int timeout, int limit, int redirects) {
    if (!r) return;
    char data[URL_LIMIT + 1];
    if (net_encode((u8 *)data, sizeof data, url) < 0 || !web_url(&r->url, data))
        return web_fail(r, L"Use an absolute HTTP or HTTPS URL with an ASCII hostname and escaped path");
    if ((u32)method >= COUNT(web_methods)) return web_fail(r, L"Unsupported HTTP method");
    if (timeout < 1 || timeout > 300000) return web_fail(r, L"HTTP timeout must be 1..300000 ms");
    if (limit < 1 || limit > WEB_ENTITY) return web_fail(r, L"Response limit must be 1..1048576 bytes");
    r->method = method;
    r->timeout = timeout;
    r->limit = limit;
    r->redirect_limit = redirects;
    if (!net.enabled) return web_fail(r, L"Network disabled by project");
    if (net.needs_action) return web_fail(r, L"Reconnect Wi-Fi explicitly");
    if (!net.connected && !net.connecting) network_connect();
}
static int web_reserved(const char *key) {
    const char *names[] = {"Host",
                           "Connection",
                           "Content-Length",
                           "Transfer-Encoding",
                           "Upgrade",
                           "Trailer",
                           "TE",
                           "Proxy-Authorization",
                           "Proxy-Connection",
                           "Expect",
                           "Accept-Encoding",
                           "Cookie",
                           "Origin",
                           "Referer"};
    for (int i = 0; i < COUNT(names); i++)
        if (web_equal(key, web_length(key), names[i])) return 1;
    return web_prefix(key, "Sec-") || web_prefix(key, "Proxy-");
}
static void web_header(WebRequest *r, const char *name, Text value) {
    if (!r || r->state != HTTP_QUEUE) return;
    int n = web_length(name);
    if (!n || n > 127 || web_reserved(name)) return web_fail(r, L"Reserved HTTP request header");
    for (int i = 0; i < n; i++)
        if (!header_char(name[i])) return web_fail(r, L"Invalid HTTP request header");
    if (web_equal(name, n, "content-type")) r->content_type = 1;
    int room = COUNT(r->custom) - r->custom_len - n - 4;
    if (room <= 0) return web_fail(r, L"Request headers exceed 8 KiB");
    char *dst = r->custom + r->custom_len;
    int len = net_encode((u8 *)dst + n + 2, room, value);
    if (len < 0 || !header_value(dst + n + 2, len))
        return web_fail(r, L"Invalid or oversized HTTP header value");
    for (int i = 0; i < len; i++)
        if ((u8)dst[n + 2 + i] >= 127) return web_fail(r, L"Use ASCII request headers");
    memcpy(dst, name, n);
    memcpy(dst + n, ": ", 2);
    memcpy(dst + n + 2 + len, "\r\n", 3);
    r->custom_len += n + 4 + len;
}
static void web_body(WebRequest *r, Text text) {
    if (!r || r->state != HTTP_QUEUE) return;
    if (r->method == WEB_GET || r->method == WEB_HEAD)
        return web_fail(r, L"GET and HEAD requests cannot have a body");
    int n = net_encode(r->upload, COUNT(r->upload), text);
    if (n < 0) return web_fail(r, L"Request body exceeds 64 KiB");
    r->upload_len = n;
    r->has_upload = 1;
}
static char *web_u64(char *end, u64 value) {
    *--end = 0;
    do {
        *--end = '0' + value % 10;
        value /= 10;
    } while (value);
    return end;
}
static int web_append(WebRequest *r, const char *s) {
    int n = web_length(s);
    if (n >= COUNT(r->request) - r->send_len) return 0;
    memcpy(r->request + r->send_len, s, n + 1);
    r->send_len += n;
    return 1;
}
static int web_build(WebRequest *r) {
    r->send_len = r->sent = 0;
    if (!web_append(r, web_methods[r->method]) || !web_append(r, " ") ||
        !web_append(r, r->url.text + r->url.path) || !web_append(r, " HTTP/1.1\r\nHost: ") ||
        !web_append(r, r->url.authority) ||
        !web_append(r, "\r\nConnection: close\r\nAccept-Encoding: identity\r\nUser-Agent: VueFI\r\n") ||
        !web_append(r, r->custom))
        return 0;
    char tmp[32];
    if (r->range &&
        (!web_append(r, "Range: bytes=") || !web_append(r, web_u64(tmp + sizeof tmp, r->first)) ||
         !web_append(r, "-") || !web_append(r, web_u64(tmp + sizeof tmp, r->last)) || !web_append(r, "\r\n")))
        return 0;
    if (r->has_upload && !r->content_type && !web_append(r, "Content-Type: text/plain; charset=UTF-8\r\n"))
        return 0;
    if (r->has_upload || r->method == WEB_POST || r->method == WEB_PUT || r->method == WEB_PATCH) {
        if (!web_append(r, "Content-Length: ") || !web_append(r, web_u64(tmp + sizeof tmp, r->upload_len)) ||
            !web_append(r, "\r\n"))
            return 0;
    }
    return web_append(r, "\r\n");
}

#ifndef PREVIEW
#if USE_TLS
#include "secure.h"
#endif
static Text web_socket_message(int state) {
    switch (state) {
    case TCP_NO_DNS:
        return L"No DNS server configured";
    case TCP_UNKNOWN_HOST:
        return L"DNS lookup failed";
    case TCP_NO_ROUTE:
        return L"No route to the server";
    case TCP_REFUSED:
        return L"Server refused or reset the connection";
    case TCP_NO_MEMORY:
        return L"Network buffers exhausted";
    default:
        return L"TCP connection lost";
    }
}
// Advertisements and DHCP can complete in either order. The resolver
// itself can be announced before address conflict detection finishes.
// Hold just the request which needs that route, without resetting its
// deadline or opening a socket. Recheck after redirects as well.
static Text web_wait_address(const WebUrl *url) {
    int numeric = 1, ipv6 = 0;
    for (const char *p = url->host; *p; ++p) {
        if (*p == ':') {
            ipv6 = 1;
            break;
        }
        if (*p != '.' && !web_digit(*p)) numeric = 0;
    }
    if (!numeric && !ipv6) {
        if (!*net.dns) return L"No DNS server configured";
        for (Text p = net.dns; *p; ++p)
            if (*p == ':') ipv6 = 1;
    }
    if (ipv6 && !*net.ipv6) return L"Timed out waiting for IPv6";
    if (!ipv6 && !*net.ip) return L"Timed out waiting for IPv4";
    return 0;
}
static void web_close(WebRequest *r) {
    if (!r->client) return;
#if USE_TLS
    secure_stop(r->channel);
#endif
    vf_socket_stop(r->channel);
    r->client = 0;
}
static int web_send(WebRequest *r, const u8 *ptr, int size) {
#if USE_TLS
    if (r->url.tls) return secure_write(r, ptr, size);
#endif
    return vf_socket_write(r->channel, ptr, size);
}
static int web_read(WebRequest *r, u8 *dst, int size) {
#if USE_TLS
    if (r->url.tls) return secure_read(r, dst, size);
#endif
    return vf_socket_read(r->channel, dst, size);
}
static void web_transfer(WebRequest *r) {
    const int id = r->channel;
    if (r->state == HTTP_QUEUE) {
#if !USE_TLS
        if (r->url.tls) return web_fail(r, L"HTTPS requires a TLS-enabled build");
#endif
        if (!web_build(r)) return web_fail(r, L"HTTP request headers too large");
        vf_socket_start(id, r->url.host, r->url.port);
        r->state = HTTP_DIAL;
        r->client = 1;
    }
    int state = vf_socket_status(id);
    if (state > TCP_EOF) return web_fail(r, web_socket_message(state));
    if (r->state == HTTP_DIAL) {
        if (state == TCP_EOF) return web_fail(r, L"Connection closed during setup");
        if (state != TCP_CONNECTED) return;
        r->state = r->url.tls ? HTTP_HANDSHAKE : HTTP_WRITE;
    }
#if USE_TLS
    if (r->state == HTTP_HANDSHAKE) {
        if (!secure_connect(r)) return;
        r->state = HTTP_WRITE;
    }
#endif
    if (r->state == HTTP_WRITE) {
        int total = r->send_len + r->upload_len;
        for (int i = 0; i < 4 && r->sent < total; i++) {
            int head = r->sent < r->send_len;
            const u8 *part = head ? (const u8 *)r->request + r->sent : r->upload + (r->sent - r->send_len);
            int sent = web_send(r, part, (head ? r->send_len : total) - r->sent);
            if (sent < 0) return web_fail(r, L"HTTP write failed");
            if (!sent) return;
            r->sent += sent;
        }
        if (r->sent == total) r->state = HTTP_READ;
    }
    // Yield to keyboard, audio and rendering between bounded transfers.
    for (int i = 0; i < 8 && r->state == HTTP_READ; i++) {
        int room = web_room(r);
        if (!room) break;
        int got = web_read(r, web_incoming, room);
        if (got == -1) {
            web_eof(r);
            break;
        }
        if (got < 0) return web_fail(r, L"HTTP read failed");
        if (!got) break;
        web_feed(r, web_incoming, got);
    }
    if (r->state == HTTP_QUEUE) web_close(r);
}
#else
#include "browser.h"
#endif
static int web_terminal(const WebRequest *r) {
    return r->state == HTTP_DONE || r->state == HTTP_FAILED;
}
#if RECORD_TRAFFIC
// Account the body once, including bytes already drained by streaming
// clients. A retained response stops counting at completion, not release.
static void web_account(WebRequest *r, int closing) {
    if (r->finished) return;
    if (r->received > r->reported) {
        net_stats.bytes += r->received - r->reported;
        r->reported = r->received;
        net_stats.receivedBytes = net_stats.bytes > 0x7fffffff ? 0x7fffffff : (int)net_stats.bytes;
        net_stats.receivedKiB =
            (net_stats.bytes >> 10) > 0x7fffffff ? 0x7fffffff : (int)(net_stats.bytes >> 10);
        net_stats.dirty = 1;
    }
    if (!closing && !web_terminal(r)) return;
    if (web_terminal(r)) {
        if (r->state == HTTP_FAILED || r->status >= 400) ++net_stats.failedRequests;
        net_stats.lastStatus = r->status;
        u32 elapsed = net.now - r->began;
        net_stats.lastDurationMs = elapsed > 0x7fffffff ? 0x7fffffff : (int)elapsed;
    }
    --net_stats.pendingRequests;
    r->finished = 1;
    net_stats.dirty = 1;
}
#endif
// Capture the elapsed time before network_update can publish a lease.
// The station bounds link setup separately. Even the tick that delivers
// the address belongs to setup. Poll with zero to keep aborts responsive.
static int web_elapsed(int ms) {
    return NET_ACER_APP && net.connecting ? 0 : ms;
}
static void web_poll(int ms) {
    for (int i = 0; i < COUNT(web_channels); i++) {
        WebRequest *r = web_channels + i;
        if (r->state == HTTP_FREE) continue;
        if (!web_terminal(r)) {
            if (!r->flowing || web_room(r) > 0) r->ms += ms;
            if (r->signal && *r->signal)
                web_fail(r, L"Request aborted");
            else if (r->generation != net.generation || (!net.connected && !net.connecting))
                web_fail(r, *net.error ? net.error : L"Network disconnected");
            else {
                Text waiting = 0;
#ifndef PREVIEW
                if (net.connected && r->state == HTTP_QUEUE) waiting = web_wait_address(&r->url);
#endif
                if (r->ms >= r->timeout)
                    web_fail(r, waiting ? waiting : L"Request timed out");
                else if (net.connected && !waiting)
                    web_transfer(r);
            }
        }
#if RECORD_TRAFFIC
        web_account(r, 0);
#endif
        if (web_terminal(r)) web_close(r);
    }
#if !defined(PREVIEW) && !NET_USB && !NET_ACER_APP
    // Send, then drain immediately. Firmware may also poll this SNP while
    // we wait for the next UI timer. This is especially important for ARP.
    if (net.connected && adapter.sent && adapter_poll(96) < 0)
        network_failed(L"Network adapter stopped responding");
#endif
}
static void web_release(WebRequest *r) {
    if (!r || r->state == HTTP_FREE) return;
#if RECORD_TRAFFIC
    web_account(r, 1);
#endif
    web_close(r);
    net_clear(r->custom, sizeof r->custom);
    net_clear(r->request, sizeof r->request);
    net_clear(r->upload, sizeof r->upload);
    net_clear(r->data, r->used);
    r->state = HTTP_FREE;
}
static void web_shutdown(void) {
    for (int i = 0; i < COUNT(web_channels); i++)
        web_release(web_channels + i);
#if USE_TLS && !defined(PREVIEW)
    secure_shutdown();
#endif
}
