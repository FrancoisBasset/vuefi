#pragma once
// Numeric panels edit a private draft. A date-time is committed atomically
// after its time panel, so Escape leaves the previous date and time intact.
static int numeric_popup(void) {
    return popup.type == POP_CLOCK || popup.type == POP_RGB;
}
static int channel_max(int at) {
    return popup.type == POP_RGB ? 255 : at ? 59 : 23;
}
static void spin_channel(int delta) {
    int size = channel_max(popup.at) + 1;
    popup.value[popup.at] = (popup.value[popup.at] + delta + size) % size;
}
static void open_mixer(Node *n) {
    int rgb = max_i(0, parse_color(n->field.text));
    popup.type = POP_RGB;
    popup.total = 3;
    popup.at = 0;
    for (int i = 0; i < 3; i++)
        popup.value[i] = (rgb >> (16 - i * 8)) & 255;
}
static int mixed_rgb(void) {
    return popup.value[0] * 65536 + popup.value[1] * 256 + popup.value[2];
}
static void open_clock(Node *n) {
    Text text = n->field.text;
    if (n->field.type == FIELD_DATETIME_LOCAL) text = length(text) > 11 ? text + 11 : L"";
    if (!time_valid(text)) text = L"00:00";
    popup.type = POP_CLOCK;
    popup.total = length(text) == 8 ? 3 : 2;
    popup.at = 0;
    for (int i = 0; i < popup.total; i++)
        popup.value[i] = decimal_at(text, i * 3, 2);
}
static void date_pair(u16 *to, int value);
static void write_clock(u16 *out) {
    for (int i = 0; i < popup.total; i++) {
        if (i) out[i * 3 - 1] = ':';
        date_pair(out + i * 3, popup.value[i]);
    }
    out[popup.total * 3 - 1] = 0;
}
static int weeks(int year) {
    int y = year - 1, d = (y + y / 4 - y / 100 + y / 400) % 7;
    return 52 + (d == 3 || (d == 2 && leap_year(year)));
}
static void draw_channels(int x, int y, int w) {
    const Text rgb[] = {L"R", L"G", L"B"}, time[] = {L"H", L"M", L"S"};
    for (int i = 0; i < popup.total; i++) {
        int cy = y + 24 + i * 40;
        u16 number[16];
        int_string(number, popup.value[i]);
        int chosen = popup.at == i, channel = channel_max(i);
        rect(x + 4, cy - 18, w - 8, 36, 3, chosen ? 0xe5edfc : 0xf5f5f5, 0, 0);
        overlay_text(popup.type == POP_RGB ? rgb[i] : time[i], x + 10, cy - 11, 19, 24, 0x151515);
        overlay_text(number, x + w - 42, cy - 11, 38, 24, 0x151515);
        int width = max_i(1, w - 94);
        for (int j = 0; j < width; j++) {
            int v = j * channel / max_i(1, width - 1);
            u32 ink = v <= popup.value[i] ? 0x195bc0 : 0xcacdd1;
            if (popup.type == POP_RGB) {
                int shift = 16 - i * 8;
                ink = (mixed_rgb() & ~(255 << shift)) | (v << shift);
            }
            rect(x + 36 + j, cy - 5, 1, 11, 0, ink, 0, 0);
        }
        int handle = x + 36 + (width - 1) * popup.value[i] / channel;
        rect(handle - 4, cy - 11, 9, 22, 3, 0xffffff, 2, chosen ? 0x183f81 : 0x424242);
    }
    int bottom = y + popup.total * 40 + 7;
    u16 preview[16];
    if (popup.type == POP_RGB)
        color_text(mixed_rgb(), preview);
    else
        write_clock(preview);
    overlay_text(preview, x + 10, bottom + 4, w - 100, 24, 0x111111);
    if (popup.type == POP_RGB) rect(x + w - 120, bottom + 4, 30, 22, 4, mixed_rgb(), 1, 0x777777);
    rect(x + w - 78, bottom, 70, 30, 4, 0x195bc0, 0, 0);
    overlay_text(L"Apply", x + w - 66, bottom + 4, 60, 24, 0xffffff);
}
static int channel_key(int key) {
    if (key == KEY_UP || key == KEY_DOWN)
        popup.at = (popup.at + popup.total + (key == KEY_UP ? -1 : 1)) % popup.total;
    else if (key == KEY_LEFT || key == KEY_RIGHT)
        spin_channel(key == KEY_LEFT ? -1 : 1);
    else if (key == KEY_PAGE_UP || key == KEY_PAGE_DOWN)
        spin_channel(key == KEY_PAGE_DOWN ? -10 : 10);
    else if (key == KEY_HOME || key == KEY_END)
        popup.value[popup.at] = key == KEY_HOME ? 0 : channel_max(popup.at);
    return 1;
}
static int channel_pointer(int x, int y, int pressed) {
    if (!pressed) return 0;
    x -= popup.x;
    y -= popup.y;
    if (y >= popup.total * 40 + 5) return pressed == 1 && x >= popup.w - 78;
    int index = clamp((y - 4) / 40, 0, popup.total - 1);
    popup.at = index;
    int width = max_i(1, popup.w - 95), hi = channel_max(index);
    popup.value[index] = (clamp(x - 36, 0, width) * hi + width / 2) / width;
    return 0;
}
