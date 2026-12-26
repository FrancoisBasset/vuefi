#pragma once
// A mask is drawn using the subject's coordinate space. Neither its color
// buffer nor its hit map may change until actual content is painted.
static Brush v_mask_start(Surface *s, u8 *storage, int mode) {
    Brush old = s->brush;
    memset(storage, 0, s->image.width * s->image.height);
    s->writing = storage;
    s->mask_mode = mode;
    s->brush = (Brush){.matrix = old.matrix,
                       .fill = {0xffffffff},
                       .font = fonts,
                       .line = 1,
                       .alpha = 1,
                       .right = s->image.width,
                       .bottom = s->image.height};
    return old;
}
static void v_mask_end(Surface *s, Brush old, u8 *output) {
    int count = s->image.width * s->image.height;
    if (old.coverage) {
        for (int i = 0; i < count; i++)
            output[i] = (u8)((old.coverage[i] * s->writing[i] + 127) / 255);
    } else if (output != s->writing)
        memcpy(output, s->writing, count);
    s->brush = old;
    s->brush.coverage = output;
    s->writing = 0;
}
static void v_clip(Surface *s, int odd, u8 *storage, int capacity) {
    if (fault) return;
    Brush *b = &s->brush;
    const Vertex *p = s->path.points;
    if (s->path.count == 5 && p[0].y == p[1].y && p[1].x == p[2].x && p[2].y == p[3].y && p[3].x == p[0].x &&
        p[0].x == p[4].x && p[0].y == p[4].y && !p[1].move && !p[2].move && !p[3].move && !p[4].move &&
        (int)p[0].x == p[0].x && (int)p[0].y == p[0].y && (int)p[2].x == p[2].x && (int)p[2].y == p[2].y) {
        b->left = max_i(b->left, min_i((int)p[0].x, (int)p[2].x));
        b->top = max_i(b->top, min_i((int)p[0].y, (int)p[2].y));
        b->right = min_i(b->right, max_i((int)p[0].x, (int)p[2].x));
        b->bottom = min_i(b->bottom, max_i((int)p[0].y, (int)p[2].y));
        return;
    }
    int layer = 0;
    if (s->depth && s->saved[s->depth - 1].coverage) layer = s->saved[s->depth - 1].clip_layer + 1;
    if (layer >= capacity) {
        check(0, L"Too many saved path clips");
        return;
    }
    int count = s->image.width * s->image.height;
    Brush old = v_mask_start(s, storage, 3);
    v_fill(s, odd, 0);
    v_mask_end(s, old, storage + (layer + 1) * count);
    s->brush.clip_layer = layer;
}
