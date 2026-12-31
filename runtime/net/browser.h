#pragma once
// The preview lets the browser perform CORS, TLS and streaming IO. A token
// guards every handoff so completion of an old fetch cannot enter a new one.
static void web_close(WebRequest *r) {
    r->client = 0;
}
static void web_transfer(WebRequest *r) {
    if (r->state != HTTP_QUEUE) return;
    if (!web_build(r)) return web_fail(r, L"HTTP request headers too large");
    r->client = 1;
    r->state = HTTP_READ;
}
#define WEB_EXPORT(fn) __attribute__((export_name(#fn)))
WEB_EXPORT(web_pending) int web_pending(int id) {
    if ((unsigned)id >= COUNT(web_channels)) return -1;
    WebRequest *r = web_channels + id;
    return r->state == HTTP_READ && r->client ? r->token : 0;
}
static WebRequest *web_slot(int id, int token) {
    return token > 0 && web_pending(id) == token ? web_channels + id : 0;
}
WEB_EXPORT(web_info) int web_info(int id, int token, int item) {
    WebRequest *r = web_slot(id, token);
    if (!r) return 0;
    switch (item) {
    case 0:
        return (int)r->url.text;
    case 1:
        return (int)r->request;
    case 2:
        return (int)r->upload;
    case 3:
        return r->has_upload ? r->upload_len : -1;
    case 4:
        return r->redirect_limit > 0 && !r->custom_len && (r->method == WEB_GET || r->method == WEB_HEAD);
    case 5:
        return (int)web_incoming;
    case 6:
        return sizeof web_incoming;
    case 7:
        return web_room(r);
    case 8:
        return r->browser_first_image;
    }
    return 0;
}
WEB_EXPORT(web_input) int web_input(int id, int token, int count, int mode) {
    WebRequest *r = web_slot(id, token);
    if (!r || count < 0 || count > sizeof web_incoming) return 0;
    if (mode == 0 || mode == 4) {
        if (mode == 4) r->browser_decoded = 1;
        web_feed(r, web_incoming, count);
    } else if (mode == 1)
        web_eof(r);
    else if (mode == 2 && count < sizeof web_incoming) {
        web_incoming[count] = 0;
        WebUrl final;
        if (!web_url(&final, (const char *)web_incoming) || (r->url.tls && !final.tls))
            web_fail(r, L"Invalid redirect URL");
        else {
            r->url = final;
            r->redirects = 1;
        }
    } else
        web_fail(r, L"Browser request failed. Check CORS, TLS and connectivity");
    return r->state == HTTP_READ;
}
#undef WEB_EXPORT
