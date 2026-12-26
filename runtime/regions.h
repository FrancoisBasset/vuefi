#pragma once
// Image map coordinates are in original image pixels. Reproject on every
// layout pass. Use the original shape again for precise pointer hit tests.
static void size_regions(int i) {
    Node *img = nodes + i;
    int w = max_i(0, img->w - pad_x(&img->s) - border_x(&img->s)),
        h = max_i(0, img->h - pad_y(&img->s) - border_y(&img->s));
    Fit fit = fit_image(img->s.fit, w, h, img->image->width, img->image->height);
    int iw = img->image->width, ih = img->image->height;
    CHILDREN(i, c) {
        Node *a = nodes + c;
        const int *p = a->region;
        if (!p) continue;
        int x = 0, y = 0, r = iw, b = ih;
        if (*p == 3) {
            x = p[1] - p[3];
            y = p[2] - p[3];
            r = p[1] + p[3];
            b = p[2] + p[3];
        } else if (*p) {
            r = x = p[1];
            b = y = p[2];
            for (int j = 3; j <= *p; j += 2) {
                x = min_i(x, p[j]);
                r = max_i(r, p[j]);
                y = min_i(y, p[j + 1]);
                b = max_i(b, p[j + 1]);
            }
        }
        x = clamp(fit.x + (int)((long long)clamp(x, 0, iw) * fit.w / iw), 0, w);
        y = clamp(fit.y + (int)((long long)clamp(y, 0, ih) * fit.h / ih), 0, h);
        a->fx = border_at(&img->s, 3) + x;
        a->fy = border_at(&img->s, 0) + y;
        a->w = clamp(fit.x + (int)((long long)clamp(r, 0, iw) * fit.w / iw), x, w) - x;
        a->h = clamp(fit.y + (int)((long long)clamp(b, 0, ih) * fit.h / ih), y, h) - y;
    }
}
static int inside_region(Node *a, int sx, int sy) {
    const int *p = a->region;
    if (!p || *p == 0) return 1;
    Node *img = nodes + a->parent;
    int px = img->s.px + border_at(&img->s, 3), py = img->s.py + border_at(&img->s, 0);
    Fit fit = fit_image(img->s.fit, img->w - pad_x(&img->s) - border_x(&img->s),
                        img->h - pad_y(&img->s) - border_y(&img->s), img->image->width, img->image->height);
    int x = (int)((long long)(sx - img->x - px - fit.x) * img->image->width / max_i(1, fit.w));
    int y = (int)((long long)(sy - img->y - py - fit.y) * img->image->height / max_i(1, fit.h));
#if USE_VECTOR
    if (img->mask) {
        if (x < 0 || y < 0 || x >= img->image->width || y >= img->image->height) return 0;
        return img->mask[y * img->image->width + x] == (int)(a - nodes) + 1;
    }
#endif
    if (*p == 4) return 1;
    if (*p == 3) {
        int dx = x - p[1], dy = y - p[2];
        return dx * dx + dy * dy <= p[3] * p[3];
    }
    int inside = 0;
    for (int j = 1, k = *p - 1; j < *p; k = j, j += 2) {
        if ((p[j + 1] > y) != (p[k + 1] > y) &&
            x < p[j] + (y - p[j + 1]) * (p[k] - p[j]) / (p[k + 1] - p[j + 1]))
            inside = !inside;
    }
    return inside;
}
