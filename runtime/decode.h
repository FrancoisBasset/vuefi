#pragma once
// Both the player and the build-time verifier decode into this shared surface.
static Player *cached_player;
static u32 cached_offset;
#if USE_VIDEO
static u16 video_frame[VIDEO_CAPACITY];
#include "frames.h"
#if USE_MJPEG
#include "mjpeg.h"
#endif
#if USE_MOVIE
#include "movie_frame.h"
#endif
static int read_frame(Player *p, int frame) {
    const Clip *clip = p->clip;
    int total = clip->width * clip->height;
    if (total > COUNT(video_frame)) return 0;
#if USE_MOVIE
    if (p->stream && p->stream->movie) {
        u32 offset = (u32)frame; // 64-bit movie byte positions live in the per-track index.
        if (cached_player == p && cached_offset == offset) return 1;
        if (!movie_decode(p->stream, frame)) {
            // Waiting for a packet does not touch the previous RGB surface.
#if USE_REMOTE_MEDIA
            if (p->remote && remote_waiting(p->remote)) return 0;
#endif
            cached_player = 0;
            return 0;
        }
        cached_player = p;
        cached_offset = offset;
        return 1;
    }
#endif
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
        const u8 *ptr;
#if USE_STREAM
        if (p->stream) {
#if USE_AVI
            if (p->stream->avi) length = p->stream->avi->sizes[index];
#endif
            ptr = stream_frame(p->stream, start, length);
            if (!ptr) return 0;
        } else
#endif
            ptr = clip->data + start;
        cached_player = 0;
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

#endif
