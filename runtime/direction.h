#pragma once
// Directional labels, not a Unicode shaping engine. The compiler provides a
// class for each glyph in this application's atlas. Keep the logical pool
// intact for events, bindings, copy and paste.
enum { AUTO_DIR = 1, LEFT_DIR, RIGHT_DIR, FORCE_LTR, FORCE_RTL };
static int char_direction(Text p) {
    return char_directions[glyph_index(code_point(p))];
}
static int first_direction(int i) {
    for (int k = i; k < nodes[i].end;) {
        Node *a = nodes + k;
        if (a->hidden || (k != i && (a->direction || a->s.writing))) {
            k = a->end;
            continue;
        }
        if (a->font) {
            for (Text t = pool + a->start; *t; t += glyph_units(t)) {
                int kind = char_direction(t);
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
        if (n->s.writing) {
            mode = mode == FORCE_LTR || mode == FORCE_RTL
                       ? (n->s.writing == RIGHT_DIR ? FORCE_RTL : FORCE_LTR)
                       : n->s.writing;
            n->direction = mode;
        }
        if (mode == AUTO_DIR) mode = first_direction(i);
        if (!mode && n->parent >= 0) mode = nodes[n->parent].resolved;
        n->resolved = mode;
        n->s.rtl = mode == RIGHT_DIR || mode == FORCE_RTL;
        if (n->s.text_align == LOGICAL_START || n->s.text_align == LOGICAL_END) {
            n->s.text_align = (n->s.rtl ^ (n->s.text_align == LOGICAL_END)) ? END : START;
        }
    }
}
static u16 direction_text[COUNT(pool)];
#if USE_SELECTION
// Visual position -> logical UTF-16 offset. The top bit records whether
// this glyph advances right to left. The text pool has 32768 units.
static u16 direction_index[COUNT(pool)];
static Text direction_source;
#endif
static void copy_run(u16 *out, Text str, int len, int rtl) {
    for (int p = 0; p < len;) {
        int n = min_i(glyph_units(str + p), len - p);
        int at = rtl ? len - p - n : p;
#if USE_SELECTION
        direction_index[out - direction_text + at] = (u16)((str - direction_source + p) | (rtl ? 32768 : 0));
#endif
        for (int i = 0; i < n; i++)
            out[at + i] = str[p + i];
        p += n;
    }
}
// Reverse the order of directional runs in a right-to-left line. Latin
// sequences and digits keep their order. Neutral separators follow agreeing
// neighbors or the base direction. bdo explicitly overrides the run logic.
static Text visual_text(int mode, Text str, int len) {
    u16 *out = direction_text;
    if (mode == FORCE_LTR || len < 2 || len >= COUNT(direction_text)) return str;
#if USE_SELECTION
    direction_source = str;
#endif
    out[len] = 0;
    if (mode == FORCE_RTL) {
        copy_run(out, str, len, 1);
        return out;
    }
    int base = mode == RIGHT_DIR ? 2 : 1, dir = base, from = 0, neutral = 0;
    for (int i = 0; i <= len;) {
        int step = i < len ? min_i(glyph_units(str + i), len - i) : 1;
        int at = i;
        int next = i < len ? char_direction(str + i) : base;
        i += step;
        if (!next) continue;
        if (next == 3) next = 1;
        if (next != dir || at == len) {
            int end = next != dir && next == base ? neutral : at;
            int dest = base == 2 ? len - end : from;
            copy_run(out + dest, str + from, end - from, dir == 2);
            from = end;
            dir = next;
        }
        neutral = i;
    }
    // A final group of separators following the other direction.
    copy_run(out + (base == 2 ? 0 : from), str + from, len - from, base == 2);
    return out;
}
