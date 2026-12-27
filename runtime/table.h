#pragma once
// Each table owns a small set of column tracks. Row membership is recorded
// in the tree, so a table inside a cell can lay itself out independently.
#define TABLE_COLUMNS 64
typedef struct {
    int width[TABLE_COLUMNS], minimum[TABLE_COLUMNS], until[TABLE_COLUMNS], x[TABLE_COLUMNS + 1];
    int cols, declared, first, last, rows;
    u64 specified;
} Table;
#if USE_COLLAPSE
// Index by row node so nested tables cannot overwrite each other's spans.
// The memory is absent from applications without collapsed borders.
static u16 occupants[MAX_NODES][TABLE_COLUMNS];
#endif

static void add_columns(Table *t, Node *col, int w, int inherited) {
    int span = col->cell.cols;
    if (span < 1 || span > TABLE_COLUMNS - t->declared) {
        check(0, L"Invalid table column span");
        return;
    }
    col->cell.col = t->declared;
    for (int k = 0; k < span; k++) {
        int j = t->declared++;
        t->width[j] = min_i(16777216, width_of(col, w, inherited));
        if (t->width[j]) t->specified |= 1ULL << j;
    }
    t->cols = max_i(t->cols, t->declared);
}
static void add_row(Table *t, int index) {
    Node *row = nodes + index;
    if (row->role != ROLE_ROW) {
        check(0, L"Expected a table row");
        return;
    }
    int same_group = t->last && nodes[t->last].parent == row->parent;
    if (!same_group) memset(t->until, 0, sizeof(t->until));
    row->cell.col = t->last; // previous row, across group boundaries
    row->cell.row = 0;
#if USE_COLLAPSE
    for (int j = 0; j < TABLE_COLUMNS; j++)
        occupants[index][j] = t->until[j] > t->rows ? occupants[t->last][j] : 0;
#endif
    if (t->last)
        nodes[t->last].cell.row = index;
    else
        t->first = index;
    t->last = index;
    int pos = 0;
    CHILDREN(index, c) {
        Node *a = nodes + c;
        if (a->role != ROLE_CELL) {
            check(0, L"Expected th or td inside tr");
            return;
        }
        int cols = a->cell.cols, rows = a->cell.rows;
        if (cols < 1 || cols > TABLE_COLUMNS || rows < 0 || rows > 512) {
            check(0, L"Invalid cell span");
            return;
        }
        while (pos < TABLE_COLUMNS && t->until[pos] > t->rows)
            pos++;
        if (cols > TABLE_COLUMNS - pos) {
            check(0, L"Table exceeds 64 columns");
            return;
        }
        a->cell.col = pos;
        for (int k = 0; k < cols; k++, pos++) {
            if (t->until[pos] > t->rows) {
                check(0, L"Overlapping table cells");
                return;
            }
            t->until[pos] = t->rows + (rows ? rows : MAX_NODES);
#if USE_COLLAPSE
            occupants[index][pos] = c;
#endif
        }
    }
    t->cols = max_i(t->cols, pos);
    t->rows++;
}
// Declared columns take precedence. Single cells contribute before
// spanning cells, so an explicit span only adds its remaining shortfall.
static void column_limits(Table *t, int w, int gap, int fixed) {
    for (int pass = 0; pass < 2; pass++) {
        for (int r = t->first; r; r = nodes[r].cell.row) {
            CHILDREN(r, c) {
                Node *n = nodes + c;
                int first = n->cell.col, span = n->cell.cols;
                if ((span > 1) != pass) continue;
                int requested = n->s.width ? min_i(16777216, width_of(n, w, 0)) : 0;
                int minimum = fixed ? 0 : min_i(16777216, bound_size(n, 1, n->min_content, w, 0));
                if (span == 1) {
                    t->minimum[first] = max_i(t->minimum[first], minimum);
                    if (!(t->specified & (1ULL << first)))
                        t->width[first] = max_i(t->width[first], requested);
                    continue;
                }
                int remaining = max_i(minimum, requested) - (span - 1) * gap, flexible = 0;
                for (int k = first; k < first + span; k++) {
                    remaining -= max_i(t->width[k], t->minimum[k]);
                    flexible += !t->width[k];
                }
                if (remaining <= 0 || !flexible) continue;
                for (int k = first; k < first + span; k++) {
                    if (t->width[k]) continue;
                    int extra = remaining / flexible--;
                    remaining -= extra;
                    if (fixed)
                        t->width[k] = extra;
                    else
                        t->minimum[k] += extra;
                }
            }
            if (fixed) break;
        }
    }
}

