#pragma once
#ifndef PREVIEW
#include "../buffers.h"
#endif
// Each mounted URL shares one request and a set of independently evictable
// pages. Decoders never pump the network recursively. On a miss they return
// to the event loop and retry from a safe boundary once the page arrives.
#define REMOTE_PAGE (256u * 1024)
#define REMOTE_PAGES 128
#define REMOTE_BURST (16u * REMOTE_PAGE)
#define REMOTE_LIMIT (128ull << 30)
struct NetSource {
    u16 url[TEXT_CAP], final[URL_LIMIT + 1], validator[256];
    Text error;
    WebRequest *request;
    u64 size, wanted, received, through, next;
    u32 window, span;
    int refs, resident, pending, demand, retries, modified, progress, secure, compact;
#if REMOTE_PICTURES || REMOTE_WALLS
    int lifetime;
#endif
};
#if REMOTE_PICTURES || REMOTE_WALLS
// A session-local decoded image cache, never a persistent HTTP store.
// Restrict reuse to at most one minute, including for multi-range reads.
static int remote_lifetime(NetSource *source) {
    return source->lifetime;
}
static int picture_lifetime(WebRequest *r) {
    u64 ttl = 60, age = 0;
    for (int i = 0; i < r->fields; ++i) {
        WebField v = r->values[i];
        if (web_is(r->names[i], "age")) {
            if (!web_decimal(v.ptr, v.len, &age)) return 0;
        }
        if (!web_is(r->names[i], "cache-control")) continue;
        for (int j = 0; j < v.len;) {
            while (j < v.len && (v.ptr[j] == ' ' || v.ptr[j] == '\t' || v.ptr[j] == ','))
                ++j;
            int first = j;
            while (j < v.len && v.ptr[j] != ',' && v.ptr[j] != '=' && v.ptr[j] != ' ' && v.ptr[j] != '\t')
                ++j;
            WebField directive = {v.ptr + first, j - first};
            if (web_is(directive, "no-store") || web_is(directive, "no-cache")) return 0;
            if (web_is(directive, "max-age")) {
                u64 seconds;
                if (j == v.len || v.ptr[j++] != '=') return 0;
                first = j;
                while (j < v.len && web_digit(v.ptr[j]))
                    ++j;
                if (!web_decimal(v.ptr + first, j - first, &seconds)) return 0;
                if (seconds < ttl) ttl = seconds;
            }
            while (j < v.len && v.ptr[j] != ',')
                ++j;
        }
    }
    return ttl > age ? (int)(ttl - age) * 1000 : 0;
}
#endif
static NetSource sources[24];
static struct {
    NetSource *owner;
    u64 offset, age;
#ifdef PREVIEW
    u8 bytes[REMOTE_PAGE];
#else
    u8 *bytes;
#endif
} cache_pages[REMOTE_PAGES];
static u64 cache_age;
static int cache_lookup(NetSource *s, u64 offset) {
    for (int i = 0; i < REMOTE_PAGES; i++) {
        if (cache_pages[i].owner != s || cache_pages[i].offset != offset) continue;
        cache_pages[i].age = ++cache_age;
        return i;
    }
    return -1;
}
static void cache_free(int i) {
#ifndef PREVIEW
    if (cache_pages[i].bytes) buffer_free(cache_pages[i].bytes);
    cache_pages[i].bytes = 0;
#endif
    cache_pages[i].owner = 0;
}
static int cache_store(NetSource *s, u64 offset, const u8 *data, u32 count) {
    int page = -1;
    for (int i = 0; i < REMOTE_PAGES; i++) {
        if (!cache_pages[i].owner) {
            page = i;
            break;
        }
        if (!cache_pages[i].owner->resident && (page < 0 || cache_pages[i].age < cache_pages[page].age))
            page = i;
    }
    if (page < 0) return 0;
#ifndef PREVIEW
    if (!cache_pages[page].bytes) {
        void *block = 0;
        if (buffer_alloc(REMOTE_PAGE, &block)) return 0;
        cache_pages[page].bytes = block;
    }
#endif
    cache_pages[page].owner = s;
    cache_pages[page].offset = offset;
    cache_pages[page].age = ++cache_age;
    memcpy(cache_pages[page].bytes, data, count);
    return 1;
}
static void remote_clear(NetSource *s) {
    web_release(s->request);
    for (int i = 0; i < REMOTE_PAGES; i++)
        if (cache_pages[i].owner == s) cache_free(i);
    net_clear(s, sizeof *s);
}
static void remote_release(NetSource *s) {
    if (s && s->refs && !--s->refs) remote_clear(s);
}
static void remote_shutdown(void) {
    for (int i = 0; i < COUNT(sources); i++)
        if (sources[i].refs) remote_clear(sources + i);
}
static void remote_need(NetSource *s, u64 page, int required) {
    if (s->error || (s->size && page >= s->size)) return;
    if (s->pending) {
        if (page >= s->wanted && page - s->wanted < s->span) {
            s->demand |= required;
            return;
        }
        if (!required || s->demand) return;
        web_release(s->request);
        s->request = 0;
        s->progress = s->retries = 0;
    }
    // A cold read or seek starts with one page. Consecutive HTTPS
    // prefetches amortize the handshake over a larger range. Retain the
    // small window for metadata, random access and capped endpoints.
    s->span = REMOTE_PAGE;
    if (s->size > 16u * 1024 * 1024 && page == s->next) {
        u32 limit = !required && s->secure && !s->compact ? REMOTE_BURST : s->window;
        while (s->span < limit && page + s->span < s->size && cache_lookup(s, page + s->span) < 0)
            s->span += REMOTE_PAGE;
    }
    s->pending = 1;
    s->wanted = page;
    s->demand = required;
}
static NetSource *remote_acquire(Text url) {
    NetSource *s = 0;
    for (int i = 0; i < COUNT(sources); i++) {
        if (sources[i].refs && equal(sources[i].url, url)) {
            sources[i].refs++;
            return sources + i;
        }
        if (!s && !sources[i].refs) s = sources + i;
    }
    if (!s) return 0;
    s->refs = 1;
    if (length(url) >= TEXT_CAP) {
        s->error = L"Remote URL is too long";
        return s;
    }
    copy(s->url, url, TEXT_CAP);
    remote_need(s, 0, 1);
    return s;
}
static Text remote_error(NetSource *s) {
    return s ? s->error : L"Too many remote resources";
}
static int remote_waiting(NetSource *s) {
    return s && s->demand && !s->error;
}
static int remote_read(NetSource *s, u64 offset, u32 count, void *target) {
    if (!s || s->error || offset > s->size || count > s->size - offset) return 0;
    u8 *dst = target;
    while (count) {
        u32 at = offset % REMOTE_PAGE;
        int i = cache_lookup(s, offset - at);
        if (i < 0) {
            remote_need(s, offset - at, 1);
            return 0;
        }
        u32 n = min_i(count, REMOTE_PAGE - at);
        if (dst) {
            memcpy(dst, cache_pages[i].bytes + at, n);
            dst += n;
        }
        offset += n;
        count -= n;
    }
    return 1;
}
static int remote_prepare(NetSource *s, Reader *r, u32 resident_limit) {
    if (!s || !s->size || s->error) return 0;
    if (resident_limit) {
        if (s->size > resident_limit) return 0;
        s->resident = 1;
        if (!remote_read(s, 0, (u32)s->size, 0)) return 0;
    }
    // The owning widget retains the source when it closes/reopens a reader.
    *r = (Reader){.remote = s, .handle = s, .size = s->size};
    return 1;
}
static int remote_identity(NetSource *s, WebRequest *r) {
    WebField f = web_field(r, "ETag");
    int modified = !f.len || f.ptr[0] != '"';
    if (modified) f = web_field(r, "Last-Modified");
    if (s->size) {
        if (s->size != r->total) return 0;
        if (!*s->validator) return 1;
        if (s->modified != modified || f.len != length(s->validator)) return 0;
        for (int i = 0; i < f.len; i++)
            if (s->validator[i] != (u8)f.ptr[i]) return 0;
        return 1;
    }
    if (f.len && f.len < COUNT(s->validator)) {
        for (int i = 0; i < f.len; i++) {
            if ((u8)f.ptr[i] < 32 || (u8)f.ptr[i] > 126) return 0;
            s->validator[i] = f.ptr[i];
        }
        s->modified = modified;
    }
    for (int i = 0; r->url.text[i]; i++)
        s->final[i] = (u8)r->url.text[i];
    return 1;
}
// A completed 256 KiB page can be shown while the remainder of an
// authenticated range is still arriving. The parser already checked
// status, framing, offsets and total size. Check the version first too.
static Text remote_store(NetSource *s, WebRequest *r, u32 count) {
    if (!remote_identity(s, r)) return L"Remote file changed during playback";
#if REMOTE_PICTURES || REMOTE_WALLS
    int lifetime = picture_lifetime(r);
    if (!s->size || lifetime < s->lifetime) s->lifetime = lifetime;
#endif
    s->size = r->total;
    s->secure = r->url.tls;
    for (u32 i = 0; i < count; i += REMOTE_PAGE) {
        u32 n = min_i(REMOTE_PAGE, count - i);
        if (!cache_store(s, s->wanted + i, r->data + i, n)) return L"Network cache is full";
    }
    s->received += count;
    s->next = s->wanted + count;
    // The high-water mark counts consecutive bytes from the beginning,
    // never a jump made by a seek or a second transfer of the same block.
    if (s->wanted <= s->through && s->next > s->through) {
        s->through = s->next;
        while (s->through < s->size && cache_lookup(s, s->through) >= 0)
            s->through += REMOTE_PAGE;
        if (s->through > s->size) s->through = s->size;
    }
    return 0;
}
static Text remote_accept(NetSource *s, WebRequest *r) {
    if (r->state == HTTP_FAILED) return r->error;
    if (r->status == 200) {
        if (s->size || s->wanted) return L"Resource changed or server ignored HTTP Range";
        r->total = r->used;
    } else if (r->status != 206)
        return L"Remote asset needs HTTP 200 or 206";
    if (!r->used || !r->total) return L"Empty remote asset";
    if (r->total > REMOTE_LIMIT) return L"Remote file exceeds 128 GiB";
    s->window =
        r->ms < 600 && r->ms < r->timeout / 3 && !s->compact ? min_i(2 * s->span, WEB_ENTITY) : REMOTE_PAGE;
    return remote_store(s, r, r->used);
}
static int remote_step(void) {
    int changed = 0;
    for (int i = 0; i < COUNT(sources); i++) {
        NetSource *s = sources + i;
        if (!s->refs || !s->pending) continue;
        WebRequest *r = s->request;
        if (!r) {
            if (s->retries && net.retry) continue;
            if (!(s->request = r = web_acquire())) continue;
            web_start(r, *s->final ? s->final : s->url, WEB_GET, NET_TIMEOUT, WEB_ENTITY, 5);
            r->range = 1;
#if defined(PREVIEW) && (REMOTE_PICTURES || REMOTE_WALLS)
            // Only a new image can restart as a bounded full GET. Never
            // replace a later page or a media seek with the entire file.
            if (!s->size && !s->wanted) {
                for (int k = 0; k < COUNT(pictures); k++)
                    if (pictures[k].remote == s) r->browser_first_image = 1;
            }
#endif
            if (s->span > WEB_ENTITY) {
                r->flowing = 1;
                // Some wire chunks straddle a cache page boundary.
                r->limit = REMOTE_PAGE + sizeof web_incoming;
            }
            r->first = s->wanted;
            r->last = s->wanted + s->span - 1;
            if (s->size && r->last >= s->size) r->last = s->size - 1;
            if (*s->validator) web_header(r, "If-Range", s->validator);
        }
        if (!web_terminal(r) && r->flowing && r->used >= REMOTE_PAGE && r->end >= s->wanted + REMOTE_PAGE) {
            // Keep the last page until HTTP framing has finished too.
            Text reason = remote_store(s, r, REMOTE_PAGE);
            if (reason)
                web_fail(r, reason);
            else {
                web_drain(r, REMOTE_PAGE);
                s->wanted += REMOTE_PAGE;
                s->span -= REMOTE_PAGE;
                s->demand = 0;
                changed = 1;
            }
        }
        if (!web_terminal(r)) {
            if (r->used != s->progress) {
                s->progress = r->used;
                changed = 1;
            }
            continue;
        }
        if (r->flowing && !r->received && r->status == 416 && !s->compact) {
            // A server can cap the size of a single range. Retry one
            // ordinary page and keep this source in compact mode.
            s->compact = 1;
            s->window = s->span = REMOTE_PAGE;
        } else if (r->state == HTTP_FAILED && net.retry && s->retries < 2) {
            s->retries++;
        } else {
            s->error = remote_accept(s, r);
            s->pending = s->demand = s->retries = 0;
        }
        web_release(r);
        s->request = 0;
        s->progress = 0;
        changed = 1;
    }
    return changed;
}

