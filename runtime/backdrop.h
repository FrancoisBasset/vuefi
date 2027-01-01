#pragma once
// Copy only the affected rectangle plus a halo for the blur. Scratch space
// is borrowed from the layer store and reused by the next surface.
static void draw_backdrop(Node *n, int index, int y) {
    Style *s = &n->s;
    const Backdrop *b = s->backdrop;
    int x = n->x;
    int left = max_i(x, clip.left), top = max_i(y, clip.top);
    int right = min_i(x + n->w, clip.right), bottom = min_i(y + n->h, clip.bottom);
    if (right <= left || bottom <= top || !b->alpha) return;
    const Layer *active = layer_depth ? &layers[layer_depth - 1] : 0;
    int isolated = active && active->node == index;
    int x0 = max_i(active ? active->x : 0, left - b->blur);
    int y0 = max_i(active ? active->y : 0, top - b->blur);
    int w = min_i(active ? active->x + active->w : sys.width, right + b->blur) - x0;
    int h = min_i(active ? active->y + active->h : sys.height, bottom + b->blur) - y0;
    if (w * h > layer_space - layer_used && !grow_layers(layer_used + w * h)) {
        check(0, L"Reduce nested backdrop sizes");
        return;
    }
    u32 *copy = layer_data + layer_used;
    int inside = layer_depth > isolated;
    for (int row = 0; row < h; ++row) {
        u32 *src = isolated
                       ? layer_data + active->offset + (row + y0 - active->y) * active->w + x0 - active->x
                       : pixels + (row + y0) * sys.width + x0;
        for (int col = 0; col < w; ++col)
            copy[row * w + col] = src[col] | (inside ? 0 : 0xff000000u);
    }
    blur_surface(copy, w, h, b->blur);
    Style tone = {.brightness = b->brightness,
                  .contrast = b->contrast,
                  .invert = b->invert,
                  .gray = b->gray,
                  .saturate = b->saturate,
                  .sepia = b->sepia,
                  .hue = b->hue};
    int adjust = filtered(&tone);
    for (int j = top; j < bottom; ++j)
        for (int i = left; i < right; ++i) {
            int r = corner(s, i - x, j - y, n->w, n->h, 0);
            int a = coverage(i - x, j - y, n->w, n->h, r) * b->alpha / 1000;
            u32 pix = copy[(j - y0) * w + i - x0];
            if (inside) a = a * (pix >> 24) / 255;
            if (a) dot(i, j, adjust ? filter_rgb(&tone, pix) : pix & 0xffffff, a);
        }
}
