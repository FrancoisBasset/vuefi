#pragma once
#if USE_DATASET
// Preserve value snapshots when a handler rebuilds its prefix of the tree.
// Bound the per-frame store independently from text shown on screen.
typedef struct {
    u64 key;
    int name, offset;
} DataField;
static DataField data_fields[MAX_NODES * 4];
static u16 data_text[4096 + MAX_NODES * 16];
static int data_count, data_used;
static void data_begin(void) {
    data_count = data_used = 0;
}
static void data_write(u64 key, int name, Text value) {
    int len = length(value);
    if (data_count >= COUNT(data_fields) || data_used + len + 1 > COUNT(data_text)) {
        check(0, L"Too many data attributes or values");
        return;
    }
    data_fields[data_count++] = (DataField){key, name, data_used};
    for (int i = 0; i < len; i++)
        data_text[data_used++] = value[i];
    data_text[data_used++] = 0;
}
static Text data_read(u64 key, int name) {
    for (int i = data_count - 1; i >= 0; i--)
        if (data_fields[i].key == key && data_fields[i].name == name)
            return data_text + data_fields[i].offset;
    return L"";
}
#endif
