#pragma once
// One bounded arena for the current frame. The descendants of node i occupy
// [i + 1, nodes[i].end), so neither layout nor hit testing needs allocations.
#ifndef MAX_NODES
#define MAX_NODES 512
#endif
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
#if USE_LISTBOX
typedef struct {
    u64 key;
    int active, top, anchor, ready;
} ListCursor;
#endif
typedef struct {
    u64 key, fired;
#if USE_FRAME_LOAD
    int frame_page;
#endif
#if USE_LISTBOX
    ListCursor list;
#endif
    int number, initial_number, invalid, open, previous, ready, checked, selected, editing, caret, anchor,
        first_line, pan_x, changed;
    u16 text[TEXT_CAP], initial[TEXT_CAP];
#if USE_CUSTOM_VALIDITY
    u16 custom[256];
#endif
} Control;
typedef struct {
    void *items;
    int *count;
    int capacity, numeric;
    void *storage, *initial;
    int size;
} Selection;
#if USE_PATTERNS
typedef struct {
    u16 first, end, accept;
} PatternState;
typedef struct {
    u32 low, high, next;
} PatternArc;
typedef struct {
    const PatternState *states;
    const PatternArc *arcs;
} Pattern;
#endif
typedef struct {
    Selection *selection;
#if USE_PATTERNS
    const Pattern *pattern;
#endif
    int type, amount, lo, hi, step, limit, min_length, required, readonly, multiple, numeric;
    int trim, lazy, first, choices, selected, checked, indeterminate, low, high, optimum;
    int explicit_value;
#if USE_LISTBOX
    int rows, row_height;
#endif
    int *number;
    u16 *text;
    Text accept, earliest, latest;
} Field;
enum {
    START,
    CENTER,
    END,
    STRETCH,
    BETWEEN,
    AUTO_ALIGN,
    AROUND,
    EVENLY,
    BASELINE,
    LOGICAL_START,
    LOGICAL_END,
    LAST_BASELINE,
    SELF_START,
    SELF_END,
    PHYSICAL_LEFT,
    PHYSICAL_RIGHT,
    ALIGN_SAFE = 16,
    ALIGN_UNSAFE = 32,
    ALIGN_REVERSE_SAFE = 64
};
enum {
    LAY_DEFAULT,
    LAY_FLEX,
    LAY_INLINE,
    LAY_GRID,
    LAY_NONE,
    LAY_BLOCK,
    LAY_INLINE_BLOCK,
    LAY_INLINE_FLEX,
    LAY_INLINE_GRID
};
static int grid_layout(int layout) {
    return layout == LAY_GRID || layout == LAY_INLINE_GRID;
}
static int inline_box_layout(int layout) {
    return layout == LAY_INLINE_FLEX || layout == LAY_INLINE_BLOCK || layout == LAY_INLINE_GRID;
}
static int flex_layout(int layout) {
    return layout == LAY_FLEX || layout == LAY_INLINE_FLEX;
}
enum { POS_STATIC, POS_RELATIVE, POS_ABSOLUTE, POS_FIXED, POS_STICKY };
enum {
    MARGIN_AUTO = -32768,
    INSET_AUTO = -65536,
    DIM_ZERO = -10001,
    BASIS_AUTO = -10002,
    DIM_MIN_CONTENT = -10003,
    DIM_MAX_CONTENT = -10004,
    DIM_FIT_CONTENT = -10005,
    BASIS_CONTENT = -10006
};
typedef struct {
    int number, custom, format, reversed;
    u16 marker[24];
} List;
typedef struct {
    int rows, cols, col, row, border;
} Cell;
#if USE_EDGES
typedef struct {
    int border, stroke, stroke_alpha, pattern;
} Edge;
#endif
typedef struct {
    int width, height, min_width, max_width, min_height, max_height;
#if USE_BOX_MODEL
    int box_mode;
#endif
    int px, py, pr, pb, mt, mr, mb, ml, gap, row_gap, col_gap, radius, border;
#if USE_EDGES
    int pattern, detailed;
    Edge edge[4];
#endif
    int position, top, right, bottom, left, z, overflow, overflow_x, invisible, inert, cursor;
#if USE_SELECTION
    int user_select;
#endif
    int oriented, reverse, wrap, self, fit, bg_fit, casing;
#if USE_BG_REPEAT
    int bg_repeat;
#endif
#if USE_RATIO
    int ratio_x, ratio_y;
#endif
#if USE_FIT_POSITION
    int object_x, object_y, wall_x, wall_y;
#endif
    int order, shrink, basis, content_align, justify_self, justify_items, ellipsis, marker;
    int radius_tl, radius_tr, radius_br, radius_bl;
    int border_spacing_x, border_spacing_y, vertical;
    u8 collapse, fixed_columns, caption_bottom, empty_hide;
    int opacity, bg_alpha, color_alpha, stroke_alpha;
    const ShadowList *shadow, *text_shadow;
    int tx, ty, tx_percent, ty_percent, sx, sy, rotation, origin_x, origin_y, skew_x, skew_y;
#if USE_COMPOSITE
    const ShadowList *drop;
    const Hue *hue;
#endif
#if USE_BACKDROP
    const Backdrop *backdrop;
#endif
    int brightness, contrast, invert, gray, saturate, sepia, filter_blur, paused;
    const Transition *transition;
    const Animation *animation;
    const Image *wallpaper, *cursor_image;
    int hot_x, hot_y;
    const Gradient *gradient;
#if USE_GRID
    const Grid *grid, *grid_rows, *auto_rows, *auto_columns;
    const GridMap *areas;
    int gc_start, gc_end, gr_start, gr_end, grid_name, grid_flow;
#endif
#if USE_DIRECTION
    int writing;
#endif
    int row, align, justify, text_align, grow, size, bold, spacing, family;
    int outline_width, mono, italic, decoration, shift, line_height, rtl, preserve, layout;
#if USE_DECORATIONS
    int line_offset, line_offset_set, line_pattern, line_thickness, line_colored, line_ink_alpha;
    u32 line_ink;
#endif
#if USE_OUTLINES
    int outline_style, outline_offset;
#endif
    u32 color, bg, stroke, outline_color, hover_bg, accent_color;
} Style;
#if USE_NAVIGATION
typedef struct {
    int page;
    Text path;
} FrameSource;
#endif
typedef struct {
    int kind, end, x, y, w, h, start, interactive;
    u64 key, listeners;
#if USE_STRUCTURAL || USE_SIBLINGS || USE_RELATIONS
    int css_type;
#endif
#if USE_SIBLINGS
    u64 sibling_bits, last_child_bits, child_bits;
#endif
#if USE_RELATIONS
    u64 witness;
#endif
    int role, parent, hidden, disabled, tab_index, autofocus, skip_validation, draggable;
#if USE_SELECTION
    int selected_from, selected_to;
#endif
    Text id, name, title, aria, aria_role, value, target, lang, drag_value;
#if USE_NAVIGATION
    FrameSource *link_choice;
#endif
#if USE_NAVIGATION || USE_FRAME_LOAD
    int link_page;
#endif
    int fx, fy, extent, inner_scroll, alpha;
    int line_end, line_size, phrasing;
#if USE_STRUTS
    int strut, line_floor, cross_floor;
#endif
#if USE_GENERATED
    int generated;
#endif
#if USE_DIRECTION
    int direction, resolved;
#endif
#if USE_PARAGRAPHS
    int first_piece, last_piece;
#endif
    int flow_at, flow_count, limit_h, frozen, basis, natural_width, natural_height;
#if USE_SPACING
    int distances[10], unpadded_width, unpadded_height;
#endif
#if USE_INTRINSIC
    int min_content, max_content, block_content;
#endif
#if USE_INTRINSIC || USE_GRID
    int reflow;
#endif
    int viewport, fixed, client_y;
#if USE_SCROLLING
    int extent_x, inner_x;
#endif
    int clip_left, clip_top, clip_right, clip_bottom;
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
static void tree_tag(Node *n, int type) {
#if USE_STRUCTURAL || USE_SIBLINGS || USE_RELATIONS
    n->css_type = type;
#endif
}
#if USE_SIBLINGS
static int css_sibling(Node *n, int bit, int previous) {
    if (n->parent < 0 || !n->css_type) return 0;
    Node *parent = nodes + n->parent;
    return ((previous ? parent->last_child_bits : parent->child_bits) >> bit) & 1;
}
#endif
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
    check(n >= 0 && n <= 512, L"Loop count outside 0..512");
    return clamp(n, 0, 512);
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
    s->opacity = s->bg_alpha = s->color_alpha = s->stroke_alpha = node->alpha = 255;
#if USE_EDGES
    for (int k = 0; k < 4; k++)
        s->edge[k] = (Edge){-1, -1, -1, -1};
#endif
    s->left = s->top = s->right = s->bottom = INSET_AUTO;
    s->self = s->justify_self = AUTO_ALIGN;
    s->content_align = -1;
    s->justify_items = STRETCH;
    s->shrink = -1;
    s->vertical = CENTER;
    s->marker = -1;
    s->radius_tl = s->radius_tr = s->radius_br = s->radius_bl = -1;
    s->size = 16;
    s->brightness = s->contrast = s->saturate = s->sx = s->sy = 1000;
    s->origin_x = s->origin_y = 500;
#if USE_FIT_POSITION
    s->object_x = s->object_y = s->wall_x = s->wall_y = 500;
#endif
    if (parent) {
        node->hidden = parent->hidden;
        node->disabled = parent->disabled;
        s->size = parent->s.size;
        s->bold = parent->s.bold;
        s->family = parent->s.family;
        s->color = parent->s.color;
        s->color_alpha = parent->s.color_alpha;
#if USE_TABLES
        s->caption_bottom = parent->s.caption_bottom;
        s->empty_hide = parent->s.empty_hide;
#endif
        s->casing = parent->s.casing;
        s->invisible = parent->s.invisible;
        s->cursor = parent->s.cursor;
        s->cursor_image = parent->s.cursor_image;
        s->hot_x = parent->s.hot_x;
        s->hot_y = parent->s.hot_y;
        s->marker = parent->s.marker;
        s->ellipsis = parent->s.ellipsis;
        s->inert = parent->s.inert;
        s->text_shadow = parent->s.text_shadow;
        s->spacing = parent->s.spacing;
        s->line_height = parent->s.line_height;
        s->rtl = parent->s.rtl;
        s->preserve = parent->s.preserve;
        s->italic = parent->s.italic;
        s->mono = parent->s.mono;
        s->decoration = parent->s.decoration;
#if USE_DECORATIONS
        s->line_offset = parent->s.line_offset;
        s->line_offset_set = parent->s.line_offset_set;
        s->line_pattern = parent->s.line_pattern;
        s->line_thickness = parent->s.line_thickness;
        s->line_colored = parent->s.line_colored;
        s->line_ink_alpha = parent->s.line_ink_alpha;
        s->line_ink = parent->s.line_ink;
#endif
        node->lang = parent->lang;
        s->text_align = parent->s.text_align;
    }
    s->align = AUTO_ALIGN;
    s->accent_color = parent ? parent->s.accent_color : TRANSPARENT;
    s->bg = s->hover_bg = s->outline_color = TRANSPARENT;
    node->interactive = kind == BUTTON || kind == INPUT;
    return node;
}
#include "style.h"
#include "controls.h"
#if USE_SPACING
#include "spacing.h"
#endif
static const Font *style_font(const Style *s) {
    for (int i = 0; i < COUNT(fonts); ++i)
        if (fonts[i].size == s->size && fonts[i].bold == s->bold && fonts[i].family == s->family)
            return &fonts[i];
    check(0, L"Missing font size");
    return fonts;
}
static void end_node(Node *node) {
    node->end = count;
#if USE_SPACING
    save_spacing(node);
#endif
#if USE_BOX_MODEL
    // Images, video, audio and their pointer regions already apply
    // individual border widths. Other elements resolve their inner edge
    // once, after all CSS states and transitions have been evaluated.
    if (node->s.box_mode && !node->image && node->kind != MEDIA) {
        Style *s = &node->s;
        s->px += border_at(s, 3);
        s->py += border_at(s, 0);
        s->pr += border_at(s, 1);
        s->pb += border_at(s, 2);
    }
#endif
#if USE_SIBLINGS
    if (node->parent >= 0 && node->css_type) {
        nodes[node->parent].last_child_bits = node->sibling_bits;
        nodes[node->parent].child_bits |= node->sibling_bits;
    }
#endif
    if (node->role == ROLE_LABEL && node->target) node->interactive = 1;
    if (node->listeners & (LISTEN(EV_CLICK) | LISTEN(EV_DBLCLICK))) node->interactive = 1;
    if (node->hidden || node->disabled || node->s.invisible) node->interactive = 0;
    if (node->kind == INPUT) field_caption(node);
    if (node->kind != BOX && node->kind != PICTURE && node->kind != MEDIA && node->kind != GAUGE) {
        append_char(0);
#if USE_PARAGRAPHS
        if (node->phrasing && !node->s.preserve) {
            int out = node->start;
            for (int j = out; pool[j]; j++) {
                u16 ch = pool[j];
                if (ch == ' ' || ch == '\t' || ch == '\r') {
                    if (out > node->start && pool[out - 1] == ' ') continue;
                    ch = ' ';
                }
                pool[out++] = ch;
            }
            pool[out] = 0;
        }
#endif
        if (node->s.casing && node->kind != INPUT) style_case(node->s.casing, pool + node->start);
        node->font = style_font(&node->s);
    }
}
static int glyph_index(u32 c) {
    if (c >= 32 && c <= 255) return (int)c - 32;
    int lo = 0, hi = COUNT(extra_chars);
    while (lo < hi) {
        int mid = (lo + hi) / 2;
        if (extra_chars[mid] == c) return 224 + mid;
        if (extra_chars[mid] < c)
            lo = mid + 1;
        else
            hi = mid;
    }
    return '?' - 32;
}
#if USE_DIRECTION
#include "direction.h"
#endif
static const Glyph *glyph(const Font *font, u32 c) {
    return &font->glyph[glyph_index(c)];
}
static int glyph_advance(const Style *style, const Font *font, u32 c) {
    return style->mono ? (style->size * 4 + 2) / 5 : glyph(font, c)->advance;
}
static int advance_width(Node *n, u32 c) {
    return glyph_advance(&n->s, n->font, c);
}
static int character_length(Node *n, int thousandths) {
    int step = glyph_advance(&n->s, style_font(&n->s), '0');
    return style_length((int)(((long long)step * thousandths + 500) / 1000));
}
static int string_width(Node *n, Text str, int len) {
    int w = 0;
    for (int i = 0; i < len && str[i]; i += glyph_units(str + i)) {
        if (i) w += n->s.spacing;
        w += advance_width(n, code_point(str + i));
    }
    return w;
}
static int line_height(Node *n) {
    if (n->s.line_height < 0) return max_i(1, n->s.size * (-n->s.line_height) / 1000);
    return n->s.line_height ? n->s.line_height : (n->s.size * 5 + 3) / 4;
}
static int natural_text_width(Node *n, Text text, int *lines) {
    int widest = 0, current = 0, chars = 0;
    *lines = 1;
    for (; *text; text += glyph_units(text)) {
        if (*text == '\n') {
            (*lines)++;
            widest = max_i(widest, current);
            current = chars = 0;
        } else {
            if (chars++) current += n->s.spacing;
            current += advance_width(n, code_point(text));
        }
    }
    return max_i(widest, current);
}
static int next_line(Node *n, Text str, int limit) {
    int w = 0, space = 0;
    for (int i = 0;; i += glyph_units(str + i)) {
        if (!str[i]) return i;
        if (str[i] == ' ') space = i;
        w += advance_width(n, code_point(str + i)) + (i ? n->s.spacing : 0);
        if (str[i] == '\n') return i;
        if (i && n->s.preserve < 2 && w > limit && (n->kind != INPUT || n->field.type == FIELD_TEXTAREA))
            return space ? space : i;
    }
}
static int text_height(Node *n, int w) {
    Text str = pool + n->start;
    int lines = 0;
    do {
        str += next_line(n, str, w);
        if (*str == '\n') ++str;
        while (!n->s.preserve && *str == ' ')
            ++str;
        ++lines;
    } while (*str);
    return lines * line_height(n);
}

