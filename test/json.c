#include <assert.h>
#include "base.h"
#include "net/json.h"
static JsonDocument doc;
static int parse(const char *text) {
    return json_bytes(&doc, (const u8 *)text, web_length(text));
}
int main(void) {
    assert(parse("{\"list\":[false, true, null, 0, -1.02e-3, \"caf\\u00e9\", "
                 "\"\\ud83d\\ude00\"],\"key\":11,\"key\":6}"));
    int items = json_key(&doc, 1, L"list");
    assert(doc.values[items].size == 7);
    assert(json_key(&doc, 1, L"unused") == 0);
    assert(json_index(&doc, items, -1) == 0 && !json_index(&doc, items, 7));
    assert(!json_truth(&doc, json_index(&doc, items, 0)));
    assert(json_truth(&doc, json_index(&doc, items, 1)));
    assert(!json_truth(&doc, json_index(&doc, items, 2)));
    assert(!json_truth(&doc, json_index(&doc, items, 3)));
    assert(json_truth(&doc, json_index(&doc, items, 4)));
    assert(equal(json_text(&doc, json_index(&doc, items, 4)), L"-1.02e-3"));
    assert(equal(json_text(&doc, json_index(&doc, items, 5)), L"caf\xe9"));
    assert(equal(json_text(&doc, json_index(&doc, items, 6)), L"\xd83d\xde00"));
    assert(equal(json_text(&doc, json_key(&doc, 1, L"key")), L"6"));
    const char *invalid[] = {"",
                             "[",
                             "{",
                             "{a:3}",
                             "[2,]",
                             "[3 4]",
                             "truex",
                             "\"unterminated",
                             "\"\\u0000\"",
                             "\"\\uDE00\"",
                             "\"\\uD800abc\"",
                             "\"\\uD800\\uD800\"",
                             "\"\\u00",
                             "\"\n\"",
                             "\"\xc0\xaf\"",
                             "-",
                             "01",
                             "1e-",
                             "1.",
                             "-1x",
                             "-.1",
                             "nul",
                             "[1] []",
                             "\"\\a\""};
    for (int i = 0; i < COUNT(invalid); i++)
        assert(!parse(invalid[i]));
    char depth[100] = {0};
    for (int i = 0; i < 40; i++) {
        depth[i] = '[';
        depth[79 - i] = ']';
    }
    assert(!parse(depth));
    static char many[18010];
    many[0] = '[';
    for (int i = 1; i < 18000; i += 2) {
        many[i] = '0';
        many[i + 1] = ',';
    }
    many[18000] = ']';
    assert(!parse(many));
    assert(parse("[{\"a\":[1,2]}, {}, false]"));
    for (int i = 0; i < 2048; i++) {
        int n = (i * 127) % 257;
        char buf[258];
        unsigned seed = i;
        for (int j = 0; j < n; j++) {
            seed = seed * 1664525u + 1013904223;
            buf[j] = (char)(seed >> 25);
        }
        buf[n] = 0;
        json_bytes(&doc, (const u8 *)buf, n);
    }
    const JsonPart p[] = {{L"{\"a\":", 0}, {L"x\n\\\"", 1}, {L"}", 0}, {0, 0}};
    Text out = json_join(0, p);
    assert(equal(out, L"{\"a\":\"x\\u000a\\\\\\\"\"}"));
    assert(json_from(&doc, out));
    assert(equal(json_text(&doc, json_key(&doc, 1, L"a")), L"x\n\\\""));
    return 0;
}
