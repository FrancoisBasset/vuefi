#pragma once
#include "url.h"
// A flat token tree. Children are adjacent, "after" skips any entire
// subtree. No heap, recursion only during parsing and strictly depth-limited.
enum { J_NULL, J_FALSE, J_TRUE, J_NUMBER, J_STRING, J_OBJECT, J_ARRAY };
typedef struct {
    int type, at, size, after;
} JsonValue;
typedef struct {
    int pos, count;
    u16 source[131072 + 4];
    JsonValue values[8193]; // index zero is the absent value
} JsonDocument;
static void json_space(JsonDocument *d) {
    while (1) {
        int c = d->source[d->pos];
        if (c != 32 && c != 9 && c != 10 && c != 13) return;
        d->pos++;
    }
}
static int json_unit(JsonDocument *d) {
    int value = 0;
    for (int i = 0; i < 4; i++) {
        int digit = web_hex(d->source[d->pos]);
        if (digit < 0) return -1;
        d->pos++;
        value = (value << 4) | digit;
    }
    return value;
}
static int json_string(JsonDocument *d, JsonValue *v) {
    int out = ++d->pos;
    v->at = out;
    v->type = J_STRING;
    for (;;) {
        int c = d->source[d->pos++];
        if (c == '"') break;
        if (c < 32) return 0;
        if (c == '\\') {
            switch (c = d->source[d->pos++]) {
            case 'b':
                c = 8;
                break;
            case 't':
                c = 9;
                break;
            case 'n':
                c = 10;
                break;
            case 'f':
                c = 12;
                break;
            case 'r':
                c = 13;
                break;
            case '"':
            case '/':
            case '\\':
                break;
            case 'u':
                c = json_unit(d);
                // VueFI strings are NUL-terminated UTF-16.
                if (c <= 0 || (c >= 0xdc00 && c <= 0xdfff)) return 0;
                if (c >= 0xd800 && c < 0xdc00) {
                    if (d->source[d->pos++] != '\\' || d->source[d->pos++] != 'u') return 0;
                    d->source[out++] = c;
                    c = json_unit(d);
                    if (c < 0xdc00 || c > 0xdfff) return 0;
                }
                break;
            default:
                return 0;
            }
        }
        d->source[out++] = c;
    }
    v->size = out - v->at;
    d->source[out] = 0;
    return 1;
}
static int json_number(JsonDocument *d, JsonValue *v) {
    Text s = d->source;
    int i = d->pos;
    if (s[i] == '-') i++;
    if (s[i] == '0')
        i++;
    else {
        if (!web_digit(s[i])) return 0;
        while (web_digit(s[i]))
            i++;
    }
    if (s[i] == '.') {
        if (!web_digit(s[++i])) return 0;
        while (web_digit(s[i]))
            i++;
    }
    if (s[i] == 'e' || s[i] == 'E') {
        ++i;
        if (s[i] == '+' || s[i] == '-') i++;
        if (!web_digit(s[i])) return 0;
        while (web_digit(s[i]))
            i++;
    }
    v->type = J_NUMBER;
    v->size = i - d->pos;
    v->at = d->pos;
    d->pos = i;
    return 1;
}
static int json_value(JsonDocument *d, int depth) {
    if (depth > 32 || d->count + 1 >= COUNT(d->values)) return 0;
    JsonValue *v = &d->values[++d->count];
    v->size = 0;
    json_space(d);
    int c = d->source[d->pos];
    if (c == '"') {
        if (!json_string(d, v)) return 0;
    } else if (c == '{' || c == '[') {
        int end = c == '{' ? '}' : ']';
        v->type = c == '{' ? J_OBJECT : J_ARRAY;
        d->pos++;
        json_space(d);
        if (d->source[d->pos] != end) {
            for (;;) {
                if (c == '{') {
                    if (d->source[d->pos] != '"' || !json_value(d, depth + 1)) return 0;
                    json_space(d);
                    if (d->source[d->pos++] != ':') return 0;
                }
                if (!json_value(d, depth + 1)) return 0;
                v->size++;
                json_space(d);
                if (d->source[d->pos] == end) break;
                if (d->source[d->pos++] != ',') return 0;
                json_space(d);
            }
        }
        ++d->pos;
    } else if (c == 'n' || c == 'f' || c == 't') {
        const char *word = c == 'n' ? "null" : c == 'f' ? "false" : "true";
        v->type = c == 'n' ? J_NULL : c == 'f' ? J_FALSE : J_TRUE;
        while (*word)
            if (*word++ != d->source[d->pos++]) return 0;
    } else if (!json_number(d, v))
        return 0;
    v->after = d->count + 1;
    return 1;
}
static int json_parse(JsonDocument *d) {
    d->count = 0;
    d->pos = d->source[0] == 0xfeff;
    if (!json_value(d, 0)) return 0;
    json_space(d);
    if (d->source[d->pos]) return 0;
    // Number lexemes can only be terminated after their delimiters were read.
    for (int i = 1; i <= d->count; i++) {
        JsonValue *v = d->values + i;
        if (v->type == J_NUMBER) d->source[v->at + v->size] = 0;
    }
    return 1;
}
static int json_bytes(JsonDocument *d, const u8 *src, int size) {
    return net_decode(d->source, 131073, src, size) && json_parse(d);
}
static int json_from(JsonDocument *d, Text src) {
    int n = length(src);
    if (n > 131072) return 0;
    memmove(d->source, src, (n + 1) * sizeof(u16));
    return json_parse(d);
}
static Text json_text(const JsonDocument *d, int id) {
    const JsonValue *v = &d->values[id];
    switch (v->type) {
    case J_STRING:
    case J_NUMBER:
        return d->source + v->at;
    case J_TRUE:
        return L"true";
    case J_FALSE:
        return L"false";
    default:
        return L"";
    }
}
static int json_key(const JsonDocument *d, int id, Text name) {
    const JsonValue *v = &d->values[id];
    if (v->type != J_OBJECT) return 0;
    int found = 0;
    for (int i = id + 1; i < v->after; i = d->values[i + 1].after)
        if (equal(d->source + d->values[i].at, name)) found = i + 1;
    return found;
}
static int json_index(const JsonDocument *d, int id, int index) {
    const JsonValue *v = &d->values[id];
    if (v->type != J_ARRAY || (unsigned)index >= (unsigned)v->size) return 0;
    int i = id + 1;
    while (index--)
        i = d->values[i].after;
    return i;
}
static int json_truth(const JsonDocument *d, int id) {
    const JsonValue *v = d->values + id;
    if (v->type == J_STRING) return v->size > 0;
    if (v->type == J_NUMBER) {
        Text s = d->source + v->at;
        for (; *s && *s != 'e' && *s != 'E'; ++s)
            if (*s >= '1' && *s <= '9') return 1;
        return 0;
    }
    return v->type >= J_TRUE;
}
typedef struct {
    Text text;
    int quote;
} JsonPart;
static Text json_join(Text *error, const JsonPart *parts) {
    int pos = next_string;
    if (pos >= COUNT(strings)) goto overflow;
    for (; parts->text; parts++) {
        if (parts->quote) {
            if (pos >= COUNT(strings) - 1) goto overflow;
            strings[pos++] = '"';
        }
        for (Text p = parts->text; *p; p++) {
            u16 c = *p;
            if (parts->quote && c < 32) {
                if (pos >= COUNT(strings) - 6) goto overflow;
                strings[pos++] = '\\';
                strings[pos++] = 'u';
                strings[pos++] = '0';
                strings[pos++] = '0';
                strings[pos++] = '0' + (c >> 4);
                c = L"0123456789abcdef"[c & 15];
            }
            if (parts->quote && (c == '\\' || c == '"')) {
                if (pos >= COUNT(strings) - 1) goto overflow;
                strings[pos++] = '\\';
            }
            if (pos >= COUNT(strings) - 1) goto overflow;
            strings[pos++] = c;
        }
        if (parts->quote) {
            if (pos >= COUNT(strings) - 1) goto overflow;
            strings[pos++] = '"';
        }
    }
    strings[pos] = 0;
    Text value = strings + next_string;
    next_string = pos + 1;
    return value;
overflow:
    if (error)
        *error = L"JSON output exceeds the temporary text budget";
    else
        check(0, L"JSON output exceeds the temporary text budget");
    return L"";
}
