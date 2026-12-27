#include <assert.h>
#include "base.h"
#include "net/http.h"

static WebRequest req;
static void init(const char *url) {
    memset(&req, 0, sizeof(req));
    req.state = HTTP_READ;
    req.limit = 128;
    req.redirect_limit = 4;
    assert(web_url(&req.url, url));
}
static void feed(const char *s, int size) {
    int length = web_length(s);
    while (length) {
        int n = min_i(size, length);
        web_feed(&req, (const u8 *)s, n);
        length -= n;
        s += n;
    }
}
static void bad(const char *s) {
    init("http://server/");
    feed(s, 1);
    web_eof(&req);
    assert(req.state == HTTP_FAILED && req.error && *req.error);
}

int main(void) {
    WebUrl dest;
    assert(!web_url(&dest, "ftp://foo"));
    assert(!web_url(&dest, "http://me:password@foo/secret"));
    assert(!web_url(&dest, "http://host/out\r\nheader"));
    assert(!web_url(&dest, "http://host:65536"));
    assert(!web_url(&dest, "https://../"));
    assert(!web_url(&dest, "https://example.net/%"));
    assert(web_url(&dest, "https://[::1]:443?q=1#test"));
    assert(dest.tls && dest.port == 443 && web_equal(dest.host, 3, "::1"));
    assert(!memcmp(dest.text, "https://[::1]:443/?q=1", 23));
    for (int size = 1; size <= 150; size++) {
        init("https://example.com:8443/path/index.html");
        feed("HTTP/1.1 103 Early Hints\r\n\r\nHTTP/1.1 200 OK\r\nX-Reply: Hello\r\ntransfer-encoding: "
             "chunked\r\n\r\n3;foo=bar\r\nHey\r\n2\r\n !\r\n0\r\nX-End: yes\r\n\r\n",
             size);
        assert(req.state == HTTP_DONE && req.status == 200 && req.used == 5);
        assert(!memcmp(req.data, "Hey !", 6));
        assert(web_is(web_field(&req, "x-REPLY"), "hello"));
        init("http://server/");
        feed("HTTP/1.1 206 Partial Content\r\nContent-Range: bytes "
             "4294967296-4294967298/5000000000\r\nContent-Length: 3\r\n\r\nABC",
             size);
        assert(req.state == HTTP_DONE && req.start == 4294967296ULL && req.total == 5000000000ULL);
        init("https://example.com/menu/index");
        feed("HTTP/1.1 302 Found\r\nLocation: ../hello?a=1\r\nContent-Length: 8\r\n\r\nignored!", size);
        assert(req.state == HTTP_QUEUE && req.redirects == 1 && req.url.tls);
        assert(web_equal(req.url.text, web_length(req.url.text), "https://example.com/hello?a=1"));
    }
    init("https://server");
    feed("HTTP/1.1 303 Other\r\nLocation: http://server/\r\n\r\n", 7);
    assert(req.state == HTTP_FAILED);
    init("http://server");
    req.custom_len = 25;
    feed("HTTP/1.1 302 Redirect\r\nLocation: //other/path\r\n\r\n", 9);
    assert(req.state == HTTP_FAILED);
    init("http://server");
    req.method = WEB_HEAD;
    feed("HTTP/1.1 200 OK\r\nContent-Length: 4294967299\r\n\r\n", 1);
    assert(req.state == HTTP_DONE && req.length == 4294967299ULL && !req.used);
    init("http://server");
    feed("HTTP/1.0 404 Missing\r\n\r\nNOT HERE", 5);
    web_eof(&req);
    assert(req.status == 404 && req.used == 8 && req.state == HTTP_DONE);
    // A streaming consumer may empty its queue between two socket polls.
    // The total wire length and current buffer occupancy are independent.
    init("http://server");
    req.flowing = 1;
    feed("HTTP/1.1 200 OK\r\nContent-Length: 4294967299\r\n\r\n", 1);
    req.received = 4294967296ULL;
    feed("abc", 1);
    assert(req.state == HTTP_DONE && req.used == 3 && req.received == 4294967299ULL);
    init("http://server");
    req.flowing = 1;
    feed("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n100000000\r\nxy", 1);
    assert(req.state == HTTP_READ && req.received == 2 && req.remaining == 4294967294ULL);
    web_eof(&req);
    assert(req.state == HTTP_FAILED);
    // The total Content-Range remains binding across queue drains.
    for (int valid = 0; valid < 2; ++valid) {
        init("https://server");
        req.range = req.flowing = 1;
        req.first = 40;
        req.last = 44;
        feed("HTTP/1.1 206 Partial Content\r\nTransfer-Encoding: chunked\r\nContent-Range: bytes "
             "40-44/45\r\n\r\n3\r\nABC\r\n",
             7);
        assert(req.state == HTTP_READ && req.used == 3 && req.received == 3);
        req.used = 0;
        feed(valid ? "2\r\nDE\r\n0\r\n\r\n" : "3\r\nDEF\r\n0\r\n\r\n", 1);
        assert(req.state == (valid ? HTTP_DONE : HTTP_FAILED));
        assert(req.received == 5 && req.used == 2);
    }
    bad("HTTP/1.1 200 OK\r\nContent-Length: 12\r\n\r\nabc");
    bad("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nContent-Length: 0\r\n\r\n0\r\n\r\n");
    bad("HTTP/1.1 200 OK\r\nContent-Length: 1\r\nContent-Length: 2\r\n\r\n12");
    bad("HTTP/1.1 200 OK\r\nContent-Length: -1\r\n\r\n");
    bad("HTTP/1.1 200 OK\r\nContent-Length: 129\r\n\r\n");
    bad("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nff\r\n");
    bad("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n2\r\nok\n0\r\n\r\n");
    bad("HTTP/1.1 206 OK\r\nContent-Range: bytes 20-40/25\r\nContent-Length: 0\r\n\r\n");
    bad("HTTP/1.1 200 OK\r\n X-Bad: 1\r\n\r\n");
    return 0;
}
