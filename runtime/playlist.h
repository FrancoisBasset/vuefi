#pragma once
// Reconcile repeated players by the template site and the complete v-for
// path. Keep fixed players in the first slots for direct ref access.
enum { ROW_BEGIN = PLAYER_COUNT - REPEATED_PLAYERS };
static int row_media_count;
static MediaBinding row_media[REPEATED_PLAYERS];
static int row_groups[REPEATED_PLAYERS];
// Methods and interpolation read the most recently committed order. Never
// expose a half-built list to components earlier in the next render pass.
static struct {
    int group;
    Player *player;
} row_refs[REPEATED_PLAYERS];
static int row_refs_count;
static int row_media_length(int group) {
    int length = 0;
    for (int i = 0; i < row_refs_count; i++)
        length += row_refs[i].group == group;
    return length;
}
static Player *row_media_at(int group, int index) {
    if (index >= 0)
        for (int i = 0; i < row_refs_count; i++) {
            if (row_refs[i].group == group && !index--) return row_refs[i].player;
        }
    check(0, L"Unknown player index. Check the length of the ref list after rendering.");
    static Player missing;
    return &missing;
}
static u64 row_media_keys[REPEATED_PLAYERS];

static Player *row_media_lookup(u64 key) {
    for (int i = 0; i < REPEATED_PLAYERS; i++) {
        Player *p = players + ROW_BEGIN + i;
        if (p->clip && row_media_keys[i] == key) return p;
    }
    return 0;
}
static void queue_row_media(int group, MediaBinding binding) {
    if (row_media_count == REPEATED_PLAYERS) {
        check(0, L"More than 16 media players. Show fewer rows or use a shared player.");
        return;
    }
    for (int i = 0; i < row_media_count; i++) {
        if (row_media[i].node->key == binding.node->key) {
            check(0, L"Duplicate media key. Give each v-for row a unique :key.");
            return;
        }
    }
    row_groups[row_media_count] = group;
    row_media[row_media_count++] = binding;
}
static void commit_row_media(void) {
    // Match all survivors before recycling any slot. A new row prepended
    // to a full list must not steal a decoder from a later, surviving key.
    Player *matches[REPEATED_PLAYERS];
    for (int i = 0; i < row_media_count; i++) {
        Player *p = row_media_lookup(row_media[i].node->key);
        matches[i] = p;
        if (p) p->visible = 1;
    }
    for (int i = ROW_BEGIN; i < PLAYER_COUNT; i++)
        if (!players[i].visible) media_release(players + i);
    int free_slot = ROW_BEGIN, refs = 0;
    for (int i = 0; i < row_media_count; i++) {
        Player *p = matches[i];
        if (!p) {
            while (free_slot < PLAYER_COUNT && players[free_slot].visible)
                free_slot++;
            if (free_slot >= PLAYER_COUNT) {
                check(0, L"Missing media player slot");
                return;
            }
            row_media_keys[free_slot - ROW_BEGIN] = row_media[i].node->key;
            p = players + free_slot++;
        }
        media_bind(p, row_media[i]);
        if (row_groups[i]) {
            if (row_refs[refs].group != row_groups[i] || row_refs[refs].player != p) ++audio_revision;
            row_refs[refs].group = row_groups[i];
            row_refs[refs++].player = p;
        }
    }
    if (row_refs_count != refs) ++audio_revision;
    row_refs_count = refs;
}
