#pragma once
#if USE_MEDIA
// Video, audio controls and subtitles are painted through the same GOP
// primitives as the application. No per-frame allocations.
static Player *cached_player;
static u32 cached_offset;
// All inputs are resolved while evaluating the row. They remain valid
// until the end of this render pass, including temporary path strings.
typedef struct {
    Node *node;
    const Clip *clip;
    Text file;
    int video;
    const Image *poster;
    const CaptionList *tracks;
    int controls, autoplay, loop, muted, volume, rate, seconds, track, balance, mask;
    u32 listeners;
} MediaBinding;
static void media_bind(Player *p, MediaBinding b) {
    Node *n = b.node;
    const Clip *clip = b.clip;
    int video = b.video, controls = b.controls, mask = b.mask;
    int loop = b.loop, muted = b.muted, volume = b.volume, rate = b.rate;
    int seconds = b.seconds, track = b.track, balance = b.balance;
#if USE_CAPTIONS
    const CaptionList *tracks = b.tracks;
#endif
#if USE_STREAM
    Text path = clip ? clip->path : b.file;
    if (path && length(path) >= TEXT_CAP) path = L"?";
    int fresh = !p->clip || p->reload || p->source != clip || (!clip && !equal(p->file, path ? path : L""));
#else
    int fresh = p->clip != clip;
#endif
    if (fresh) {
        if (cached_player == p) cached_player = 0;
        if (fullscreen == p) fullscreen = 0;
#if USE_STREAM
        stream_close(p);
        *p = (Player){.source = clip};
        if (!clip || path) clip = stream_open(p, path, video);
#else
        *p = (Player){0};
#endif
        p->clip = clip;
        p->duration = clip->duration;
        p->video = video;
        p->poster = b.poster;
#if USE_CAPTIONS
        p->tracks = tracks;
        p->track = caption_index(p, tracks && !(mask & 32) ? tracks->initial : track);
#endif
        p->loop = !!loop;
        p->muted = !!muted;
        p->volume = clamp(volume, 0, 100);
        p->balance = clamp(balance, -100, 100);
        p->rate = clamp(rate, 25, 400);
        p->period = media_period(p);
        media_position(p, clamp(seconds, 0, 241) * 1000);
        p->autoplay = b.autoplay;
        if (p->ms) p->started = 1;
        p->bounds = (Image){video ? clip->width : 320, video ? clip->height : 36, 0};
        ++audio_revision;
        if (p->duration) media_event(p, EV_LOADEDMETADATA);
        if (b.autoplay) media_command(p, MEDIA_PLAY, 0);
#if USE_CAPTIONS
        caption_update(p);
#endif
    }
    clip = p->clip;
    int values[] = {loop, muted, volume, rate, seconds, track, balance};
    int cmds[] = {MEDIA_LOOP, MEDIA_MUTE, MEDIA_VOLUME, MEDIA_RATE, MEDIA_SEEK, MEDIA_TRACK, MEDIA_BALANCE};
    for (int i = 0; i < COUNT(values); i++) {
        if (!fresh && (mask & (1 << i)) && values[i] != p->bound[i]) media_command(p, cmds[i], values[i]);
        p->bound[i] = values[i];
    }
    p->visible = 1;
    p->node = (int)(n - nodes);
    p->controls = controls;
    if (!p->error && clip->samples && !sys.audio) {
        p->error = 1;
        media_event(p, EV_ERROR);
    }
    if (sys.audio && p->error == NO_AUDIO) p->error = 0;
    p->pending &= b.listeners;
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
#if REPEATED_PLAYERS
#include "playlist.h"
#endif
#if USE_VIDEO
static u16 video_frame[VIDEO_CAPACITY];
#include "frames.h"
#if USE_MJPEG
#include "mjpeg.h"
#endif
static int read_frame(Player *p, int frame) {
    const Clip *clip = p->clip;
    int total = clip->width * clip->height;
    if (total > COUNT(video_frame)) return 0;
    // Keep only directory indices. Normal playback applies one patch
    // directly to the cached pixels. A seek or a second visible player
    // may require a key frame and up to VFM_MAX_PATCHES patches.
    int path[VFM_MAX_PATCHES + 1], depth = 0;
    for (;;) {
        u32 entry = clip->offsets[frame];
        if (cached_player == p && cached_offset == entry) break;
        if (depth >= COUNT(path)) return 0;
        path[depth++] = frame;
        if (!(entry & 1)) break;
        while (frame >= 0 && clip->offsets[frame] == entry)
            frame--;
        if (frame < 0) return 0;
    }
    while (depth) {
        int index = path[--depth], next = index + 1;
        u32 entry = clip->offsets[index], start = entry & ~1u;
        while (next < clip->frames && clip->offsets[next] == entry)
            next++;
        u32 length = (next < clip->frames ? (clip->offsets[next] & ~1u) : clip->bytes) - start;
        cached_player = 0;
        const u8 *ptr;
#if USE_STREAM
        if (p->stream) {
#if USE_FILE_VIDEO
            if (p->stream->avi) length = p->stream->avi->sizes[index];
#endif
            ptr = stream_frame(p->stream, start, length);
            if (!ptr) return 0;
        } else
#endif
            ptr = clip->data + start;
#if USE_MJPEG
        if (clip->encoding == VFM_JPEG) {
            if (!jpeg_frame(video_frame, clip->width, clip->height, ptr, length)) return 0;
        } else
#endif
        {
            int mode = clip->encoding == VFM_PLAIN ? FRAME_PLAIN
                       : (entry & 1)               ? FRAME_TEMPORAL
                                                   : FRAME_SPATIAL;
            if (!frame_decode(video_frame, total, ptr, length, mode)) return 0;
        }
        cached_player = p;
        cached_offset = entry;
    }
    return 1;
}
static int current_frame(Player *p) {
    if (!p->clip || !p->video || p->error > NO_AUDIO || !p->clip->frames) return 0;
    int frame = media_frame(p);
    if (frame < 0 || !read_frame(p, frame)) {
#if USE_STREAM
        if (p->stream) {
            stream_error(p, READ_FAILED);
            return 0;
        }
#endif
        check(0, L"Invalid video frame");
        return 0;
    }
    return 1;
}
static u32 rgb565(u32 c) {
    u32 r = c >> 11, g = (c >> 5) & 63, b = c & 31;
    return ((r << 3 | r >> 2) << 16) | ((g << 2 | g >> 4) << 8) | (b << 3 | b >> 2);
}
// Only linked if a Canvas draws a video. The converted pixels live until
// the next draw call. Controls and captions are not part of a frame.
static const Image *video_snapshot(Player *p) {
    static u8 rgba[4 * COUNT(video_frame)];
    static Image image;
    if (!current_frame(p)) {
        image = (Image){0};
        return &image;
    }
    int w = p->clip->width, h = p->clip->height;
    for (int i = 0; i < w * h; i++) {
        u32 rgb = rgb565(video_frame[i]);
        rgba[4 * i] = (u8)(rgb >> 16);
        rgba[4 * i + 1] = (u8)(rgb >> 8);
        rgba[4 * i + 2] = (u8)rgb;
        rgba[4 * i + 3] = 255;
    }
    image = (Image){w, h, rgba};
    return &image;
}
static void video_pixels(Node *n, int x, int y, int w, int h, int inset) {
    Player *p = n->player;
    if (!current_frame(p)) return;
    int iw = p->clip->width, ih = p->clip->height;
    Fit fit = fit_image(&n->s, 0, w, h, iw, ih);
    int left = max_i(max_i(0, fit.x), clip.left - x), right = min_i(min_i(w, fit.x + fit.w), clip.right - x);
    int top = max_i(max_i(0, fit.y), clip.top - y), bottom = min_i(min_i(h, fit.y + fit.h), clip.bottom - y);
    int curved = rounded(&n->s, w, h, inset);
    int flat = !curved && clip.alpha == 255;
    u32 opaque = 0;
#if USE_COMPOSITE
    if (layer_depth) opaque = 0xff000000u;
#endif
    // Letterbox or composite only when needed. A fully opaque film can
    // overwrite the destination without a second full-area fill.
    if (!flat || fit.w < w || fit.h < h) {
        if (!curved)
            rect(x, y, w, h, 0, 0, 0, 0);
        else
            for (int j = max_i(0, clip.top - y); j < min_i(h, clip.bottom - y); j++)
                for (int i = max_i(0, clip.left - x); i < min_i(w, clip.right - x); i++)
                    dot(x + i, y + j, 0, coverage(i, j, w, h, corner(&n->s, i, j, w, h, inset)));
    }
    if (left >= right || top >= bottom) return;
    // The clipped span fits even when cover scales beyond the screen.
    static u16 columns[8192];
    for (int i = left; i < right; i++)
        columns[i - left] = (u16)((long long)(i - fit.x) * iw / fit.w);
    int last = -1;
    for (int j = top; j < bottom; j++) {
        int row = (int)((long long)(j - fit.y) * ih / fit.h) * iw;
        u32 *out = pixels + (y + j) * sys.width + (x + left);
        if (flat && row == last) {
            copy_pixels(out, out - sys.width, right - left);
            continue;
        }
        last = row;
        if (flat) {
            for (int i = 0; i < right - left; i++)
                out[i] = opaque | rgb565(video_frame[row + columns[i]]);
        } else {
            for (int i = left; i < right; i++) {
                u32 rgb = rgb565(video_frame[row + columns[i - left]]);
                dot(x + i, y + j, rgb, coverage(i, j, w, h, corner(&n->s, i, j, w, h, inset)));
            }
        }
    }
}
#endif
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
#if USE_CAPTIONS
static void draw_cue(const Cue *cue, int x, int y, int bottom, int width) {
    if (!cue || width < 32) return;
    Node label = {.font = fonts};
    label.s.size = fonts->size;
    int rows = min_i(3, (bottom - y - 4) / 26);
    Text text = cue->text, lines[3];
    int lengths[3], used_rows = 0;
    while (*text && used_rows < rows) {
        int n = next_line(&label, text, width - 16);
        lines[used_rows] = text;
        lengths[used_rows++] = n;
        text += n;
        if (*text == '\n') text++;
        while (*text == ' ')
            text++;
    }
    for (int i = 0; i < used_rows; i++) {
        u16 line[161];
        int n = min_i(COUNT(line) - 1, lengths[i]);
        for (int j = 0; j < n; j++)
            line[j] = lines[i][j];
        line[n] = 0;
        player_caption(line, x, bottom - 4 - 26 * (used_rows - i), width);
    }
}
#endif
typedef struct {
    int x, y, w, h, track, end, volume, full, clock, cc;
} Bar;
static Bar media_bar(Player *p, int x, int y, int w, int h) {
    int size = min_i(36, h);
    int full = p->video && w >= 128 ? 32 : 0;
    int cc = p->tracks && w >= 320 ? 32 : 0;
    int sound = p->clip->samples && w - full - cc >= 160 ? (w - full - cc >= 245 ? 92 : 32) : 0;
    int clock = w >= 380 && h >= 28 ? 116 : 0;
    return (Bar){x,
                 y + h - size,
                 w,
                 size,
                 x + (w >= 160 ? 66 : 34) + clock,
                 x + w - full - cc - sound - 8,
                 sound,
                 x + w - full,
                 clock,
                 x + w - full - cc};
}
static void format_seconds(u16 *to, int seconds) {
    to[0] = '0' + seconds / 60;
    to[2] = '0' + seconds % 60 / 10;
    to[3] = '0' + seconds % 10;
}
static void draw_controls(Player *p, Bar bar, u32 accent) {
    int x = bar.x, y = bar.y, w = bar.w, h = bar.h, cy = y + h / 2;
    if (h < 18 || w < 32) return;
    const u32 white = 0xf5f5f5, gray = 0x8c8c8c;
    if (accent == TRANSPARENT) accent = white;
    rect(x, y, w, h, 0, 0x242424, 0, 0);
    if (p->playing) {
        rect(x + 10, cy - 7, 4, 14, 0, white, 0, 0);
        rect(x + 18, cy - 7, 4, 14, 0, white, 0, 0);
    } else {
        for (int i = -7; i <= 7; i++)
            rect(x + 11, cy + i, 13 - 2 * (i < 0 ? -i : i), 1, 0, white, 0, 0);
    }
    if (w >= 160) rect(x + 42, cy - 6, 12, 12, 1, white, 0, 0);
    if (bar.clock) {
        u16 stamp[] = L"0:00 / 0:00";
        format_seconds(stamp, p->ms / 1000);
        format_seconds(stamp + 7, (p->duration + 999) / 1000);
        if (used + COUNT(stamp) < COUNT(pool)) {
            Node label = {.font = fonts, .x = x + 56, .y = y + scroll, .w = bar.clock, .h = h, .start = used};
            label.s.size = fonts->size;
            label.s.color = white;
            label.s.text_align = CENTER;
            copy(pool + used, stamp, COUNT(stamp));
            draw_text(&label, 0);
        }
    }
    int track = bar.end - bar.track;
    if (track > 4) {
        int played = (int)((u64)track * p->ms / p->duration);
        rect(bar.track, cy - 2, track, 4, 2, gray, 0, 0);
        rect(bar.track, cy - 2, played, 4, 2, accent, 0, 0);
        rect(bar.track + played - 4, cy - 4, 8, 8, 4, accent, 0, 0);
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
            rect(vx + 28, cy - 2, p->volume * 48 / 100, 4, 2, accent, 0, 0);
        }
    }
#if USE_CAPTIONS
    if (bar.cc < bar.full) {
        int on = p->track >= 0;
        u32 ink = on ? 0x242424 : white;
        rect(bar.cc + 4, cy - 8, 24, 16, 3, on ? white : TRANSPARENT, on ? 0 : 1, white);
        for (int i = bar.cc + 9; i <= bar.cc + 17; i += 8) {
            rect(i, cy - 4, 6, 2, 0, ink, 0, 0);
            rect(i, cy - 4, 2, 8, 0, ink, 0, 0);
            rect(i, cy + 2, 6, 2, 0, ink, 0, 0);
        }
    }
#endif
    if (bar.full < x + w) {
        rect(bar.full + 7, cy - 7, 17, 14, 1, TRANSPARENT, 2, white);
        if (p->fullscreen) rect(bar.full + 11, cy - 4, 9, 8, 0, white, 0, 0);
    }
}
static void draw_media(Node *n) {
    Player *p = n->player;
    int px = n->s.px + border_at(&n->s, 3), py = n->s.py + border_at(&n->s, 0);
    int x = n->x + px, y = n->y - scroll + py, w = n->w - pad_x(&n->s) - border_x(&n->s),
        h = n->h - pad_y(&n->s) - border_y(&n->s);
    if (w <= 0 || h <= 0) return;
#if USE_STREAM
    if (!p->duration || p->error > NO_AUDIO) {
        rect(x, y, w, h, 0, 0x151515, 0, 0);
        player_caption(p->error   ? media_error(p)
                       : p->video ? L"Select a .vfm file"
                                  : L"Select a .wav or .vfm file",
                       x, y + max_i(0, (h - 26) / 2), w);
        return;
    }
#endif
    Bar bar = media_bar(p, x, y, w, h);
#if USE_VIDEO
    if (p->video) {
        if (p->poster && !p->started) {
            Node poster = *n;
            poster.image = p->poster;
            draw_picture(&poster);
        } else
            video_pixels(n, x, y, w, h, min_i(px, py));
#if USE_CAPTIONS
        draw_cue(p->cue, x, y, p->controls ? bar.y : y + h, w);
#endif
    }
#endif
    if (p->controls) draw_controls(p, bar, n->s.accent_color);
}
static Node media_full(void) {
    u32 accent =
        fullscreen && fullscreen->node < count ? nodes[fullscreen->node].s.accent_color : TRANSPARENT;
    return (Node){.player = fullscreen,
                  .s.fit = 1,
                  .s.accent_color = accent,
                  .y = scroll,
                  .w = sys.width,
                  .h = sys.height};
}
static int media_drag;
static void media_pointer(Node *node, int x, int y, int held) {
    Node full = media_full();
    Node *n = fullscreen ? &full : node;
    Player *p = n->player;
    int px = n->s.px + border_at(&n->s, 3), py = n->s.py + border_at(&n->s, 0);
    Bar bar = media_bar(p, n->x + px, n->y - scroll + py, n->w - pad_x(&n->s) - border_x(&n->s),
                        n->h - pad_y(&n->s) - border_y(&n->s));
    if (!held) media_drag = 0;
    if (!p->duration || p->error > NO_AUDIO) return;
    if (held) {
        if (!media_drag) return;
    } else if (!p->controls || y < bar.y || x < bar.x + 32)
        media_command(p, MEDIA_TOGGLE, 0);
    else if (x >= bar.full && bar.full < bar.x + bar.w)
        media_command(p, p->fullscreen ? MEDIA_INLINE : MEDIA_FULL, 0);
#if USE_CAPTIONS
    else if (x >= bar.cc && bar.cc < bar.full)
        media_command(p, MEDIA_NEXT_TRACK, 0);
#endif
    else if (x < bar.track - 6) {
        if (x < bar.x + 60) media_command(p, MEDIA_STOP, 0);
    } else if (x <= bar.end + 6 && bar.end > bar.track)
        media_drag = 1;
    else if (bar.volume > 32 && x >= bar.end + 40)
        media_drag = 2;
    else if (bar.volume)
        media_command(p, MEDIA_MUTE, !p->muted);
    if (media_drag == 1 && bar.end > bar.track)
        media_command(
            p, MEDIA_SEEK_MS,
            (int)((u64)clamp(x - bar.track, 0, bar.end - bar.track) * p->duration / (bar.end - bar.track)));
    else if (media_drag == 2)
        media_command(p, MEDIA_VOLUME, (x - bar.end - 44) * 100 / 48);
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
#if USE_CAPTIONS
    case 'c':
    case 'C':
        if (!p->tracks) return p->fullscreen;
        media_command(p, MEDIA_NEXT_TRACK, 0);
        break;
#endif
    default:
        return p->fullscreen;
    }
    return 1;
}
#endif
