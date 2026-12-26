#pragma once
// Directional labels, not a Unicode shaping engine. The compiler provides a
// class for each glyph in this application's atlas. Keep the logical pool
// intact for events, bindings, copy and paste.
enum { AUTO_DIR = 1, LEFT_DIR, RIGHT_DIR, FORCE_LTR, FORCE_RTL };
static int char_direction(u16 ch) {
    if (ch >= 32 && ch <= 255) return char_directions[ch - 32];
    for (int k = 0; k < COUNT(extra_chars); k++)
        if (extra_chars[k] == ch) return char_directions[224 + k];
    return 0;
}
static int first_direction(int i) {
    for (int k = i; k < nodes[i].end;) {
        Node *a = nodes + k;
        if (a->hidden || (k != i && a->direction)) {
            k = a->end;
            continue;
        }
        if (a->font) {
            for (Text t = pool + a->start; *t; t++) {
                int kind = char_direction(*t);
                if (kind == 1 || kind == 2) return kind == 1 ? LEFT_DIR : RIGHT_DIR;
            }
        }
        k++;
    }
    return LEFT_DIR;
}
static void resolve_directions(void) {
    for (int i = 0; i < count; i++) {
        Node *n = nodes + i;
        int mode = n->direction;
        if (mode == AUTO_DIR) mode = first_direction(i);
        if (!mode && n->parent >= 0) mode = nodes[n->parent].resolved;
        n->resolved = mode;
        n->s.rtl = mode == RIGHT_DIR || mode == FORCE_RTL;
    }
}
// Reverse the order of directional runs in a right-to-left line. Latin
// sequences and digits keep their order. Neutral separators follow agreeing
// neighbors or the base direction. bdo explicitly overrides the run logic.
static Text visual_text(int mode, Text str, int len) {
    static u16 out[COUNT(pool)];
    if (mode == FORCE_LTR || len < 2 || len >= COUNT(out)) return str;
    if (mode == FORCE_RTL) {
        for (int i = 0; i < len; i++)
            out[i] = str[len - 1 - i];
        return out;
    }
    int base = mode == RIGHT_DIR ? 2 : 1, dir = base, from = 0, neutral = 0;
    for (int i = 0; i <= len; i++) {
        int next = i < len ? char_direction(str[i]) : base;
        if (!next) continue;
        if (next == 3) next = 1;
        if (next != dir || i == len) {
            int end = next != dir && next == base ? neutral : i;
            int dest = base == 2 ? len - end : from;
            for (int j = from; j < end; j++)
                out[dest++] = str[dir == 2 ? end - 1 - (j - from) : j];
            from = end;
            dir = next;
        }
        neutral = i + 1;
    }
    // A final group of separators following the other direction.
    for (int i = from; i < len; i++)
        out[base == 2 ? len - 1 - i : i] = str[i];
    return out;
}
