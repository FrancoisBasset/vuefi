#pragma once
// Caption changes must never invalidate queued audio. Look up a cue by
// presentation time even after a seek or a full loop in a single tick.
static u32 caption_revision;
static const Cue *caption_find(Player *p) {
    if (!p->tracks || p->track < 0 || !p->started || p->ended || !p->duration) return 0;
    const CaptionTrack *track = p->tracks->items + p->track;
    int low = 0, high = track->count;
    while (low < high) {
        int mid = low + (high - low) / 2;
        const Cue *cue = track->cues + mid;
        if (p->ms < cue->start)
            high = mid;
        else if (p->ms >= cue->end)
            low = mid + 1;
        else
            return cue;
    }
    return 0;
}
static int caption_update(Player *p) {
    const Cue *cue = caption_find(p);
    if (p->cue == cue) return 0;
    p->cue = cue;
    media_event(p, EV_CUECHANGE);
    return 1;
}
static int caption_index(Player *p, int index) {
    return p->tracks && index >= 0 && index < p->tracks->count ? index : -1;
}
static void caption_select(Player *p, int value) {
    int index = caption_index(p, value);
    if (p->track == index) return;
    p->track = index;
    caption_revision++;
    media_event(p, EV_TRACKCHANGE);
    caption_update(p);
}
