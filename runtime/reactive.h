#pragma once
// Lists are inline storage with no pointers. Copy whole entries in the
// direction that leaves unread items intact, including large string records.
static void change_list(void *data, int stride, int *size, int capacity, int start, int remove,
                        const void *insert, int add) {
    int n = *size;
    start = start < 0 ? max_i(0, n + start) : min_i(n, start);
    remove = clamp(remove, 0, n - start);
    int delta = add - remove;
    if (fault) return;
    if (n + delta > capacity) {
        check(0, L"Reactive list is full");
        return;
    }
    u8 *list = data;
    if (delta > 0) {
        for (int i = n - 1; i >= start + remove; i--)
            memcpy(list + (i + delta) * stride, list + i * stride, stride);
    } else if (delta < 0) {
        for (int i = start + remove; i < n; i++)
            memcpy(list + (i + delta) * stride, list + i * stride, stride);
    }
    if (add) memcpy(list + start * stride, insert, add * stride);
    if (delta < 0) memset(list + (n + delta) * stride, 0, -delta * stride);
    *size = n + delta;
}
static void reverse_list(void *items, int stride, int n) {
    u8 *data = items;
    for (int i = 0; i < n / 2; i++)
        for (int j = 0; j < stride; j++) {
            int a = i * stride + j, b = (n - i - 1) * stride + j;
            u8 temp = data[a];
            data[a] = data[b];
            data[b] = temp;
        }
}
static int same_storage(const void *a, const void *b, int n) {
    const u8 *x = a, *y = b;
    for (int i = 0; i < n; i++)
        if (x[i] != y[i]) return 0;
    return 1;
}
static void observe(u8 *flag) {
    *flag = 1;
}
#if USE_LOOPS
// A single budget for nested loops prevents an erroneous condition from
// freezing the firmware. Reset once per dispatch, never inside a handler.
static int loop_budget;
static void loop_reset(void) {
    loop_budget = 65536;
}
static int loop_step(void) {
    if (loop_budget > 0) {
        --loop_budget;
        return 1;
    }
    check(0, L"Loop exceeds 65536 steps");
    return 0;
}
#else
static void loop_reset(void) {}
#endif
