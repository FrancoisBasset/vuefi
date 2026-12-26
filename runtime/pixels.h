#pragma once
// ImageData has its own straight RGBA bytes, independent of the canvas
// transform, clip and global opacity. A read outside the bitmap is transparent.
static u8 *v_capture(Surface *s, u8 *out, int x, int y, int w, int h) {
    int width = s->image.width, height = s->image.height;
    x = clamp(x, -w, width);
    y = clamp(y, -h, height);
    int left = max_i(0, -x), right = min_i(w, width - x);
    if (left || right != w || y < 0 || y + h > height) memset(out, 0, 4 * w * h);
    if (left < right)
        for (int j = max_i(0, -y); j < min_i(h, height - y); j++) {
            memcpy(out + 4 * (j * w + left), s->data + 4 * ((j + y) * width + x + left), 4 * (right - left));
        }
    return out;
}
static void v_put(Surface *s, const u8 *src, int w, int h, int x, int y, int dx, int dy, int dw, int dh) {
    int width = s->image.width, height = s->image.height;
    x = clamp(x, -w, width);
    y = clamp(y, -h, height);
    long long ex = (long long)dx + dw, ey = (long long)dy + dh;
    int x2 = ex < 0 ? 0 : ex > w ? w : (int)ex, y2 = ey < 0 ? 0 : ey > h ? h : (int)ey;
    dx = clamp(dx, 0, w);
    dy = clamp(dy, 0, h);
    int left = max_i(min_i(dx, x2), -x), right = min_i(max_i(dx, x2), width - x);
    int top = max_i(min_i(dy, y2), -y), bottom = min_i(max_i(dy, y2), height - y);
    if (left < right)
        for (int j = top; j < bottom; j++) {
            memcpy(s->data + 4 * ((j + y) * width + x + left), src + 4 * (j * w + left), 4 * (right - left));
        }
}
static void v_channel(u8 *data, int index, int count, int value, int op) {
    if (fault) return;
    if (index < 0 || index >= count) {
        check(0, L"Pixel channel out of bounds");
        return;
    }
    long long result = value;
    if (op == 1) result = data[index] + result;
    if (op == 2) result = data[index] - result;
    if (op == 3) result = data[index] * result;
    data[index] = result > 255 ? 255 : result < 0 ? 0 : (u8)result;
}
