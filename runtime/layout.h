#pragma once
// One bounded arena for the current frame. The descendants of node i occupy
// [i + 1, nodes[i].end), so neither layout nor hit testing needs allocations.
#define MAX_NODES 512
#define TRANSPARENT 0x1000000u
enum { BOX, LABEL, TITLE, SUBTITLE, BUTTON, INPUT, PICTURE, MEDIA, GAUGE };
enum {
    ROLE_PLAIN,
    ROLE_LABEL,
    ROLE_SUBMIT,
    ROLE_RESET,
    ROLE_FORM,
    ROLE_METER,
    ROLE_PROGRESS,
    ROLE_DETAILS,
    ROLE_DIALOG,
    ROLE_SUMMARY,
    ROLE_LINK,
    ROLE_FRAME,
    ROLE_ORDERED,
    ROLE_LIST,
    ROLE_ITEM,
    ROLE_BREAK,
    ROLE_SOFT_BREAK,
    ROLE_RUBY,
    ROLE_ANNOTATION,
    ROLE_TABLE,
    ROLE_ROWS,
    ROLE_ROW,
    ROLE_CELL,
    ROLE_CAPTION,
    ROLE_COL,
    ROLE_COLUMNS
};
enum {
    FIELD_NONE,
    FIELD_TEXT,
    FIELD_SEARCH,
    FIELD_PASSWORD,
    FIELD_TEL,
    FIELD_EMAIL,
    FIELD_URL,
    FIELD_NUMBER,
    FIELD_RANGE,
    FIELD_COLOR,
    FIELD_RADIO,
    FIELD_CHECKBOX,
    FIELD_DATE,
    FIELD_TIME,
    FIELD_DATETIME_LOCAL,
    FIELD_MONTH,
    FIELD_WEEK,
    FIELD_FILE,
    FIELD_HIDDEN,
    FIELD_TEXTAREA,
    FIELD_SELECT
};
typedef struct {
    u64 key, fired;
    int number, initial_number, invalid, open, previous, ready, checked, selected, editing, caret, all,
        changed;
    u16 text[TEXT_CAP], initial[TEXT_CAP];
} Control;
typedef struct {
    int type, amount, lo, hi, step, limit, min_length, required, readonly, multiple, numeric;
    int trim, lazy, first, choices, selected, checked, indeterminate, low, high, optimum;
    int *number;
    u16 *text;
    Text accept, earliest, latest;
} Field;
enum { START, CENTER, END, STRETCH, BETWEEN, AUTO_ALIGN };
enum { LAY_DEFAULT, LAY_FLEX, LAY_INLINE };
typedef struct {
    int number, custom, format, reversed;
    u16 marker[24];
} List;
typedef struct {
    int rows, cols, col, row, border;
} Cell;
typedef struct {
    int width, height, max_width, px, py, gap, radius, border;
    int row, align, justify, text_align, grow, size, bold, spacing;
    int outline_width, mono, italic, decoration, shift, line_height, rtl, preserve, layout;
    u32 color, bg, stroke, outline_color, hover_bg;
} Style;
typedef struct {
    int kind, end, x, y, w, h, start, interactive;
    u64 key, listeners;
    int role, parent, hidden, disabled, tab_index, autofocus, skip_validation;
    Text id, name, title, aria, aria_role, value, target, lang;
    int fx, fy;
    List list;
    Cell cell;
    Control *state;
    Field field;
    Style s;
    u16 *model;
    Text placeholder;
    const Image *image;
    int math, math_mark, math_span, math_inset;
    const int *region;
#if USE_VECTOR
    const u16 *mask;
    int shape[5];
#endif
#if USE_MEDIA
    Player *player;
#endif
    const Font *font;
} Node;
static Node nodes[MAX_NODES + 1];
static int count, used, focus = -1, hover = -1, scroll, content_height;
static u16 pool[32768];

