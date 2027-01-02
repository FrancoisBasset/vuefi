#pragma once
// The compiler emits route_records in specificity order. One bit per
// path boundary avoids exponential backtracking through optional params.
static int route_match(Route *r, const RouteRecord *record) {
    u64 suffix[ROUTE_DEPTH + 1];
    suffix[record->size] = 1ull << r->depth;
    for (int i = record->size - 1; i >= 0; --i) {
        RoutePart part = record->parts[i];
        u64 matches = suffix[i + 1] >> 1;
        if (!part.kind) {
            for (int j = 0; j < r->depth; j++)
                if ((matches & (1ull << j)) && !equal(part.key, r->segments[j])) matches &= ~(1ull << j);
        } else if (part.kind == 2) {
            matches |= suffix[i + 1];
        } else if (part.kind == 3) {
            matches = (2ull << r->depth) - 1;
        }
        if (!matches) return 0;
        suffix[i] = matches;
    }
    if (!(suffix[0] & 1)) return 0;
    int j = 0;
    for (int i = 0; i < record->size; i++) {
        RoutePart part = record->parts[i];
        if (part.kind == 2 && !(suffix[i + 1] & (2ull << j))) continue;
        if (part.kind) {
            Text value = j < r->depth ? r->segments[j] : L"";
            if (part.kind == 3)
                for (int k = j + 1; k < r->depth; k++)
                    r->pool[r->segments[k] - r->pool - 1] = '/';
            r->param[r->params++] = (RoutePair){part.key, value};
        }
        j++;
    }
    return 1;
}
// Stable grouping makes queryAll() a read-only list without allocating per frame.
static const Text *route_values(const Route *r, Text key) {
    for (int i = 0; i < r->queries; i++)
        if (equal(key, r->query[i].key)) return r->values + i;
    return r->values;
}
static int route_resolve(Route *r, Text src) {
    if (!route_parse(r, src)) return 0;
    for (int i = 0; i < r->queries; i++) {
        int end = i + 1;
        for (int j = end; j < r->queries; j++) {
            if (!equal(r->query[i].key, r->query[j].key)) continue;
            RoutePair pair = r->query[j];
            for (int k = j; k > end; k--)
                r->query[k] = r->query[k - 1];
            r->query[end++] = pair;
        }
        i = end - 1;
    }
    for (int i = 0; i < r->queries; i++)
        r->values[i] = r->query[i].value;
    for (int id = 1; id < COUNT(route_records); id++) {
        if (!route_match(r, route_records + id)) continue;
        r->id = id;
        r->name = route_records[id].name;
        break;
    }
    return 1;
}
static const RouteRecord *route_named(Text name) {
    for (int i = 1; i < COUNT(route_records); i++)
        if (equal(route_records[i].name, name)) return route_records + i;
    return 0;
}
static int route_named_path(RouteWriter *w, RouteTarget t) {
    const RouteRecord *rec = route_named(t.name);
    if (!rec) return 0;
    int consumed = 0;
    for (int i = 0; i < rec->size; i++) {
        RoutePart p = rec->parts[i];
        Text value = p.key;
        if (p.kind) {
            value = route_value(t.params, t.param_count, p.key, 0);
            for (int j = 0; j < t.param_count; j++)
                consumed += equal(t.params[j].key, p.key);
            if (!*value) {
                if (p.kind == 1) return 0;
                continue;
            }
        }
        route_put(w, '/');
        route_escape(w, value, p.kind == 3);
    }
    if (!w->n) route_put(w, '/');
    return consumed == t.param_count;
}
// Turn a location object into exactly the same URL as a string target.
// This routine is also used for link classes, so it has no side effects.
static int route_location(u16 *dest, RouteTarget t, const Route *base) {
    RouteWriter w = {dest};
    dest[0] = 0;
    int has_query = 0, has_hash = 0;
    if (t.name) {
        if (!route_named_path(&w, t)) return 0;
    } else {
        Text path = t.path;
        if ((!path && (!t.hash || t.query)) || (path && *path == '?')) {
            route_raw(&w, base->path);
        } else if (!path || *path == '#') {
            for (Text p = base->full; *p && *p != '#'; ++p)
                route_put(&w, *p);
        } else if (*path != '/')
            return 0;
        for (Text p = path; p && *p; ++p) {
            if (*p == '?') has_query = 1;
            if (*p == '#') has_hash = 1;
            route_put(&w, *p);
        }
    }
    if (has_hash && (t.hash || t.query_count)) return 0;
    for (int i = 0; i < t.query_count; i++) {
        route_put(&w, has_query || i ? '&' : '?');
        route_escape(&w, t.query[i].key, 0);
        route_put(&w, '=');
        route_escape(&w, t.query[i].value, 0);
    }
    if (t.hash && *t.hash) {
        route_put(&w, '#');
        route_escape(&w, t.hash + (*t.hash == '#'), 1);
    }
    return !w.failed;
}

static int route_redirect(u16 *dest, const Route *r, Text pattern) {
    RouteWriter w = {dest};
    Text p = pattern;
    while (*p && *p != '?' && *p != '#') {
        if (*p != '/' || p[1] != ':') {
            route_put(&w, *p++);
            continue;
        }
        p += 2;
        Text key = p;
        while (*p && *p != '/' && *p != '?' && *p != '#')
            p++;
        // The compiler verifies parameter names. An absent optional
        // parameter also removes its separator from the result.
        for (int i = 0; i < r->params; i++) {
            Text name = r->param[i].key;
            if (length(name) != p - key) continue;
            int k = 0;
            while (name[k] && name[k] == key[k])
                k++;
            if (!name[k] && *r->param[i].value) {
                route_put(&w, '/');
                route_escape(&w, r->param[i].value, 0);
                break;
            }
        }
    }
    if (!w.n) route_put(&w, '/');
    // Replace the query and hash independently, retaining the original
    // escaping, order and repeated values for any part left unspecified.
    Text suffix = r->full + length(r->path);
    int query = *p == '?';
    if (query)
        while (*p && *p != '#')
            route_put(&w, *p++);
    while (*suffix && *suffix != '#') {
        if (!query) route_put(&w, *suffix);
        suffix++;
    }
    route_raw(&w, *p ? p : suffix);
    return !w.failed;
}
