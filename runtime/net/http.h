#pragma once
#include "url.h"
// HTTP/1.x client. Header, framing and entity budgets are independent.
// The same incremental parser drives firmware sockets and the tests.
#define WEB_HEADERS 16384
#define WEB_ENTITY (1024 * 1024)
#define WEB_REQUEST 16384
#define WEB_UPLOAD 65536
enum { HTTP_FREE, HTTP_QUEUE, HTTP_DIAL, HTTP_HANDSHAKE, HTTP_WRITE, HTTP_READ, HTTP_DONE, HTTP_FAILED };
enum { WEB_GET, WEB_POST, WEB_PUT, WEB_PATCH, WEB_DELETE, WEB_HEAD };
enum { READ_HEAD, READ_PLAIN, CHUNK_SIZE, CHUNK_BYTES, CHUNK_CR, CHUNK_LF, CHUNK_TRAILER };
typedef struct {
    const char *ptr;
    int len;
} WebField;
typedef struct WebRequest {
    WebUrl url;
#ifdef PREVIEW
    int browser_decoded, browser_first_image;
#endif
#if RECORD_TRAFFIC
    u64 reported;
    u32 began;
    int finished;
#endif
    Text error;
    int state, channel, method, redirects, redirect_limit, timeout, ms, generation;
    int head_len, status, fields, mode, interim, has_size, chunked, has_range;
    int used, limit, flowing, line_len, trailer_bytes, upload_len;
    int custom_len, send_len, sent, range, content_type;
    int token, client, progress, consumed, has_upload;
    int *signal;
    u64 length, start, end, total, first, last, received, remaining;
    char status_text[128], line[512];
    WebField names[80], values[80];
    // The following arrays are overwritten only up to the recorded lengths.
    char headers[WEB_HEADERS + 1], custom[8192], request[WEB_REQUEST];
    u8 upload[WEB_UPLOAD + 1], data[WEB_ENTITY + 1];
} WebRequest;

static const char *web_methods[] = {"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"};
static void web_fail(WebRequest *r, Text reason) {
    if (r->state != HTTP_FAILED) r->error = reason;
    r->state = HTTP_FAILED;
}
static WebField web_field(WebRequest *r, const char *key) {
    for (int i = 0; i < r->fields; i++)
        if (web_equal(r->names[i].ptr, r->names[i].len, key)) return r->values[i];
    return (WebField){0};
}
static int web_is(WebField field, const char *s) {
    return field.ptr && web_equal(field.ptr, field.len, s);
}
static void web_response_reset(WebRequest *r) {
    r->head_len = r->status = r->fields = r->mode = r->chunked = r->has_size = r->has_range = 0;
    r->used = r->remaining = r->line_len = r->trailer_bytes = 0;
    r->received = 0;
    r->length = r->start = r->end = r->total = 0;
    r->status_text[0] = 0;
}
static int web_content_range(WebRequest *r, WebField v) {
    if (v.len < 11 || !web_prefix(v.ptr, "bytes ")) return 0;
    int at = 6, first = at;
    while (at < v.len && web_digit(v.ptr[at]))
        at++;
    if (at >= v.len || v.ptr[at] != '-' || !web_decimal(v.ptr + first, at - first, &r->start)) return 0;
    first = ++at;
    while (at < v.len && web_digit(v.ptr[at]))
        at++;
    if (at >= v.len || v.ptr[at] != '/' || !web_decimal(v.ptr + first, at - first, &r->end)) return 0;
    first = at + 1;
    return web_decimal(v.ptr + first, v.len - first, &r->total) && r->start <= r->end && r->end < r->total;
}
static int web_redirect(WebRequest *r, WebField location) {
    WebUrl next;
    if (r->redirects >= r->redirect_limit) {
        web_fail(r, L"Too many HTTP redirects");
        return 0;
    }
    if (!web_follow(&next, &r->url, location.ptr, location.len)) {
        web_fail(r, L"Invalid redirect URL");
        return 0;
    }
    if (r->url.tls && !next.tls) {
        web_fail(r, L"Refusing an HTTPS downgrade");
        return 0;
    }
    int to_get = (r->status == 303 && r->method != WEB_HEAD) ||
                 ((r->status == 301 || r->status == 302) && r->method == WEB_POST);
    if (!web_origin(&next, &r->url)) {
        // Application-defined headers can contain secrets. Never forward
        // them, or an upload, to a different authority.
        if (r->custom_len || (!to_get && r->method != WEB_HEAD && r->method != WEB_GET)) {
            web_fail(r, L"Cross-origin redirect with private request data");
            return 0;
        }
    }
    if (to_get) {
        r->method = WEB_GET;
        r->has_upload = r->upload_len = 0;
    }
    r->url = next;
    r->redirects++;
    r->interim = 0;
    web_response_reset(r);
    r->state = HTTP_QUEUE;
    return 1;
}