static void append_char(u16 c) {
    if (used < COUNT(pool) - 1) {
        pool[used++] = c;
        pool[used] = 0;
    } else
        check(0, L"Too much text in one frame");
}
static void append_str(Text s) {
    if (s)
        while (*s)
            append_char(*s++);
}
static void append_int(int n) {
    u16 digits[10];
    u32 value = (u32)n;
    if (n < 0) {
        append_char('-');
        value = 0u - value;
    }
    int i = 0;
    do {
        digits[i++] = (u16)('0' + value % 10);
        value /= 10;
    } while (value);
    while (i)
        append_char(digits[--i]);
}
static int loop_count(int n) {
    check(n >= 0 && n <= MAX_NODES, L"Loop count outside 0..512");
    return clamp(n, 0, MAX_NODES);
}
// A template site is stable even if a conditional sibling disappears. Include
// the whole loop path to distinguish multiple instances of the same site.
static u64 node_key(u64 path, u64 value) {
    return (path * 1099511628211ULL) ^ (value + 1);
}
static u64 text_key(Text text) {
    u64 key = 0;
    while (*text)
        key = node_key(key, *text++);
    return key;
}
static Node *begin_node(int kind, Node *parent, int site, u64 path) {
    Node *node = &nodes[min_i(count, MAX_NODES)];
    ++count;
    check(count <= MAX_NODES, L"More than 512 elements");
    *node = (Node){.kind = kind,
                   .start = used,
                   .key = node_key(path, site),
                   .parent = parent ? (int)(parent - nodes) : -1,
                   .placeholder = L"",
                   .cell = {.rows = 1, .cols = 1},
                   .field = {.selected = -1}};
    Style *s = &node->s;
    if (parent) {
        node->hidden = parent->hidden;
        node->disabled = parent->disabled;
        s->size = parent->s.size;
        s->bold = parent->s.bold;
        s->color = parent->s.color;
        s->spacing = parent->s.spacing;
        s->line_height = parent->s.line_height;
        s->rtl = parent->s.rtl;
        s->preserve = parent->s.preserve;
        s->italic = parent->s.italic;
        s->mono = parent->s.mono;
        s->decoration = parent->s.decoration;
        node->lang = parent->lang;
        s->text_align = parent->s.text_align;
    }
    s->align = AUTO_ALIGN;
    s->bg = s->hover_bg = s->outline_color = TRANSPARENT;
    node->interactive = kind == BUTTON || kind == INPUT;
    return node;
}
#include "controls.h"
static void end_node(Node *node) {
    node->end = count;
    if (node->role == ROLE_LABEL && node->target) node->interactive = 1;
    if (node->listeners & LISTEN(EV_CLICK)) node->interactive = 1;
    if (node->hidden || node->disabled) node->interactive = 0;
    if (node->kind == INPUT) field_caption(node);
    if (node->kind != BOX && node->kind != PICTURE && node->kind != MEDIA && node->kind != GAUGE) {
        append_char(0);
        for (int i = 0; i < COUNT(fonts); ++i) {
            if (fonts[i].size == node->s.size && fonts[i].bold == node->s.bold) {
                node->font = &fonts[i];
                return;
            }
        }
        check(0, L"Missing font size");
        node->font = fonts;
    }
}
static const Glyph *glyph(const Font *font, u16 c) {
    if (c >= 32 && c <= 255) return &font->glyph[c - 32];
    for (int i = 0; i < COUNT(extra_chars); ++i)
        if (extra_chars[i] == c) return &font->glyph[224 + i];
    return &font->glyph['?' - 32];
}
static int advance_width(Node *n, u16 c) {
    return n->s.mono ? (n->s.size * 4 + 2) / 5 : glyph(n->font, c)->advance;
}
static int string_width(Node *n, Text str, int len) {
    int w = 0;
    for (int i = 0; str[i] && i < len; ++i) {
        if (i) w += n->s.spacing;
        w += advance_width(n, str[i]);
    }
    return w;
}
static int line_height(Node *n) {
    return n->s.line_height ? n->s.line_height : (n->s.size * 5 + 3) / 4;
}
static int next_line(Node *n, Text str, int limit) {
    int w = 0, space = 0;
    for (int i = 0;; ++i) {
        if (!str[i]) return i;
        if (str[i] == ' ') space = i;
        w += advance_width(n, str[i]) + (i ? n->s.spacing : 0);
        if (str[i] == '\n') return i;
        if (i && n->s.preserve < 2 && w > limit && (n->kind != INPUT || n->field.type == FIELD_TEXTAREA))
            return space ? space : i;
    }
}