static void tracks(Table *t, int w) {
    int reserved = 0, automatic = 0, minimum = 0, preferred = 0;
    for (int k = 0; k < t->cols; k++) {
        int floor = t->minimum[k];
        minimum += floor;
        if (t->width[k]) {
            t->width[k] = max_i(floor, t->width[k]);
            reserved += t->width[k];
        } else
            automatic++;
        preferred += max_i(floor, t->width[k]);
    }
    // When all preferred sizes fit, divide the remainder evenly among
    // automatic columns. Freeze any that need more than their share.
    if (preferred <= w && automatic) {
        for (int j = 0; j < t->cols && automatic; j++) {
            int froze = 0;
            for (int k = 0; k < t->cols; k++) {
                if (t->width[k] || !automatic || t->minimum[k] <= (w - reserved) / automatic) continue;
                t->width[k] = t->minimum[k];
                reserved += t->width[k];
                automatic--;
                froze = 1;
            }
            if (!froze) break;
        }
        for (int k = 0; k < t->cols; k++) {
            if (!t->width[k]) {
                t->width[k] = (w - reserved) / automatic--;
                reserved += t->width[k];
            }
            t->x[k + 1] = t->x[k] + t->width[k];
        }
        return;
    }
    // An undersized box first shrinks the extra space above each
    // minimum. If even the minima do not fit, scale them proportionally.
    int shrink = w < preferred && w > minimum;
    int total = shrink ? preferred - minimum : w <= minimum ? minimum : preferred;
    if (!total) return;
    int used = 0, base = 0;
    for (int k = 0; k < t->cols; k++) {
        int floor = t->minimum[k], goal = max_i(floor, t->width[k]);
        if (shrink) {
            base += floor;
            used += goal - floor;
        } else
            used += w <= minimum ? floor : goal;
        t->x[k + 1] = base + (int)((long long)(shrink ? w - minimum : w) * used / total);
    }
}
static void fit_columns(Table *t, Node *n, int y, int h) {
    int k = n->cell.col;
    n->fy = y;
    n->fx = t->x[k];
    n->w = t->x[k + n->cell.cols] - t->x[k];
    n->h = h;
}
// A declared or minimum table height also belongs to the rows. Preserve
// explicit row heights when possible, and distribute the remainder before
// positioning groups so rowspans and captions see the final geometry.
static void stretch_rows(Table *t, Node *table, int decoration, int fixed) {
    if (!fixed && !table->s.height && !table->s.min_height) return;
    int used = decoration + pad_y(&table->s), flexible = 0;
    for (int r = t->first; r; r = nodes[r].cell.row) {
        used += nodes[r].h;
        if (!nodes[r].s.height) flexible++;
    }
    int target = fixed || table->s.height ? table->h : bound_size(table, 0, used, table->limit_h, 0);
    int extra = target - used, remaining = flexible ? flexible : t->rows;
    for (int r = t->first; r && extra > 0; r = nodes[r].cell.row) {
        if (flexible && nodes[r].s.height) continue;
        int share = extra / remaining--;
        nodes[r].h += share;
        extra -= share;
    }
}
static void size_table(int i, int w, int fixed) {
    Table t = {0};
    Node *table = nodes + i;
    int caption = 0, bottom_caption = 0;
    CHILDREN(i, c) {
        Node *a = nodes + c;
        switch (a->role) {
        case ROLE_CAPTION:
            a->w = w;
            size_children(c, 0);
            if (a->s.caption_bottom) {
                a->fy = bottom_caption;
                bottom_caption += a->h;
            } else {
                a->fy = caption;
                caption += a->h;
            }
            break;
        case ROLE_COL:
            add_columns(&t, a, w, 0);
            break;
        case ROLE_COLUMNS: {
            int start = t.declared;
            CHILDREN(c, j) {
                if (nodes[j].role != ROLE_COL) {
                    check(0, L"Expected col inside colgroup");
                    return;
                }
                add_columns(&t, nodes + j, w, declared_size(a, 1, a->s.width, w, 0));
            }
            if (start == t.declared)
                add_columns(&t, a, w, 0);
            else {
                a->cell.col = start;
                a->cell.cols = t.declared - start;
            }
            break;
        }
        case ROLE_ROW:
            add_row(&t, c);
            break;
        case ROLE_ROWS:
            a->cell.row = 0;
            a->h = 0;
            a->w = w;
            CHILDREN(c, j) {
                add_row(&t, j);
                if (fault) return;
            }
            break;
        default:
            check(0, L"Invalid child of table");
            return;
        }
        if (fault) return;
    }
    int gap = table->s.collapse ? 0 : table->s.border_spacing_x,
        dy = table->s.collapse ? 0 : table->s.border_spacing_y;
    column_limits(&t, w, gap, table->s.fixed_columns);
    tracks(&t, max_i(0, w - gap * max_i(0, t.cols - 1)));
    for (int k = 0; k <= t.cols; k++)
        t.x[k] += k * gap;
    for (int r = t.first; r; r = nodes[r].cell.row) {
        Node *row = nodes + r;
        row->w = w;
        row->h = max_i(1, height_of(row, table->h, 0));
        CHILDREN(r, c) {
            Node *a = nodes + c;
#if USE_SPACING
            resolve_edges(a, w);
#endif
            fit_columns(&t, a, 0, height_of(a, table->h, a->natural_height));
            a->w = max_i(0, a->w - gap);
            if (!a->s.border) a->s.border = table->cell.border;
            a->s.collapse = table->s.collapse;
            size_children(c, 0);
            if (a->cell.rows == 1) row->h = max_i(row->h, a->h);
        }
    }
    // A tall spanning cell adds only the height not supplied by other cells.
    for (int r = t.first; r; r = nodes[r].cell.row) {
        CHILDREN(r, c) {
            Node *a = nodes + c;
            int h = nodes[r].h, last = r;
            for (int j = 1; !a->cell.rows || j < a->cell.rows; j++) {
                int next = nodes[last].cell.row;
                if (!next || nodes[next].parent != nodes[r].parent) break;
                h += nodes[next].h + dy;
                last = next;
            }
            nodes[last].h += max_i(0, a->h - h);
            a->cell.row = last;
        }
    }
    stretch_rows(&t, table, caption + bottom_caption + max_i(0, t.rows - 1) * dy, fixed);
    int y = caption;
    for (int r = t.first; r; r = nodes[r].cell.row) {
        Node *row = nodes + r;
        row->fy = y;
        if (row->parent != i) {
            Node *group = nodes + row->parent;
            if (!group->cell.row) {
                group->fy = y;
                group->h = 0;
                group->w = w;
                group->cell.row = r;
            }
            row->fy -= group->fy;
            group->h += row->h + (group->cell.row == r ? 0 : dy);
        }
        y += row->h + (row->cell.row ? dy : 0);
    }
    for (int r = t.first; r; r = nodes[r].cell.row) {
        CHILDREN(r, c) {
            Node *last = nodes + nodes[c].cell.row;
            Node *cell = nodes + c;
            int extra = last->fy + last->h - nodes[r].fy - cell->h;
            cell->h += extra;
            int move = offset(cell->s.vertical, extra);
            if (!cell->font && move) {
                CHILDREN(c, j) {
                    nodes[j].fy += move;
                }
            }
        }
    }
    CHILDREN(i, c) {
        Node *a = nodes + c;
        if (a->role == ROLE_CAPTION && a->s.caption_bottom) a->fy += y;
        if (a->role == ROLE_COL || a->role == ROLE_COLUMNS) {
            fit_columns(&t, a, caption, y - caption);
            a->w = max_i(0, a->w - gap);
            CHILDREN(c, j) {
                fit_columns(&t, nodes + j, 0, y - caption);
                nodes[j].fx -= a->fx;
                nodes[j].w = max_i(0, nodes[j].w - gap);
            }
        }
    }
    natural_height(i, y + bottom_caption, fixed);
}