#if USE_REMOTE_MEDIA
static u64 remote_metric(NetSource *s, int field) {
    if (!s) return 0;
    if (field == 0) return s->received + s->progress;
    if (field == 1) return s->size;
    if (field == 2) {
        u64 cached = 0;
        for (int i = 0; i < REMOTE_PAGES; i++)
            if (cache_pages[i].owner == s) {
                u64 bytes = s->size - cache_pages[i].offset;
                cached += bytes < REMOTE_PAGE ? bytes : REMOTE_PAGE;
            }
        return cached;
    }
    if (field == 3) return s->size ? s->through * 100 / s->size : 0;
    return (s->received + s->progress) >> 20;
}
// Buffer one window ahead of an active stream. Metadata reads and
// paused players do not pull the rest of the resource in the background.
static void remote_hint(NetSource *s, u64 offset) {
    if (!s || s->pending || offset >= s->size) return;
    u64 page = offset - offset % REMOTE_PAGE + REMOTE_PAGE;
    int ahead = s->secure && !s->compact && s->size > 16u * 1024 * 1024 ? 4 : 1;
    for (int i = 0; i < ahead && page < s->size; ++i, page += REMOTE_PAGE) {
        if (cache_lookup(s, page) >= 0) continue;
        remote_need(s, page, 0);
        break;
    }
}
static void remote_seek(NetSource *s) {
    if (!s || s->refs != 1) return;
    s->window = 0;
    if (!s->pending) return;
    web_release(s->request);
    s->request = 0;
    s->pending = s->demand = s->progress = s->retries = 0;
}
#endif
