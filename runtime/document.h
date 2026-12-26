#pragma once
// Document layout uses the same bounded tree as flex layout. Relative
// offsets survive until placement, including when a dialog is centered.
static void size_children(int i, int fixed_height);
static void natural_height(int i, int h, int fixed) {
    Node *n = nodes + i;
    h += 2 * n->s.py;
    if (!i)
        n->h = max_i(n->h, h);
    else if (!fixed && !n->s.height)
        n->h = h;
}
static void marker(u16 *to, int number, int format) {
    int len = 0;
    if ((format == 1 || format == 2) && number > 0) {
        u16 rev[10];
        while (number) {
            --number;
            rev[len++] = (format == 1 ? 'a' : 'A') + (number % 26);
            number /= 26;
        }
        for (int j = 0; j < len; j++)
            to[j] = rev[len - 1 - j];
    } else if (format >= 3 && number > 0 && number < 4000) {
        static const int values[] = {1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1};
        static const Text letters[] = {L"M",  L"CM", L"D",  L"CD", L"C",  L"XC", L"L",
                                       L"XL", L"X",  L"IX", L"V",  L"IV", L"I"};
        for (int j = 0; j < COUNT(values); j++)
            while (number >= values[j]) {
                number -= values[j];
                for (Text t = letters[j]; *t; t++)
                    to[len++] = (u16)(*t + (format == 3 ? 32 : 0));
            }
    } else {
        int_string(to, number);
        len = length(to);
    }
    to[len++] = '.';
    to[len] = 0;
}
static void number_items(int i) {
    Node *list = nodes + i;
    int total = 0;
    CHILDREN(i, c) {
        if (nodes[c].role == ROLE_ITEM) total++;
    }
    int number = list->list.custom ? list->list.number : list->list.reversed ? total : 1;
    int width = 0;
    CHILDREN(i, c) {
        Node *item = nodes + c;
        if (item->role != ROLE_ITEM) continue;
        if (item->list.custom) number = item->list.number;
        if (list->role == ROLE_LIST)
            item->list.marker[0] = 0x2022;
        else
            marker(item->list.marker, number, list->list.format);
        number = (int)((u32)number + (list->list.reversed ? -1 : 1));
        Node run = {.font = fonts};
        width = max_i(width, string_width(&run, item->list.marker, 24));
    }
    list->s.px = max_i(list->s.px, width + 8);
}

static void align_line(int first, int stop, int y, int h, int used, int w, Style *s) {
    int offset_x = offset(s->text_align, w - used);
    for (int j = first; j < stop; j = nodes[j].end) {
        Node *a = nodes + j;
        if (a->hidden || j == root_modal) continue;
        a->fy = y + (h - a->h) / 2 + a->s.shift;
        a->fx += offset_x;
        if (s->rtl) a->fx = w - a->w - a->fx;
    }
}
static void size_inline(int i, int w, int fixed) {
    Node *n = nodes + i;
    int first = i + 1, x = 0, y = 0, h = 0;
    if (n->role == ROLE_RUBY) {
        // The base and its annotation have independent line boxes.
        int top = 0, bottom = 0, base = 0;
        CHILDREN(i, c) {
            Node *a = nodes + c;
            a->w = min_i(w, a->w);
            size_children(c, 0);
            if (a->role == ROLE_ANNOTATION)
                top = max_i(top, a->h);
            else {
                bottom = max_i(bottom, a->h);
                base += a->w;
            }
        }
        x = (w - base) / 2;
        CHILDREN(i, c) {
            Node *a = nodes + c;
            if (a->role == ROLE_ANNOTATION) {
                a->fx = (w - a->w) / 2;
                a->fy = 0;
            } else {
                a->fx = x;
                a->fy = top;
                x += a->w;
            }
        }
        natural_height(i, top + bottom, fixed);
        return;
    }
    CHILDREN(i, c) {
        Node *a = nodes + c;
        int br = a->role == ROLE_BREAK;
        a->w = dimension(a->s.width, w, min_i(w, a->w));
        if (br || (x && x + n->s.gap + a->w > w && n->s.preserve < 2)) {
            if (!h && br) h = line_height(n);
            align_line(first, c, y, h, x, w, &n->s);
            y += h;
            x = h = 0;
            first = c;
        }
        if (br || a->role == ROLE_SOFT_BREAK) {
            a->fx = x;
            a->fy = y;
            continue;
        }
        if (x) x += n->s.gap;
        if (a->image && !a->s.height) {
            int inner = max_i(0, a->w - 2 * (a->s.px + a->s.border));
            a->h = inner * a->image->height / a->image->width + 2 * (a->s.py + a->s.border);
        }
        size_children(c, 0);
        a->fx = x;
        x += a->w;
        h = max_i(h, a->h);
    }
    align_line(first, n->end, y, h, x, w, &n->s);
    natural_height(i, y + h, fixed);
}
#include "table.h"