#define CHILDREN(i, child)                                                                                   \
    for (int child = (i) + 1; child < nodes[i].end; child = nodes[child].end)                                \
        if (!nodes[child].hidden && child != root_modal)
static int dimension(int value, int available, int natural) {
    return value < 0 ? (int)((long long)available * -value / 100) : value ? value : natural;
}
static int offset(int align, int free) {
    return max_i(0, align == CENTER ? free / 2 : align == END ? free : 0);
}
#include "formula.h"
static void measure(int i) {
    Node *n = &nodes[i];
    Style *s = &n->s;
    int w = 0, h = 0;
    int row = s->row || s->layout == LAY_INLINE || n->role == ROLE_ROW;
    if (n->font) {
        w = string_width(n, pool + n->start, COUNT(pool));
        if (n->kind == INPUT) w = 200;
        h = line_height(n);
        if (n->field.type == FIELD_CHECKBOX || n->field.type == FIELD_RADIO) {
            w = h = max_i(16, s->size);
        }
        if (n->field.type == FIELD_COLOR) w = 46;
        if (n->field.type == FIELD_RANGE) {
            w = 160;
            h = 20;
        }
    } else if (n->kind == GAUGE) {
        w = 160;
        h = 12;
    } else if (n->image) {
        w = n->image->width + 2 * s->border;
        h = n->image->height + 2 * s->border;
    } else {
        int first = 1;
        CHILDREN(i, c) {
            measure(c);
            Node *child = &nodes[c];
            int gap = first ? 0 : s->gap;
            first = 0;
            w = row ? w + gap + child->w : max_i(w, child->w);
            h = row ? max_i(h, child->h) : h + gap + child->h;
        }
    }
    if (n->math) measure_formula(i, &w, &h);
    n->w = s->width > 0 ? s->width : w + 2 * s->px;
    if (s->max_width) n->w = min_i(n->w, s->max_width);
    n->h = s->height > 0 ? s->height : h + 2 * s->py;
}