static int out_of_flow(Node *n) {
    return n->s.position == POS_ABSOLUTE || n->s.position == POS_FIXED;
}
#define CHILDREN(i, child)                                                                                   \
    for (int child = (i) + 1; child < nodes[i].end; child = nodes[child].end)                                \
        if (!nodes[child].hidden && child != root_modal && !out_of_flow(nodes + child))
static int dimension(int value, int available, int natural) {
    if (value == DIM_ZERO) return 0;
#if USE_GEOMETRY
    if (value <= CSS_FORMULA) return max_i(0, css_pixels(value, available));
#endif
    if (value <= -100000) {
        int encoded = -value - 100000;
        long long amount = (long long)available * (encoded / 16385 - 50000);
        return clamp((int)((amount + (amount < 0 ? -5000 : 5000)) / 10000) + encoded % 16385 - 8192, 0,
                     131072);
    }
    return value < 0 ? (int)((long long)available * -value / 100) : value ? value : natural;
}
static int offset(int align, int free) {
    return max_i(0, align == CENTER ? free / 2 : (align == END || align == LOGICAL_END) ? free : 0);
}
#include "formula.h"
#include "constraints.h"
#if USE_SPACING
// The bottom-up measurement omitted percentages. Now the parent (or
// grid area) has an actual width. Reuse the measured contents on reflow.
static void resolve_edges(Node *n, int w) {
    int dx = pad_x(&n->s), dy = pad_y(&n->s);
    apply_edges(n, w, 1);
    int x = pad_x(&n->s), y = pad_y(&n->s);
    if (dx == x && dy == y) return;
    int width = max_i(0, n->unpadded_width + x);
    int height = max_i(0, n->unpadded_height + y);
#if USE_INTRINSIC
    n->min_content = clamp(n->min_content + x - dx, 0, width);
    n->max_content = width;
    n->block_content = height;
#endif
    n->natural_width = n->w = measured_size(n, 1, width);
    n->natural_height = n->h = measured_size(n, 0, height);
}
#endif
static void measure(int i);
#if USE_RICH_CHOICES
static int selected_face(Node *n) {
    Field *f = &n->field;
    return f->type == FIELD_SELECT && !f->multiple && f->selected >= 0
               ? choices[f->first + f->selected].trigger
               : 0;
}
static int trigger_height(Node *n) {
    int face = selected_face(n);
    if (!face) return line_height(n);
    measure(face);
    return max_i(line_height(n), nodes[face].h + margin_y(&nodes[face].s));
}
#endif
static int option_height(Node *n) {
    int height = 28;
#if USE_RICH_CHOICES
    for (int i = 0; i < n->field.choices; i++) {
        int face = choices[n->field.first + i].face;
        if (face) {
            measure(face);
            height = max_i(height, min_i(72, nodes[face].h + 6));
        }
    }
#endif
    return height;
}
static void measure(int i) {
    Node *n = &nodes[i];
    Style *s = &n->s;
    int w = 0, h = 0;
    int row = s->row || s->layout == LAY_INLINE || s->layout == LAY_INLINE_BLOCK || n->role == ROLE_ROW;
    if (n->font) {
        int lines;
        w = natural_text_width(n, pool + n->start, &lines);
        if (n->kind == INPUT) w = 200;
        h = line_height(n) * (n->kind == INPUT ? 1 : lines);
#if USE_RICH_CHOICES
        if (n->field.type == FIELD_SELECT) h = trigger_height(n);
#endif
#if USE_LISTBOX
        if (n->field.rows > 1) {
            n->field.row_height = option_height(n);
            h = n->field.row_height * min_i(64, n->field.rows);
        }
#endif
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
        w = n->image->width + border_x(s);
        h = n->image->height + border_y(s);
    } else {
        int first = 1;
        CHILDREN(i, c) {
            measure(c);
            Node *child = &nodes[c];
            int gap = first ? 0 : s->gap;
            int cw = child->w + margin_x(&child->s), ch = child->h + margin_y(&child->s);
            // An unshrinkable fixed flex basis contributes to the size
            // of an auto container, even when its label is much shorter.
            if ((flex_layout(s->layout) || s->layout == LAY_DEFAULT) && !child->s.shrink && !child->s.grow &&
                child->s.basis > 0) {
                int basis = declared_size(child, row, child->s.basis, 0, 0);
                int contribution = bound_size(child, row, basis, 0, 1);
                if (row)
                    cw = contribution + margin_x(&child->s);
                else
                    ch = contribution + margin_y(&child->s);
            }
            first = 0;
            w = row ? min_i(16777216, w + gap + cw) : max_i(w, cw);
            h = row ? max_i(h, ch) : min_i(16777216, h + gap + ch);
        }
    }
#if USE_STRUTS
    if (row)
        h = max_i(h, n->cross_floor);
    else
        w = max_i(w, n->cross_floor);
#endif
    if (n->math) measure_formula(i, &w, &h);
#if USE_SPACING
    n->unpadded_width = w;
    n->unpadded_height = h;
#endif
    w = max_i(0, w + pad_x(s));
    h = max_i(0, h + pad_y(s));
#if USE_INTRINSIC
    n->max_content = w;
    n->min_content = minimum_content(n, row);
    n->block_content = h;
#endif
    n->natural_width = n->w = measured_size(n, 1, w);
    n->natural_height = n->h = measured_size(n, 0, h);
}

#include "document.h"
#include "regions.h"
#include "flow.h"
#include "position.h"
