#pragma once
// Two short queues give requestAnimationFrame its one-shot semantics.
// A request made by a callback runs at the next presentation, never in the
// middle of this batch. The compiler assigns site numbers, not function pointers.
typedef struct {
    int site, id;
} ScheduledFrame;
static ScheduledFrame frame_next[64], frame_ready[64];
static int frame_count, frame_length;
static unsigned frame_token;
static int request_frame(int site) {
    if (frame_count >= COUNT(frame_next)) {
        check(0, L"More than 64 animation requests");
        return 0;
    }
    frame_token = frame_token % 2147483647u + 1u;
    frame_next[frame_count++] = (ScheduledFrame){site, (int)frame_token};
    return (int)frame_token;
}
static void cancel_frame(int id, int site) {
    int kept = 0;
    for (int i = 0; i < frame_count; i++) {
        ScheduledFrame entry = frame_next[i];
        if ((site && entry.site == site) || (id && entry.id == id)) continue;
        frame_next[kept++] = entry;
    }
    frame_count = kept;
    for (int i = 0; i < frame_length; i++) {
        ScheduledFrame *entry = frame_ready + i;
        if ((site && entry->site == site) || (id && entry->id == id)) entry->site = 0;
    }
}
static void snapshot_frames(void) {
    frame_length = frame_count;
    memcpy(frame_ready, frame_next, (usize)frame_length * sizeof(ScheduledFrame));
    frame_count = 0;
}