static int web_split_field(const char *s, int n, WebField *name, WebField *value) {
    int i = 0;
    while (i < n && header_char(s[i]))
        i++;
    if (i == 0 || i >= n || s[i] != ':') return 0;
    *name = (WebField){s, i};
    i++;
    if (!header_value(s + i, n - i)) return 0;
    while (i < n && (s[i] == ' ' || s[i] == 9))
        i++;
    while (n > i && (s[n - 1] == ' ' || s[n - 1] == 9))
        n--;
    *value = (WebField){s + i, n - i};
    return 1;
}
static int web_parse_headers(WebRequest *r) {
    const char *s = r->headers;
    int n = r->head_len;
    if (n < 16 || (!web_prefix(s, "HTTP/1.1 ") && !web_prefix(s, "HTTP/1.0 "))) return 0;
    u64 status = 0;
    if (!web_decimal(s + 9, 3, &status) || status < 100 || status > 599) return 0;
    r->status = (int)status;
    if (s[12] != ' ' && s[12] != 13) return 0;
    int i = 12 + (s[12] == ' '), first = i;
    while (i < n && s[i] != 13)
        i++;
    if (i + 1 >= n || s[i + 1] != 10 || !header_value(s + first, i - first) ||
        !web_copy(r->status_text, COUNT(r->status_text), s + first, i - first))
        return 0;
    i += 2;
    while (i + 2 < n) {
        first = i;
        while (i < n && s[i] != 13)
            i++;
        if (i + 1 >= n || s[i + 1] != 10 || r->fields >= COUNT(r->names)) return 0;
        WebField key, v;
        if (!web_split_field(s + first, i - first, &key, &v)) return 0;
        r->names[r->fields] = key;
        r->values[r->fields++] = v;
        if (web_is(key, "content-length")) {
            if (r->has_size || !web_decimal(v.ptr, v.len, &r->length)) return 0;
            r->has_size = 1;
        } else if (web_is(key, "transfer-encoding")) {
            if (r->chunked || !web_is(v, "chunked")) return 0;
            r->chunked = 1;
        } else if (r->status == 206 && web_is(key, "content-range")) {
            if (r->has_range || !web_content_range(r, v)) return 0;
            r->has_range = 1;
        }
        i += 2;
    }
    if (i + 2 != n || s[i] != 13 || s[i + 1] != 10 || (r->chunked && r->has_size)) return 0;
    if (r->status < 200) {
        if (r->status == 101 || ++r->interim > 4) return 0;
        web_response_reset(r);
        return 1;
    }
    if (r->status == 301 || r->status == 302 || r->status == 303 || r->status == 307 || r->status == 308) {
        WebField where = web_field(r, "Location");
        if (where.ptr && r->redirect_limit >= 0) return web_redirect(r, where);
    }
    if (r->method == WEB_HEAD || r->status == 204 || r->status == 304) {
        r->data[0] = 0;
        r->state = HTTP_DONE;
        return 1;
    }
#ifdef PREVIEW
    // Keep the advertised length as metadata, never as a boundary or
    // progress total for bytes the browser may have decompressed.
    if (r->browser_decoded) r->has_size = 0;
#endif
    for (int k = 0; k < r->fields; k++) {
        if (web_is(r->names[k], "Content-Encoding") && !web_is(r->values[k], "identity")) {
            web_fail(r, L"Server sent unsupported content encoding");
            return 0;
        }
    }
    if (r->status == 206 && (!r->has_range || (r->has_size && r->end - r->start + 1 != r->length))) return 0;
    if (r->range && r->status == 206 &&
        (r->start != r->first || r->end != (r->last < r->total ? r->last : r->total - 1)))
        return 0;
    if (r->flowing && r->status != (r->range ? 206 : 200)) {
        web_fail(r, r->range ? L"Streaming requires an HTTP 206 response"
                             : L"Streaming requires an HTTP 200 response");
        return 0;
    }
    if (!r->flowing && r->has_size && r->length > (u64)r->limit) {
        web_fail(r, r->range && r->status == 200 ? L"Server ignored HTTP Range"
                                                 : L"HTTP response exceeds the byte limit");
        return 0;
    }
    r->mode = r->chunked ? CHUNK_SIZE : READ_PLAIN;
    r->progress++;
    if (r->has_size && !r->length) {
        r->data[0] = 0;
        r->state = HTTP_DONE;
    }
    return 1;
}
static void web_finish_body(WebRequest *r) {
    if (r->status == 206 && (!r->has_range || r->end - r->start + 1 != r->received)) {
        web_fail(r, L"Incomplete HTTP range");
        return;
    }
    r->data[r->used] = 0;
    r->state = HTTP_DONE;
    r->progress++;
}
static int web_chunk_line(WebRequest *r) {
    int n = r->line_len;
    r->line_len = 0;
    if (!n || r->line[n - 1] != 13) return 0;
    n--;
    if (r->mode == CHUNK_TRAILER) {
        if (!n) {
            web_finish_body(r);
            return 1;
        }
        WebField key, v;
        return web_split_field(r->line, n, &key, &v) && !web_is(key, "Content-Length") &&
               !web_is(key, "Transfer-Encoding");
    }
    if (!n || !header_value(r->line, n)) return 0;
    int i = 0;
    u64 value = 0;
    while (i < n && web_hex(r->line[i]) >= 0) {
        if (i >= 16) return 0;
        value = (value << 4) | web_hex(r->line[i++]);
    }
    if (!i || (i < n && r->line[i] != ';')) return 0;
    if ((!r->flowing && value > (u64)(r->limit - r->used)) || value > ~0ULL - r->received) {
        web_fail(r, L"HTTP response exceeds the byte limit");
        return 0;
    }
    r->remaining = value;
    r->mode = value ? CHUNK_BYTES : CHUNK_TRAILER;
    return 1;
}

