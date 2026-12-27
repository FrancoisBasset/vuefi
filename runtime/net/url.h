#pragma once
#include "../codec.h"
#include "utf.h"

#define URL_LIMIT 2048
typedef struct {
    char text[URL_LIMIT + 1], host[254], authority[264];
    int tls, port, path;
} WebUrl;
static int web_length(const char *text) {
    int n = 0;
    while (text[n])
        n++;
    return n;
}
static int web_digit(int c) {
    return c >= '0' && c <= '9';
}
static int web_lower(int c) {
    return c >= 'A' && c <= 'Z' ? c + 32 : c;
}
static int web_hex(int c) {
    c = web_lower(c);
    return web_digit(c) ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : -1;
}
static int web_prefix(const char *text, const char *prefix) {
    for (; *prefix; prefix++, text++)
        if (web_lower(*text) != web_lower(*prefix)) return 0;
    return 1;
}
static int web_equal(const char *text, int n, const char *other) {
    return n == web_length(other) && web_prefix(text, other);
}
static int web_copy(char *out, int size, const char *from, int n) {
    if (n < 0 || n >= size) return 0;
    memmove(out, from, n);
    out[n] = 0;
    return 1;
}
static int web_decimal(const char *ptr, int size, u64 *out) {
    if (size < 1 || size > 20) return 0;
    u64 v = 0;
    for (int i = 0; i < size; i++) {
        int d = ptr[i] - '0';
        if ((unsigned)d > 9 || v > (~0ULL - d) / 10) return 0;
        v = v * 10 + d;
    }
    *out = v;
    return 1;
}
static int web_name(const char *s, int n) {
    int label = 0;
    for (int i = 0; i < n; i++) {
        int c = web_lower(s[i]);
        if (c == '.') {
            if (!label || s[i - 1] == '-') return 0;
            label = 0;
        } else {
            if (!web_digit(c) && !(c >= 'a' && c <= 'z') && !(c == '-' && label)) return 0;
            if (++label > 63) return 0;
        }
    }
    return label && s[n - 1] != '-';
}
// URLs on the wire contain ASCII, percent-encoded paths and no credentials.
// Keep the original authority for Host and the bare name for DNS and TLS.
static int web_url(WebUrl *dest, const char *url) {
    int secure = web_prefix(url, "https://");
    if (!secure && !web_prefix(url, "http://")) return 0;
    int start = secure ? 8 : 7, end = start;
    for (; url[end] && url[end] != '#'; end++) {
        u8 c = url[end];
        if (end >= URL_LIMIT || c <= 32 || c >= 127 || c == '\\') return 0;
        if (c == '%' && (web_hex(url[end + 1]) < 0 || web_hex(url[end + 2]) < 0)) return 0;
    }
    int path = start;
    while (path < end && url[path] != '/' && url[path] != '?')
        path++;
    if (path == start || !web_copy(dest->authority, COUNT(dest->authority), url + start, path - start))
        return 0;
    int stop = start;
    if (url[start] == '[') {
        start++;
        stop = start;
        int colons = 0;
        while (stop < path && url[stop] != ']') {
            int c = url[stop++];
            if (c == ':')
                colons++;
            else if (web_hex(c) < 0 && c != '.')
                return 0;
        }
        if (stop >= path || colons < 2 || stop - start > 45 ||
            !web_copy(dest->host, COUNT(dest->host), url + start, stop - start))
            return 0;
        stop++;
    } else {
        while (stop < path && url[stop] != ':')
            stop++;
        if (!web_name(url + start, stop - start) ||
            !web_copy(dest->host, COUNT(dest->host), url + start, stop - start))
            return 0;
    }
    u64 port = secure ? 443 : 80;
    if (stop != path &&
        (url[stop] != ':' || !web_decimal(url + stop + 1, path - stop - 1, &port) || !port || port > 65535))
        return 0;
    dest->port = port;
    dest->tls = secure;
    dest->path = path;
    int slash = path == end || url[path] != '/';
    if (end + slash > URL_LIMIT) return 0;
    memcpy(dest->text, url, path);
    if (slash) dest->text[path] = '/';
    return web_copy(dest->text + path + slash, COUNT(dest->text) - path - slash, url + path, end - path);
}
static int web_origin(const WebUrl *a, const WebUrl *b) {
    return a->tls == b->tls && a->port == b->port && web_equal(a->host, web_length(a->host), b->host);
}

static int web_follow(WebUrl *target, const WebUrl *base, const char *value, int n) {
    if (n < 1 || n > URL_LIMIT) return 0;
    char location[URL_LIMIT + 1];
    if (!web_copy(location, COUNT(location), value, n)) return 0;
    if (web_prefix(location, "http://") || web_prefix(location, "https://")) return web_url(target, location);
    int prefix = base->path;
    if (location[0] == '/' && location[1] == '/')
        prefix = base->tls ? 6 : 5;
    else if (location[0] != '/') {
        for (int i = 0; i < n && location[i] != '/' && location[i] != '?' && location[i] != '#'; i++)
            if (location[i] == ':') return 0;
        while (base->text[prefix] && (location[0] == '#' || base->text[prefix] != '?'))
            prefix++;
        if (location[0] != '?' && location[0] != '#')
            while (prefix > base->path && base->text[prefix - 1] != '/')
                prefix--;
    }
    if (prefix + n > URL_LIMIT) return 0;
    memmove(location + prefix, location, n + 1);
    memcpy(location, base->text, prefix);
    if (!web_url(target, location)) return 0;
    // Remove only literal dot segments. Encoded path bytes stay untouched.
    char *text = target->text;
    int first = target->path, read = first + 1, write = read;
    while (text[read] && text[read] != '?') {
        int begin = read;
        while (text[read] && text[read] != '/' && text[read] != '?')
            read++;
        int len = read - begin;
        if (len == 2 && text[begin] == '.' && text[begin + 1] == '.') {
            if (write > first + 1) write--;
            while (write > first + 1 && text[write - 1] != '/')
                write--;
        } else if (len != 1 || text[begin] != '.') {
            memmove(text + write, text + begin, len);
            write += len;
            if (text[read] == '/') text[write++] = '/';
        }
        if (text[read] == '/') read++;
    }
    memmove(text + write, text + read, web_length(text + read) + 1);
    return 1;
}
static int header_char(int c) {
    int lower = web_lower(c);
    if (web_digit(c) || (lower >= 'a' && lower <= 'z')) return 1;
    const char *allowed = "!#$%&'*+-.^_`|~";
    while (*allowed)
        if (c == *allowed++) return 1;
    return 0;
}
static int header_value(const char *value, int n) {
    for (int i = 0; i < n; i++)
        if (((u8)value[i] < 32 && value[i] != 9) || (u8)value[i] == 127) return 0;
    return 1;
}
