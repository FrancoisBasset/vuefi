#pragma once
// String operations on the same UTF-16 BMP used by EFI text and edit buffers.
// Results belong to the current render/handler. Assignments make a copy.
static Text decimal(int value) {
    u16 buf[16];
    int_string(buf, value);
    return concat(L"", buf);
}
static int read_integer(Text value) {
    int result = 0;
    check(!*value || parse_int(value, &result), L"Expected signed integer text");
    return result;
}
static Text text_range(Text value, int start, int end, int substring) {
    int n = length(value);
    if (!substring) {
        if (start < 0) start += n;
        if (end < 0) end += n;
    }
    start = clamp(start, 0, n);
    end = clamp(end, 0, n);
    if (substring && start > end) {
        int tmp = start;
        start = end;
        end = tmp;
    }
    if (end <= start) return L"";
    if (end == n) return value + start;
    int size = end - start;
    if (next_string + size + 1 > COUNT(strings)) {
        check(0, L"Too many temporary strings");
        return L"";
    }
    u16 *s = strings + next_string;
    next_string += size + 1;
    memcpy(s, value + start, size * sizeof(u16));
    s[size] = 0;
    return s;
}
static Text text_trim(Text value) {
    int from = 0, to = length(value);
    while (from < to && value[from] <= 32)
        from++;
    while (to > from && value[to - 1] <= 32)
        to--;
    return text_range(value, from, to, 0);
}
static Text text_case(Text text, int upper) {
    int start = next_string;
    Text output = concat(text, L"");
    for (int i = start; i < next_string - 1; i++) {
        int c = strings[i];
        if (upper) {
            if ((c >= 'a' && c <= 'z') || (c >= 0xe0 && c <= 0xfe && c != 0xf7) || (c >= 0x430 && c <= 0x44f))
                c -= 32;
            else if (c == 0xff)
                c = 0x178;
            else if (c == 0x153)
                c = 0x152;
        } else {
            if ((c >= 'A' && c <= 'Z') || (c >= 0xc0 && c <= 0xde && c != 0xd7) || (c >= 0x410 && c <= 0x42f))
                c += 32;
            else if (c == 0x178)
                c = 0xff;
            else if (c == 0x152)
                c = 0x153;
        }
        strings[i] = (u16)c;
    }
    return output;
}
static int text_search(Text text, Text needle, int start, int mode) {
    int n = length(text), size = length(needle);
    int end = n - size;
    if (mode == 2)
        start = end;
    else
        start = clamp(start, 0, n);
    if (start < 0) return -1;
    if (mode == 1) end = min_i(start, end);
    for (int i = start; i <= end; i++) {
        int j = 0;
        while (j < size && text[i + j] == needle[j])
            j++;
        if (j == size) return i;
    }
    return -1;
}
enum { LIST_INTEGERS, LIST_BOOLEANS, LIST_STRINGS, LIST_LITERALS };
static Text item_text(const void *list, int type, int i, u16 *number) {
    if (type == LIST_LITERALS) return ((const Text *)list)[i];
    if (type == LIST_STRINGS) return (Text)list + i * TEXT_CAP;
    int x = ((const int *)list)[i];
    if (type == LIST_BOOLEANS) return x ? L"true" : L"false";
    int_string(number, x);
    return number;
}
static int find_in_list(const void *list, int type, int size, Text text, int target) {
    for (int i = 0; i < size; i++) {
        if (type <= LIST_BOOLEANS) {
            if (((const int *)list)[i] == target) return i;
        } else if (equal(item_text(list, type, i, 0), text))
            return i;
    }
    return -1;
}
static Text join_list(const void *list, int type, int count, Text delimiter) {
    int start = next_string;
    if (!count) return L"";
    for (int i = 0; i < count; i++) {
        u16 number[16];
        Text item = item_text(list, type, i, number);
        if (i) next_string--;
        concat(i ? delimiter : L"", item);
        if (fault) return L"";
    }
    return strings + start;
}
static int abs_number(int n) {
    return n < 0 ? (int)(0u - (u32)n) : n;
}
