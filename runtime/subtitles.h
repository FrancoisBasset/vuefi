#pragma once
// Each caption has at most three wrapped lines. The host resolves time
// intersections, but position depends on the video rectangle and controls.
enum { CUE_HEIGHT = 26, CUE_GUTTER = 8 };
typedef struct {
    int first, end, width;
} CaptionLine;

typedef struct {
    int x, y, w, h;
} CaptionRect;

static int cue_style(const CaptionPanel *panel, int at) {
    return panel->styles ? panel->styles[at] : 0;
}
static const Font *cue_font(int style) {
    if (style & 1)
        for (int i = 1; i < COUNT(fonts); i++)
            if (fonts[i].size == fonts->size && fonts[i].bold && !fonts[i].family) return fonts + i;
    return fonts;
}

static CaptionLine cue_line(const CaptionPanel *panel, int start, int width) {
    Text text = panel->text;
    int pos = start, used_px = 0, space = -1, previous = 0;
    while (text[pos] && text[pos] != '\n') {
        if (text[pos] == ' ') {
            space = pos;
            previous = used_px;
        }
        int next = glyph(cue_font(cue_style(panel, pos)), code_point(text + pos))->advance;
        if (pos > start && used_px + next > width) {
            if (space > start) return (CaptionLine){start, space, previous};
            break;
        }
        used_px += next;
        pos += glyph_units(text + pos);
    }
    return (CaptionLine){start, pos, used_px};
}

static void paint_caption(const CaptionPanel *panel, CaptionLine row, int x, int y, int width) {
    static const u32 colors[] = {0xffffff, 0x00ff00, 0x00ffff, 0xffff00, 0xff0000, 0x0000ff, 0xff00ff, 0};
    int ink = min_i(row.width + CUE_GUTTER * 2, width);
    x += offset(panel->align, width - ink);
    rect(x, y, ink, CUE_HEIGHT, 3, 0x151515, 0, 0);
    Node label = {.x = x, .y = y + scroll, .w = ink, .h = CUE_HEIGHT};
    label.s.size = fonts->size;
    int baseline = y + (CUE_HEIGHT + fonts->size * 73 / 100) / 2;
    int left = x + CUE_GUTTER;
    for (int i = row.first; i < row.end;) {
        int style = cue_style(panel, i), stop = i + 1;
        while (stop < row.end && cue_style(panel, stop) == style)
            stop++;
        label.font = cue_font(style);
        label.s.italic = !!(style & 2);
        label.s.decoration = !!(style & 4);
        int advance = string_width(&label, panel->text + i, stop - i);
        paint_run(&label, panel->text + i, stop - i, advance, 0, left, y, baseline, x, ink,
                  colors[(style >> 3) & 7]);
        left += advance;
        i = stop;
    }
}

static int cue_scaled(int extent, int relative) {
    return (int)(((long long)extent * relative + 5000) / 10000);
}

// Try the specified line first. Move a whole block by one row at a time
// so concurrent speakers don't cover one another or the player controls.
static int cue_place(CaptionRect *box, const CaptionRect *drawn, int count, int top, int bottom,
                     int direction) {
    int requested = clamp(box->y, top, bottom - box->h);
    for (int pass = 0; pass < 2; pass++, direction = -direction) {
        for (int pos = requested; pos >= top && pos + box->h <= bottom; pos += direction * CUE_HEIGHT) {
            int fits = 1;
            for (int i = 0; i < count; i++) {
                const CaptionRect *prior = drawn + i;
                if (box->x >= prior->x + prior->w || box->x + box->w <= prior->x) continue;
                if (pos < prior->y + prior->h && pos + box->h > prior->y) {
                    fits = 0;
                    break;
                }
            }
            if (fits) {
                box->y = pos;
                return 1;
            }
        }
    }
    return 0;
}

static void draw_cue(const Cue *cue, int x, int y, int bottom, int width) {
    if (!cue || width < 32 || bottom - y < CUE_HEIGHT + 4) return;
    bottom -= 4;
    int available = bottom - y;
    CaptionRect placed[4];
    int drawn = 0;
    // Explicit positions take precedence. Auto lines start at the bottom.
    for (int pass = 0; pass < 2; pass++)
        for (int i = 0; i < cue->count; i++) {
            const CaptionPanel *panel = cue->panels[i];
            if ((panel->snap == 0) != pass) continue;
            int w = clamp(cue_scaled(width, panel->size), 24, width);
            int left = x + clamp(cue_scaled(width, panel->position) - offset(panel->anchor, w), 0, width - w);
            CaptionLine rows[3];
            int lines = 0, widest = 0;
            Text text = panel->text;
            for (int from = 0; text[from] && lines < 3 && (lines + 1) * CUE_HEIGHT <= available;) {
                CaptionLine row = cue_line(panel, from, w - 2 * CUE_GUTTER);
                rows[lines++] = row;
                widest = max_i(widest, row.width);
                from = row.end;
                if (text[from] == '\n') from++;
                while (text[from] == ' ')
                    from++;
            }
            int ink = min_i(w, widest + 2 * CUE_GUTTER);
            int height = CUE_HEIGHT * lines;
            CaptionRect box = {left + offset(panel->align, w - ink), bottom - height, ink, height};
            int direction = -1;
            if (panel->snap == 2) {
                box.y = y + cue_scaled(available, panel->line) - offset(panel->vertical, height);
                direction = panel->line < 5000 ? 1 : -1;
            } else if (panel->snap == 1) {
                int origin = panel->line >= 0 ? y : bottom;
                box.y = origin + panel->line * CUE_HEIGHT - offset(panel->vertical, height);
                if (panel->line >= 0) direction = 1;
            }
            if (!cue_place(&box, placed, drawn, y, bottom, direction)) continue;
            placed[drawn++] = box;
            for (int j = 0; j < lines; j++)
                paint_caption(panel, rows[j], left, box.y + j * CUE_HEIGHT, w);
        }
}