#include "document.h"
#include "regions.h"
// Resolve widths before vertical placement so wrapping can change row height.
static void size_children(int i, int fixed_height) {
    Node *n = &nodes[i];
    Style *s = &n->s;
    int w = max_i(0, n->w - 2 * s->px), h = max_i(0, n->h - 2 * s->py);
    if (n->image && n->end > i + 1) {
        size_regions(i);
        return;
    }
    if (n->role == ROLE_LIST || n->role == ROLE_ORDERED) {
        number_items(i);
        w = max_i(0, n->w - 2 * s->px);
    }
    if (n->math) return;
    if (n->role == ROLE_TABLE) {
        size_table(i, w, fixed_height);
        return;
    }
    if (n->role == ROLE_RUBY || s->layout == LAY_INLINE) {
        size_inline(i, w, fixed_height);
        return;
    }
    if (n->field.type == FIELD_RADIO || n->field.type == FIELD_CHECKBOX || n->field.type == FIELD_RANGE)
        return;
    if (n->font && !s->height && !fixed_height) {
        Text str = pool + n->start;
        int lines = 0;
        do {
            str += next_line(n, str, w);
            if (*str == '\n') ++str;
            while (!s->preserve && *str == ' ')
                ++str;
            ++lines;
        } while (*str);
        int text_height = lines * line_height(n) + 2 * s->py;
        n->h = i ? text_height : max_i(n->h, text_height);
        return;
    }
    int first = 1;
    int grow = 0, rest = s->row ? w : h;
    CHILDREN(i, c) {
        Node *a = &nodes[c];
        // Controls use their intrinsic width until the author requests stretch.
        int stretch = s->align == STRETCH || (s->align == AUTO_ALIGN && (!a->interactive || a->s.grow));
        int fill = !s->row && stretch && !a->image;
        a->w = dimension(a->s.width, w, fill ? w : min_i(w, a->w));
        if (a->s.max_width) a->w = min_i(a->w, a->s.max_width);
        a->h = dimension(a->s.height, h, a->h);
        rest -= first ? 0 : s->gap;
        first = 0;
        grow += a->s.grow;
        if (!a->s.grow) rest -= s->row ? a->w : a->h;
    }
    // Freeze capped columns before redistributing unused space to their peers.
    if (s->row && grow) {
        int again;
        do {
            again = 0;
            CHILDREN(i, c) {
                Node *a = &nodes[c];
                int cap = a->s.max_width, weight = a->s.grow;
                if (!weight || !cap || (long long)rest * weight <= (long long)cap * grow) continue;
                a->w = cap;
                a->s.grow = 0;
                rest -= cap;
                grow -= weight;
                again = 1;
            }
        } while (again && grow);
    }
    int total = 0;
    first = 1;
    CHILDREN(i, c) {
        Node *a = &nodes[c];
        if (a->s.grow && grow) {
            int amount = (int)((long long)max_i(rest, 0) * a->s.grow / grow);
            if (s->row)
                a->w = amount;
            else
                a->h = amount;
        }
        int grows_vertically = !s->row && a->s.grow;
        if (a->image && !a->s.height && !grows_vertically) {
            int inner = max_i(0, a->w - 2 * (a->s.px + a->s.border));
            a->h = inner * a->image->height / a->image->width + 2 * (a->s.py + a->s.border);
        }
        size_children(c, grows_vertically);
        total = s->row ? max_i(total, a->h) : total + a->h + (first ? 0 : s->gap);
        first = 0;
    }
    if (n->kind == BOX) {
        if (!s->height && i != 0 && !fixed_height) n->h = total + 2 * s->py;
        if (!i) n->h = max_i(n->h, total + 2 * s->py);
        if (s->row && (s->align == STRETCH || s->align == AUTO_ALIGN)) {
            CHILDREN(i, c) {
                Node *a = &nodes[c];
                if (!a->s.height && !a->image) a->h = max_i(0, n->h - 2 * s->py);
            }
        }
    }
}
static void place(int i, int x, int y) {
    Node *n = &nodes[i];
    Style *s = &n->s;
    n->x = x;
    n->y = y;
    int w = n->w - s->px * 2, h = n->h - s->py * 2;
    if (n->math) {
        int shift = offset(s->text_align, w - n->math_span);
        CHILDREN(i, c) {
            place(c, x + s->px + nodes[c].fx + shift, y + s->py + nodes[c].fy);
        }
        return;
    }
    if (n->image || n->role == ROLE_TABLE || n->role == ROLE_ROWS || n->role == ROLE_ROW ||
        n->role == ROLE_COLUMNS || n->role == ROLE_RUBY || s->layout == LAY_INLINE) {
        CHILDREN(i, c) {
            place(c, x + s->px + nodes[c].fx, y + s->py + nodes[c].fy);
        }
        return;
    }
    int rest = s->row ? w : h, items = 0;
    CHILDREN(i, c) {
        rest -= (s->row ? nodes[c].w : nodes[c].h) + (items ? s->gap : 0);
        ++items;
    }
    int gap = s->gap;
    if (s->justify == BETWEEN && items > 1) gap += max_i(0, rest / (items - 1));
    int pos = offset(s->justify, rest);
    CHILDREN(i, c) {
        Node *a = &nodes[c];
        int cx = s->row ? pos : offset(s->align, w - a->w);
        int cy = s->row ? offset(s->align, h - a->h) : pos;
        place(c, x + s->px + cx, y + s->py + cy);
        pos += (s->row ? a->w : a->h) + gap;
    }
}
static void arrange(void) {
    if (!count || count > MAX_NODES || fault) return;
    measure(0);
    Node *root = nodes;
    int natural = root->interactive || root->image;
    root->w = dimension(root->s.width, sys.width, natural ? min_i(root->w, sys.width) : sys.width);
    if (root->s.max_width) root->w = min_i(root->w, root->s.max_width);
    root->h = dimension(root->s.height, sys.height, root->kind == BOX ? sys.height : root->h);
    if (root->image && !root->s.height) {
        int inner = max_i(0, root->w - 2 * (root->s.px + root->s.border));
        root->h = inner * root->image->height / root->image->width + 2 * (root->s.py + root->s.border);
    }
    size_children(0, 0);
    content_height = root->h;
    scroll = clamp(scroll, 0, content_height - sys.height);
    place(0, natural && !root->s.width ? 0 : (sys.width - root->w) / 2, 0);
}
