#pragma once
// No browser, filesystem or firmware URI protocol is involved. Keep an
// encoded URL for history and a separate decoded pool for component reads.
#define ROUTE_CAP 1024
#define ROUTE_DEPTH 32
#define ROUTE_FIELDS 64

typedef struct {
    Text key, value;
} RoutePair;
typedef struct {
    Text path, name, hash;
    const RoutePair *params, *query;
    int param_count, query_count;
} RouteTarget;
typedef struct {
    int kind; // literal, required, optional, rest
    Text key;
} RoutePart;
typedef struct {
    Text name, redirect;
    const RoutePart *parts;
    int size;
} RouteRecord;
typedef struct {
    int id, depth, params, queries, used;
    Text name, hash, segments[ROUTE_DEPTH], values[ROUTE_FIELDS];
    RoutePair param[ROUTE_DEPTH], query[ROUTE_FIELDS];
    u16 full[ROUTE_CAP], path[ROUTE_CAP], pool[ROUTE_CAP + 4];
} Route;
typedef struct {
    u16 *data;
    int n, failed;
} RouteWriter;
static void route_put(RouteWriter *w, u16 c) {
    if (w->n >= ROUTE_CAP - 1) {
        w->failed = 1;
        return;
    }
    w->data[w->n++] = c;
    w->data[w->n] = 0;
}
static void route_raw(RouteWriter *w, Text s) {
    while (s && *s && !w->failed)
        route_put(w, *s++);
}
static void route_byte(RouteWriter *w, int c) {
    static const u16 hex[] = L"0123456789ABCDEF";
    route_put(w, '%');
    route_put(w, hex[c >> 4]);
    route_put(w, hex[c & 15]);
}
static void route_escape(RouteWriter *w, Text s, int slash) {
    while (*s && !w->failed) {
        u32 cp = code_point(s);
        s += 1 + (cp > 65535);
        if (cp < 32 || cp == 127 || (cp >= 0xd800 && cp <= 0xdfff)) {
            w->failed = 1;
            return;
        }
        if ((cp >= '0' && cp <= '9') || (cp >= 'a' && cp <= 'z') || (cp >= 'A' && cp <= 'Z') || cp == '-' ||
            cp == '_' || cp == '.' || cp == '~' || (slash && cp == '/')) {
            route_put(w, (u16)cp);
        } else if (cp < 128) {
            route_byte(w, cp);
        } else {
            if (cp < 2048) {
                route_byte(w, 0xc0 | (cp >> 6));
            } else {
                if (cp < 65536) {
                    route_byte(w, 0xe0 | (cp >> 12));
                } else {
                    route_byte(w, 0xf0 | (cp >> 18));
                    route_byte(w, 0x80 | ((cp >> 12) & 63));
                }
                route_byte(w, 0x80 | ((cp >> 6) & 63));
            }
            route_byte(w, 0x80 | (cp & 63));
        }
    }
}
static int route_digit(u16 c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    return -1;
}
static int route_octet(Text *p, Text end) {
    Text s = *p;
    if (end - s < 3 || *s != '%') return -1;
    int a = route_digit(s[1]), b = route_digit(s[2]);
    *p += 3;
    return a < 0 || b < 0 ? -1 : a * 16 + b;
}
// Split on literal URL separators before decoding. In particular, %2F
// inside a parameter must never add another segment to the route.
static Text route_decode(Route *r, Text start, Text end, int plus, int hash) {
    int at = r->used;
    if (at >= COUNT(r->pool) - 1) return 0;
    if (hash) r->pool[r->used++] = '#';
    while (start < end) {
        u32 cp;
        if (*start == '%') {
            int b = route_octet(&start, end);
            if (b < 0 || b > 244 || (b >= 128 && b < 194)) return 0;
            int extra = b < 128 ? 0 : b < 224 ? 1 : b < 240 ? 2 : 3;
            cp = extra ? b & (63 >> extra) : b;
            for (int j = 0; j < extra; j++) {
                int more = route_octet(&start, end);
                if (more < 128 || more > 191) return 0;
                cp = (cp << 6) | (more & 63);
            }
            if ((extra == 2 && cp < 2048) || (extra == 3 && cp < 65536)) return 0;
        } else {
            cp = code_point(start);
            start += 1 + (cp > 65535);
            if (cp == '+' && plus) cp = ' ';
        }
        if (cp < 32 || cp == 127 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) ||
            r->used + 1 + (cp > 65535) >= COUNT(r->pool))
            return 0;
        if (cp > 65535) {
            cp -= 65536;
            r->pool[r->used++] = 0xd800 + (cp >> 10);
            cp = 0xdc00 + (cp & 1023);
        }
        r->pool[r->used++] = (u16)cp;
    }
    r->pool[r->used++] = 0;
    return r->pool + at;
}
static int route_parse(Route *r, Text src) {
    r->depth = r->params = r->queries = r->used = r->id = 0;
    r->hash = r->name = L"";
    if (!src || *src != '/' || src[1] == '/' || length(src) >= ROUTE_CAP) return 0;
    RouteWriter out = {r->full};
    route_put(&out, '/');
    Text at = src + 1;
    while (*at && *at != '?' && *at != '#') {
        Text first = at;
        while (*at && *at != '/' && *at != '?' && *at != '#')
            at++;
        if (first == at || r->depth == ROUTE_DEPTH) return 0;
        Text part = route_decode(r, first, at, 0, 0);
        if (!part || equal(part, L".") || equal(part, L"..")) return 0;
        if (r->depth) route_put(&out, '/');
        r->segments[r->depth++] = part;
        route_escape(&out, part, 0);
        if (*at == '/') at++;
    }
    copy(r->path, r->full, ROUTE_CAP);
    if (*at == '?') {
        at++;
        while (*at && *at != '#') {
            Text first = at;
            while (*at && *at != '=' && *at != '&' && *at != '#')
                at++;
            if (*at == '&' && first == at) {
                at++;
                continue;
            }
            if (r->queries >= ROUTE_FIELDS) return 0;
            Text key = route_decode(r, first, at, 1, 0);
            if (!key || !*key) return 0;
            int has_value = *at == '=';
            if (has_value) at++;
            first = at;
            while (*at && *at != '&' && *at != '#')
                at++;
            Text value = has_value ? route_decode(r, first, at, 1, 0) : L"";
            if (!value) return 0;
            route_put(&out, r->queries ? '&' : '?');
            route_escape(&out, key, 0);
            if (has_value) {
                route_put(&out, '=');
                route_escape(&out, value, 0);
            }
            r->query[r->queries++] = (RoutePair){key, value};
            if (*at == '&') at++;
        }
    }
    if (*at == '#' && at[1]) {
        r->hash = route_decode(r, at + 1, at + length(at), 0, 1);
        if (!r->hash) return 0;
        route_put(&out, '#');
        route_escape(&out, r->hash + 1, 1);
    }
    return !out.failed;
}
static Text route_value(const RoutePair *list, int count, Text key, int index) {
    for (int i = 0; i < count; i++)
        if (equal(key, list[i].key) && index-- == 0) return list[i].value;
    return L"";
}
static Text route_param(const Route *r, Text key) {
    return route_value(r->param, r->params, key, 0);
}
static Text route_query(const Route *r, Text key, int index) {
    return route_value(r->query, r->queries, key, index);
}
static int route_query_count(const Route *r, Text key) {
    int count = 0;
    for (int i = 0; i < r->queries; i++)
        count += equal(r->query[i].key, key);
    return count;
}
