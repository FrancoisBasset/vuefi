#pragma once
// Each table owns a small set of column tracks. Row membership is recorded
// in the tree, so a table inside a cell can lay itself out independently.
#define TABLE_COLUMNS 64
typedef struct {
    int width[TABLE_COLUMNS], until[TABLE_COLUMNS], x[TABLE_COLUMNS + 1];
    int cols, declared, first, last, rows;
} Table;

static void add_columns(Table *t, Node *col, int w, int inherited) {
    int span = col->cell.cols;
    if (span < 1 || span > TABLE_COLUMNS - t->declared) {
        check(0, L"Invalid table column span");
        return;
    }
    col->cell.col = t->declared;
    for (int k = 0; k < span; k++)
        t->width[t->declared++] = declared_size(col, 1, col->s.width, w, inherited);
    t->cols = max_i(t->cols, t->declared);
}
static void add_row(Table *t, int index) {
    Node *row = nodes + index;
    if (row->role != ROLE_ROW) {
        check(0, L"Expected a table row");
        return;
    }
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
        if (cols < 1 || cols > TABLE_COLUMNS || rows < 1 || rows > 512) {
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
            t->until[pos] = t->rows + rows;
        }
    }
    t->cols = max_i(t->cols, pos);
    t->rows++;
}
static void tracks(Table *t, int w) {
    int total = 0, automatic = 0;
    for (int j = 0; j < t->cols; j++) {
        total += t->width[j];
        automatic += !t->width[j];
    }
    // Preserve requested widths where possible. If every column is fixed,
    // or the table is narrower than their sum, distribute proportionally.
    int proportional = total > 0 && (!automatic || total >= w);
    int allocated = 0;
    for (int j = 0; j < t->cols; j++) {
        int amount = t->width[j];
        if (proportional) {
            allocated += amount;
            t->x[j + 1] = (int)((long long)w * allocated / total);
        } else {
            if (!amount) {
                amount = (w - total) / automatic--;
                total += amount;
            }
            t->x[j + 1] = t->x[j] + amount;
        }
    }
}
static void fit_columns(Table *t, Node *n, int y, int h) {
    int k = n->cell.col;
    n->fy = y;
    n->fx = t->x[k];
    n->w = t->x[k + n->cell.cols] - t->x[k];
    n->h = h;
}
static void size_table(int i, int w, int fixed) {
    Table t = {0};
    Node *table = nodes + i;
    int caption = 0;
    CHILDREN(i, c) {
        Node *a = nodes + c;
        switch (a->role) {
        case ROLE_CAPTION:
            a->w = w;
            size_children(c, 0);
            a->fy = caption;
            caption += a->h;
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
            CHILDREN(c, j) {
                add_row(&t, j);
            }
            break;
        default:
            check(0, L"Invalid child of table");
            return;
        }
        if (fault) return;
    }
    for (int r = t.first; r; r = nodes[r].cell.row) {
        CHILDREN(r, c) {
            Node *a = nodes + c;
            int k = a->cell.col;
            if (k >= t.declared && a->cell.cols == 1)
                t.width[k] = max_i(t.width[k], declared_size(a, 1, a->s.width, w, 0));
        }
    }
    int gap = table->s.border_spacing_x, dy = table->s.border_spacing_y;
    tracks(&t, max_i(0, w - gap * max_i(0, t.cols - 1)));
    for (int k = 0; k <= t.cols; k++)
        t.x[k] += k * gap;
    for (int r = t.first; r; r = nodes[r].cell.row) {
        Node *row = nodes + r;
        row->w = w;
        row->h = max_i(1, row->s.height);
        CHILDREN(r, c) {
            Node *a = nodes + c;
            fit_columns(&t, a, 0, a->h);
            a->w = max_i(0, a->w - gap);
            if (!a->s.border) a->s.border = table->cell.border;
            size_children(c, 0);
            if (a->cell.rows == 1) row->h = max_i(row->h, a->h);
        }
    }
    // A tall spanning cell adds only the height not supplied by other cells.
    for (int r = t.first; r; r = nodes[r].cell.row) {
        CHILDREN(r, c) {
            Node *a = nodes + c;
            int h = nodes[r].h, last = r;
            for (int j = 1; j < a->cell.rows; j++) {
                int next = nodes[last].cell.row;
                if (!next || nodes[next].parent != nodes[r].parent) break;
                h += nodes[next].h + dy;
                last = next;
            }
            nodes[last].h += max_i(0, a->h - h);
            a->cell.row = last;
        }
    }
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
    natural_height(i, y, fixed);
}