static void web_feed(WebRequest *r, const u8 *bytes, int n) {
    int i = 0;
    while (i < n && r->state == HTTP_READ) {
        if (r->mode == READ_HEAD) {
            if (r->head_len >= WEB_HEADERS) {
                web_fail(r, L"HTTP headers exceed 16 KiB");
                return;
            }
            int k = r->head_len;
            r->headers[r->head_len++] = bytes[i++];
            if (k >= 3 && !memcmp(r->headers + k - 3, "\r\n\r\n", 4)) {
                r->headers[r->head_len] = 0;
                if (!web_parse_headers(r)) web_fail(r, L"Invalid HTTP response headers");
            }
        } else if (r->mode == READ_PLAIN || r->mode == CHUNK_BYTES) {
            int count = n - i;
            u64 left = r->mode == CHUNK_BYTES ? r->remaining
                       : r->has_size          ? r->length - r->received
                                              : ~0ULL - r->received;
            if (left < (u64)count) count = (int)left;
            if (!count) {
                web_fail(r, L"Invalid HTTP body length");
                return;
            }
            // Unknown-length and chunked ranges can span multiple queue
            // drains. Never accept bytes past the declared Content-Range.
            if (r->status == 206 && (u64)count > r->end - r->start + 1 - r->received)
                return web_fail(r, L"HTTP range exceeds the declared length");
            if (count > r->limit - r->used) {
                web_fail(r, L"HTTP response exceeds the byte limit");
                return;
            }
            memcpy(r->data + r->used, bytes + i, count);
            r->used += count;
            r->received += count;
            if (r->flowing) r->ms = 0;
            i += count;
            r->progress++;
            if (r->mode == CHUNK_BYTES) {
                r->remaining -= count;
                if (!r->remaining) r->mode = CHUNK_CR;
            } else if (r->has_size && r->received == r->length)
                web_finish_body(r);
        } else if (r->mode == CHUNK_CR || r->mode == CHUNK_LF) {
            if (bytes[i++] != (r->mode == CHUNK_CR ? 13 : 10)) {
                web_fail(r, L"Invalid HTTP chunk delimiter");
                return;
            }
            r->mode = r->mode == CHUNK_CR ? CHUNK_LF : CHUNK_SIZE;
        } else {
            int c = bytes[i++];
            if (r->mode == CHUNK_TRAILER && ++r->trailer_bytes > 4096) {
                web_fail(r, L"HTTP trailers too large");
                return;
            }
            if (c == 10) {
                if (!web_chunk_line(r)) {
                    web_fail(r, L"Invalid chunked HTTP response");
                    return;
                }
            } else if (r->line_len >= COUNT(r->line)) {
                web_fail(r, L"HTTP chunk header too large");
                return;
            } else
                r->line[r->line_len++] = c;
        }
    }
}
static void web_eof(WebRequest *r) {
    if (r->state != HTTP_READ) return;
    if (r->mode == READ_PLAIN && !r->has_size)
        web_finish_body(r);
    else
        web_fail(r, L"Incomplete HTTP response");
}
