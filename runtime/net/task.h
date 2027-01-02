#pragma once
#include "client.h"
#if USE_JSON
#include "json.h"
#endif
// A task is a native continuation compiled from a single async handler.
// Only locals which survive yields need storage, indexed by task slot.
enum { WAIT_NETWORK = 1, WAIT_FETCH };
typedef struct {
    int index, handler, pc, wait, progress, observed;
#if USE_ROUTER
    int owner, method;
    u32 visit;
#endif
    WebRequest *request;
    Text error;
    u16 message[TEXT_CAP];
#if USE_JSON
    JsonDocument json;
#endif
} AsyncTask;
static AsyncTask tasks[VF_CHANNELS];
static void app_async(AsyncTask *t);
static void app_progress(AsyncTask *t);
static void async_failed(Text message) {
#if VUEFI_DEV
    check(0, message);
#else
    // A rejected task does not invalidate the component. Preserve its
    // status beyond channel reuse and allow a new request from the UI.
    static u16 last_error[TEXT_CAP];
    copy(last_error, length(message) < TEXT_CAP ? message : L"Error message exceeds the text limit",
         TEXT_CAP);
    sys.status = last_error;
#endif
}
static AsyncTask *async_new(int handler) {
    for (int i = 0; i < COUNT(tasks); i++) {
        AsyncTask *t = tasks + i;
        if (!t->handler) {
            t->index = i;
            t->handler = handler;
            t->pc = t->wait = t->progress = 0;
            t->error = 0;
            t->request = 0;
            return t;
        }
    }
    async_failed(L"Too many concurrent async handlers (8). Wait for a previous request.");
    return 0;
}
static void async_throw(AsyncTask *t, Text message) {
    if (length(message) >= TEXT_CAP) message = L"Error message exceeds the text limit";
    copy(t->message, message, TEXT_CAP);
    t->error = t->message;
}
static Text async_name(Text e) {
    return equal(e, L"Request aborted")     ? L"AbortError"
           : equal(e, L"Request timed out") ? L"TimeoutError"
                                            : L"Error";
}
static void async_finish(AsyncTask *t) {
    if (t->error) async_failed(t->error);
    web_release(t->request);
    t->request = 0;
    t->handler = 0;
}
static void async_request(AsyncTask *t, int callback) {
    web_release(t->request);
    t->request = web_acquire();
    t->progress = callback;
    t->observed = 0;
    if (!t->request) t->error = L"All network request slots are busy";
}
#if USE_ROUTER
// Retire the channel and continuation together. No rejection/finally
// callback may write into another instance of a departed page.
static void async_cancel_route(int owner, int method, u32 visit) {
    for (int i = 0; i < COUNT(tasks); i++) {
        AsyncTask *t = tasks + i;
        if (t->handler && t->owner == owner && (!method || (method == t->method && t->visit != visit))) {
            t->error = 0;
            async_finish(t);
        }
    }
}
// An updated parameter or filter may run the same loader again. Replace
// its old work while retaining other methods and parallel calls made in
// the same visit, including requests owned by persistent layouts.
static AsyncTask *async_for_route(int handler, int owner, int method, u32 visit) {
    async_cancel_route(owner, method, visit);
    AsyncTask *t = async_new(handler);
    if (t) {
        t->owner = owner;
        t->method = method;
        t->visit = visit;
    }
    return t;
}
#endif
static int async_step(void) {
    int changed = 0;
    for (int i = 0; i < COUNT(tasks) && !fault; i++) {
        AsyncTask *t = tasks + i;
        if (!t->handler || !t->wait) continue;
        if (t->wait == WAIT_NETWORK) {
            if (net.connecting) continue;
            if (!net.connected) t->error = *net.error ? net.error : L"Network disconnected";
        } else {
            WebRequest *r = t->request;
            if (t->progress && r->progress != t->observed) {
                changed = 1;
                t->observed = r->progress;
                loop_reset();
                next_string = 0;
                app_progress(t);
            }
            if (!web_terminal(r)) continue;
            if (r->state == HTTP_FAILED) t->error = r->error;
            t->progress = 0;
        }
        changed = 1;
        loop_reset();
        next_string = 0;
        t->wait = 0;
        app_async(t);
    }
    return changed;
}
static Text async_utf8(AsyncTask *t, const void *bytes, int n) {
    if (!n) return L"";
    int room = COUNT(strings) - next_string;
    if (room <= 0 || !net_decode(strings + next_string, room, bytes, n)) {
        t->error = L"Invalid UTF-8 or response text too large. Use arrayBuffer() for binary data";
        return L"";
    }
    Text text = strings + next_string;
    next_string += length(text) + 1;
    return text;
}
static Text async_field(AsyncTask *t, const char *name) {
    WebField f = web_field(t->request, name);
    return async_utf8(t, f.ptr, f.len);
}
static Text async_decode(AsyncTask *t, const char *value) {
    return async_utf8(t, value, web_length(value));
}
static int async_consume(AsyncTask *t) {
    if (t->request->consumed) {
        t->error = L"Response body already consumed";
        return 0;
    }
    return t->request->consumed = 1;
}
static int async_byte(AsyncTask *t, int index) {
    if ((unsigned)index < (unsigned)t->request->used) return t->request->data[index];
    t->error = L"Response byte index out of bounds";
    return 0;
}
static int async_copy(AsyncTask *t, u16 *dest, Text value) {
    if (length(value) >= TEXT_CAP) t->error = L"Response field exceeds the text capacity";
    if (t->error) return 0;
    copy(dest, value, TEXT_CAP);
    return 1;
}
#if USE_JSON
static int async_number(AsyncTask *t, int id) {
    int number = 0;
    if (!parse_int(json_text(&t->json, id), &number)) t->error = L"Expected a signed 32-bit integer in JSON";
    return number;
}
static int async_bool(AsyncTask *t, int id) {
    int type = t->json.values[id].type;
    if (type != J_TRUE && type != J_FALSE) t->error = L"Expected a boolean in JSON";
    return type == J_TRUE;
}
static Text async_scalar(AsyncTask *t, int id) {
    if (t->json.values[id].type >= J_OBJECT) t->error = L"Select a JSON field or an array item";
    return json_text(&t->json, id);
}
#endif
