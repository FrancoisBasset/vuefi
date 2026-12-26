#pragma once
#if USE_MEDIA
// Video, audio controls and subtitles are painted through the same GOP
// primitives as the application. No per-frame allocations.
static void media_bind(Node *n, Player *p, const Clip *clip, int video, const Image *poster, const Cue *cues,
                       int controls, int autoplay, int loop, int muted, int volume, int rate, int seconds,
                       int mask) {
    int fresh = p->clip != clip;
    if (fresh) {
        if (fullscreen == p) fullscreen = 0;
        *p = (Player){.clip = clip,
                      .duration = clip->duration,
                      .video = video,
                      .poster = poster,
                      .cues = cues,
                      .loop = !!loop,
                      .muted = !!muted,
                      .volume = clamp(volume, 0, 100),
                      .rate = clamp(rate, 25, 400),
                      .ms = min_i(clip->duration, clamp(seconds, 0, 241) * 1000),
                      .autoplay = autoplay};
        if (p->ms) p->started = 1;
        p->bounds = (Image){video ? clip->width : 320, video ? clip->height : 36, 0};
        ++audio_revision;
        media_event(p, EV_LOADEDMETADATA);
        if (autoplay) media_command(p, MEDIA_PLAY, 0);
    }
    int values[] = {loop, muted, volume, rate, seconds};
    int cmds[] = {MEDIA_LOOP, MEDIA_MUTE, MEDIA_VOLUME, MEDIA_RATE, MEDIA_SEEK};
    for (int i = 0; i < 5; i++) {
        if (!fresh && (mask & (1 << i)) && values[i] != p->bound[i]) media_command(p, cmds[i], values[i]);
        p->bound[i] = values[i];
    }
    p->visible = 1;
    p->node = count - 1;
    p->controls = controls;
    if (!p->error && clip->samples && !sys.audio) {
        p->error = 1;
        media_event(p, EV_ERROR);
    }
    if (sys.audio) p->error = 0;
    n->player = p;
    n->interactive = controls || p->fullscreen;
    n->image = &p->bounds;
    if (!video && !controls) {
        p->bounds.height = 0;
        p->bounds.width = 1;
    } else if (!video) {
        p->bounds.height = 36;
        p->bounds.width = 320;
        if (!n->s.height) n->s.height = 36;
    }
}
static u16 video_frame[480 * 270];
static int read_frame(const Clip *clip, int frame) {
    const u8 *ptr = clip->data + clip->offsets[frame], *end = clip->data + clip->bytes;
    int total = clip->width * clip->height, i = 0;
    if (total > COUNT(video_frame)) return 0;
    while (i < total) {
        if (end - ptr < 4) return 0;
        u32 code = ptr[0] | (ptr[1] << 8);
        ptr += 2;
        int n = (int)(code & 32767);
        if (!n || n > total - i) return 0;
        if (code & 0x8000) {
            u16 color = (u16)(ptr[0] | (ptr[1] << 8));
            ptr += 2;
            for (int j = 0; j < n; ++j)
                video_frame[i++] = color;
        } else {
            if (end - ptr < 2 * n) return 0;
            memcpy(video_frame + i, ptr, 2 * n);
            ptr += 2 * n;
            i += n;
        }
    }
    return 1;
}
static void video_pixels(Node *n, int x, int y, int w, int h, int radius) {
    Player *p = n->player;
    const Clip *clip = p->clip;
    int frame = min_i(clip->frames - 1, p->ms * clip->fps / 1000);
    if (frame < 0 || !read_frame(clip, frame)) {
        check(0, L"Invalid video frame");
        return;
    }
    int iw = clip->width, ih = clip->height;
    Fit fit = fit_image(n->s.fit, w, h, iw, ih);
    int dw = fit.w, dh = fit.h, left = fit.x, top = fit.y;
    rect(x, y, w, h, radius, 0, 0, 0);
    for (int j = max_i(max_i(0, top), -y); j < min_i(min_i(h, top + dh), sys.height - y); ++j) {
        int row = (j - top) * ih / dh * iw;
        for (int i = max_i(max_i(0, left), -x); i < min_i(min_i(w, left + dw), sys.width - x); ++i) {
            u32 c = video_frame[row + (i - left) * iw / dw];
            u32 r = c >> 11, g = (c >> 5) & 63, b = c & 31;
            u32 rgb = ((r << 3 | r >> 2) << 16) | ((g << 2 | g >> 4) << 8) | (b << 3 | b >> 2);
            dot(x + i, y + j, rgb, coverage(i, j, w, h, radius));
        }
    }
}
static void player_caption(Text text, int x, int y, int width) {
    Node label = {.font = fonts, .x = x, .y = y + scroll, .w = width, .h = 26, .start = used};
    label.s.size = fonts->size;
    label.s.color = 0xffffff;
    label.s.text_align = CENTER;
    int length_text = length(text);
    if (used + length_text + 1 >= COUNT(pool)) return;
    copy(pool + used, text, length_text + 1);
    int w = min_i(width, string_width(&label, text, length_text) + 16);
    rect(x + (width - w) / 2, y, w, 26, 3, 0x151515, 0, 0);
    draw_text(&label, 0);
}
typedef struct {
    int x, y, w, h, track, end, volume, full;
} Bar;
static Bar media_bar(Player *p, int x, int y, int w, int h) {
    int size = min_i(36, h);
    int full = p->video && w >= 128 ? 32 : 0;
    int sound = p->clip->samples && w - full >= 160 ? (w - full >= 245 ? 92 : 32) : 0;
    return (Bar){x,     y + h - size, w, size, x + (w >= 160 ? 66 : 34), x + w - full - sound - 8,
                 sound, x + w - full};
}
static void draw_controls(Player *p, Bar bar) {
    int x = bar.x, y = bar.y, w = bar.w, h = bar.h, cy = y + h / 2;
    if (h < 18 || w < 32) return;
    const u32 white = 0xf5f5f5, gray = 0x8c8c8c;
    rect(x, y, w, h, 0, 0x242424, 0, 0);
    if (p->playing) {
        rect(x + 10, cy - 7, 4, 14, 0, white, 0, 0);
        rect(x + 18, cy - 7, 4, 14, 0, white, 0, 0);
    } else {
        for (int i = -7; i <= 7; i++)
            rect(x + 11, cy + i, 13 - 2 * (i < 0 ? -i : i), 1, 0, white, 0, 0);
    }
    if (w >= 160) rect(x + 42, cy - 6, 12, 12, 1, white, 0, 0);
    int track = bar.end - bar.track;
    if (track > 4) {
        int played = (int)((u64)track * p->ms / p->duration);
        rect(bar.track, cy - 2, track, 4, 2, gray, 0, 0);
        rect(bar.track, cy - 2, played, 4, 2, white, 0, 0);
        rect(bar.track + played - 4, cy - 4, 8, 8, 4, white, 0, 0);
    }
    if (bar.volume) {
        int vx = bar.end + 16;
        rect(vx, cy - 3, 5, 7, 0, white, 0, 0);
        for (int i = 0; i < 6; i++)
            rect(vx + 4 + i, cy - 3 - i, 1, 7 + i * 2, 0, white, 0, 0);
        if (p->muted || !p->volume || p->error) {
            for (int j = 0; j < 7; j++) {
                u32 ink = p->error ? 0xff917e : white;
                dot(vx + 13 + j, cy - 3 + j, ink, 255);
                dot(vx + 13 + j, cy + 3 - j, ink, 255);
            }
        } else {
            rect(vx + 13, cy - 3, 2, 7, 1, white, 0, 0);
            rect(vx + 17, cy - 5, 2, 11, 1, white, 0, 0);
        }
        if (bar.volume > 32) {
            rect(vx + 28, cy - 2, 48, 4, 2, gray, 0, 0);
            rect(vx + 28, cy - 2, p->volume * 48 / 100, 4, 2, white, 0, 0);
        }
    }
    if (bar.full < x + w) {
        rect(bar.full + 7, cy - 7, 17, 14, 1, TRANSPARENT, 2, white);
        if (p->fullscreen) rect(bar.full + 11, cy - 4, 9, 8, 0, white, 0, 0);
    }
}
static void draw_media(Node *n) {
    Player *p = n->player;
    int px = n->s.px + n->s.border, py = n->s.py + n->s.border;
    int x = n->x + px, y = n->y - scroll + py, w = n->w - pad_x(&n->s) - 2 * n->s.border,
        h = n->h - pad_y(&n->s) - 2 * n->s.border;
    if (w <= 0 || h <= 0) return;
    Bar bar = media_bar(p, x, y, w, h);
    if (p->video) {
        if (p->poster && !p->started) {
            Node poster = *n;
            poster.image = p->poster;
            draw_picture(&poster);
        } else
            video_pixels(n, x, y, w, h, clamp(n->s.radius - min_i(px, py), 0, min_i(w, h) / 2));
        if (p->cues && p->started && h >= 64) {
            for (const Cue *c = p->cues; c->text; c++)
                if (p->ms >= c->start && p->ms < c->end) {
                    player_caption(c->text, x, (p->controls ? bar.y : y + h) - 30, w);
                    break;
                }
        }
    }
    if (p->controls) draw_controls(p, bar);
}
static Node media_full(void) {
    return (Node){.player = fullscreen, .s.fit = 1, .y = scroll, .w = sys.width, .h = sys.height};
}
static void media_click(Node *node, int x, int y) {
    Node full = media_full();
    Node *n = fullscreen ? &full : node;
    Player *p = n->player;
    int px = n->s.px + n->s.border, py = n->s.py + n->s.border;
    Bar bar = media_bar(p, n->x + px, n->y - scroll + py, n->w - pad_x(&n->s) - 2 * n->s.border,
                        n->h - pad_y(&n->s) - 2 * n->s.border);
    if (!p->controls || y < bar.y || x < bar.x + 32)
        media_command(p, MEDIA_TOGGLE, 0);
    else if (x >= bar.full && bar.full < bar.x + bar.w)
        media_command(p, p->fullscreen ? MEDIA_INLINE : MEDIA_FULL, 0);
    else if (x < bar.track)
        media_command(p, MEDIA_STOP, 0);
    else if (x <= bar.end + 6 && bar.end > bar.track)
        media_command(
            p, MEDIA_SEEK_MS,
            (int)((u64)clamp(x - bar.track, 0, bar.end - bar.track) * p->duration / (bar.end - bar.track)));
    else if (bar.volume > 32 && x >= bar.end + 40)
        media_command(p, MEDIA_VOLUME, (x - bar.end - 44) * 100 / 48);
    else if (bar.volume)
        media_command(p, MEDIA_MUTE, !p->muted);
}
static int media_key(Player *p, int key) {
    switch (key) {
    case KEY_ENTER:
    case KEY_SPACE:
        media_command(p, MEDIA_TOGGLE, 0);
        break;
    case KEY_LEFT:
    case KEY_RIGHT:
        media_command(p, MEDIA_SEEK_MS, p->ms + (key == KEY_LEFT ? -1 : 1) * min_i(p->duration / 10, 5000));
        break;
    case KEY_UP:
    case KEY_DOWN:
        media_command(p, MEDIA_VOLUME, p->volume + (key == KEY_UP ? 5 : -5));
        break;
    case 'm':
    case 'M':
        media_command(p, MEDIA_MUTE, !p->muted);
        break;
    case 's':
    case 'S':
        media_command(p, MEDIA_STOP, 0);
        break;
    case 'f':
    case 'F':
        media_command(p, p->fullscreen ? MEDIA_INLINE : MEDIA_FULL, 0);
        break;
    default:
        return p->fullscreen;
    }
    return 1;
}
#endif
