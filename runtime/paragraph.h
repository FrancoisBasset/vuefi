#pragma once
// Line fragments are separate from Vue nodes. A link that occupies three
// lines still has one key, one handler and one stop in the Tab order.
typedef struct {
    int x, y, w, h;
    u16 start, length, next;
} TextPiece;
static TextPiece pieces[4097];
static int piece_count, free_piece;
static int context_ids[MAX_NODES];
static void reset_pieces(void) {
    piece_count = free_piece = 0;
    for (int i = 0; i < count; i++) {
        nodes[i].first_piece = nodes[i].last_piece = 0;
        context_ids[i] = 0;
    }
}
static void release_pieces(Node *n) {
    if (n->first_piece) {
        pieces[n->last_piece].next = free_piece;
        free_piece = n->first_piece;
        n->first_piece = n->last_piece = 0;
    }
}
static int inside_pieces(Node *n, int x, int y) {
    for (int j = n->first_piece; j; j = pieces[j].next) {
        TextPiece *p = pieces + j;
        if (x >= p->x && x < p->x + p->w && y >= p->y && y < p->y + p->h) return 1;
    }
    return 0;
}
static void append_piece(Node *n, int x, int y, int w, int h, int start, int length) {
    int prev = n->last_piece;
    if (prev) {
        int right = max_i(n->fx + n->w, x + w), bottom = max_i(n->fy + n->h, y + h);
        n->fx = min_i(n->fx, x);
        n->fy = min_i(n->fy, y);
        n->w = right - n->fx;
        n->h = bottom - n->fy;
        // A nested inline box owns one surface per line, even when it
        // contains text in several different fonts.
        if (!length && pieces[prev].y == y) {
            pieces[prev].w = x + w - pieces[prev].x;
            return;
        }
    } else {
        n->fx = x;
        n->fy = y;
        n->w = w;
        n->h = h;
    }
    int id = free_piece;
    if (id)
        free_piece = pieces[id].next;
    else if (piece_count < COUNT(pieces) - 1)
        id = ++piece_count;
    else {
        check(0, L"More than 4096 inline text fragments");
        return;
    }
    pieces[id] = (TextPiece){x, y, w, h, (u16)start, (u16)length, 0};
    if (prev)
        pieces[prev].next = id;
    else
        n->first_piece = id;
    n->last_piece = id;
}
// Scratch space is indexed by tree position, so atomic boxes such as
// inline-block, images and keys can run their own nested layout safely.
enum { RUN_TEXT, RUN_OBJECT, RUN_BREAK, RUN_HINT };
typedef struct {
    int kind, next, used, from, length, x, width;
} InlinePart;
static InlinePart parts[MAX_NODES];
typedef struct {
    int root, limit, head, tail;
    int x, y, height, first, last;
    int space_node, space_at;
} Paragraph;
static int inline_part(Node *n) {
    Style *s = &n->s;
#if USE_DIRECTION
    if (n->direction) return 0;
#endif
#if USE_RATIO
    if (n->s.ratio_x) return 0;
#endif
    return n->phrasing && (n->kind == LABEL || n->kind == BOX) &&
           (s->layout == LAY_DEFAULT || s->layout == LAY_INLINE) && !s->oriented && !s->width && !s->height &&
           !s->min_width && !s->max_width && !s->min_height && !s->max_height && !s->px && !s->pr && !s->py &&
           !s->pb && !s->border && !s->ml && !s->mr && !s->mt && !s->mb && !s->preserve && !s->ellipsis &&
           !s->gap && !s->overflow && !s->overflow_x && !s->rtl && !s->position && !s->rotation && !s->tx &&
           !s->ty && s->sx == 1000 && s->sy == 1000;
}
static void paragraph_children(Paragraph *line, int parent) {
    CHILDREN(parent, i) {
        Node *n = nodes + i;
        context_ids[i] = line->root + 1;
        release_pieces(n);
        n->fx = n->fy = 0;
        int kind = RUN_OBJECT;
        if (n->role == ROLE_BREAK || n->role == ROLE_SOFT_BREAK) {
            kind = n->role == ROLE_BREAK ? RUN_BREAK : RUN_HINT;
            n->w = n->h = 0;
        } else if (inline_part(n)) {
            n->w = n->h = n->extent = 0;
            if (!n->font) {
                paragraph_children(line, i);
                continue;
            }
            kind = RUN_TEXT;
        } else {
            n->w = width_of(n, line->limit,
                            min_i(line->limit, preferred_width(n, nodes[parent].h, n->natural_width)));
            n->h = height_of(n, nodes[parent].h, preferred_height(n, n->natural_height));
            size_children(i, 0);
        }
        parts[i] = (InlinePart){.kind = kind};
        if (line->tail)
            parts[line->tail].next = i;
        else
            line->head = i;
        line->tail = i;
    }
}
static void finish_line(Paragraph *line, int forced) {
    Style *s = &nodes[line->root].s;
    int indent = offset(s->text_align, line->limit - line->x);
    if (!line->height && forced) line->height = line_height(nodes + line->root);
    for (int i = line->first; i; i = parts[i].next) {
        InlinePart *r = parts + i;
        if (r->used) {
            Node *n = nodes + i;
            int text = r->kind == RUN_TEXT;
            int h = text ? line_height(n) : n->h;
            int x = r->x + indent + margin(n->s.ml);
            int y = line->y + aligned(n->s.vertical, line->height - h, n->s.mt, n->s.mb) + n->s.shift;
            if (text)
                append_piece(n, x, y, r->width, h, r->from, r->length);
            else {
                n->fx = x;
                n->fy = y;
            }
            for (int parent = n->parent; parent != line->root; parent = nodes[parent].parent)
                append_piece(nodes + parent, x, line->y, text ? r->width : n->w, line->height, 0, 0);
            r->used = 0;
        }
        if (i == line->last) break;
    }
    line->y += line->height;
    line->x = line->height = line->first = line->last = 0;
    line->space_node = 0;
}
static void line_item(Paragraph *line, int i, int pos, int width, int h) {
    InlinePart *r = parts + i;
    if (!r->used) {
        if (!line->first) line->first = i;
        line->last = i;
        r->used = 1;
        r->x = line->x;
        r->from = pos;
        r->length = r->width = 0;
        line->height = max_i(line->height, h);
    }
    r->length += r->kind == RUN_TEXT ? glyph_units(pool + pos) : 1;
    r->width += width;
    line->x += width;
}
static int unit_width(int id, int pos) {
    return advance_width(nodes + id, code_point(pool + pos)) + (parts[id].used ? nodes[id].s.spacing : 0);
}
static void start_word(Paragraph *line, int id, int width) {
    int pending = line->space_node;
    int space = pending ? unit_width(pending, line->space_at) : 0;
    int spacing = id == pending && pending ? nodes[id].s.spacing : 0;
    if (line->x && line->x + space + spacing + width > line->limit)
        finish_line(line, 0);
    else if (pending)
        line_item(line, pending, line->space_at, space, line_height(nodes + pending));
    line->space_node = 0;
}
// Look through adjacent spans for the end of the word. Punctuation next
// to a link stays with the preceding word. A wbr ends this lookahead.
static int word_width(int i, int pos, int limit) {
    int width = 0;
    for (; i && parts[i].kind == RUN_TEXT; i = parts[i].next) {
        Node *a = nodes + i;
        int start = pos ? pos : a->start;
        for (int p = start; pool[p]; p += glyph_units(pool + p)) {
            if (pool[p] == ' ' || pool[p] == '\n') return width;
            width += advance_width(a, code_point(pool + p)) + (p == start ? 0 : a->s.spacing);
            if (width > limit) return width;
        }
        pos = 0;
    }
    return width;
}
static void compose_text(Paragraph *line) {
    int boundary = 1;
    for (int i = line->head; i && !fault; i = parts[i].next) {
        Node *a = nodes + i;
        if (parts[i].kind == RUN_BREAK || parts[i].kind == RUN_HINT) {
            if (parts[i].kind == RUN_BREAK) finish_line(line, 1);
            a->fx = line->x;
            a->fy = line->y;
            boundary = 1;
        } else if (parts[i].kind == RUN_OBJECT) {
            int width = a->w + margin_x(&a->s);
            start_word(line, i, width);
            line_item(line, i, 0, width, a->h + margin_y(&a->s));
            boundary = 1;
        } else {
            for (int p = a->start; pool[p] && !fault; p += glyph_units(pool + p)) {
                if (pool[p] == '\n') {
                    finish_line(line, 1);
                    boundary = 1;
                } else if (pool[p] == ' ') {
                    if (line->x && !line->space_node) {
                        line->space_node = i;
                        line->space_at = p;
                    }
                    boundary = 1;
                } else {
                    if (boundary) start_word(line, i, word_width(i, p, line->limit));
                    int width = unit_width(i, p);
                    if (line->x && line->x + width > line->limit) {
                        finish_line(line, 0);
                        width = unit_width(i, p);
                    }
                    line_item(line, i, p, width, line_height(a));
                    boundary = 0;
                }
            }
        }
    }
    finish_line(line, 0);
}
static int paragraph_layout(int i, int w, int fixed) {
    Node *n = nodes + i;
    if (n->s.gap || n->s.preserve || n->s.ellipsis || n->s.rtl || n->s.oriented) return 0;
    int mixed = 0;
    CHILDREN(i, c) if (inline_part(nodes + c)) {
        mixed = 1;
        break;
    }
    if (!mixed) return 0;
    Paragraph line = {.root = i, .limit = w};
    paragraph_children(&line, i);
    compose_text(&line);
    // Convert coordinates from the formatting context into node-local
    // positions. The regular place() pass then handles scroll and movement.
    for (int k = n->end - 1; k > i; k--) {
        if (context_ids[k] != i + 1) continue;
        Node *a = nodes + k;
        for (int j = a->first_piece; j; j = pieces[j].next) {
            pieces[j].x -= a->fx;
            pieces[j].y -= a->fy;
        }
        if (a->parent != i) {
            a->fx -= nodes[a->parent].fx;
            a->fy -= nodes[a->parent].fy;
        }
    }
    natural_height(i, line.y, fixed);
    return 1;
}
