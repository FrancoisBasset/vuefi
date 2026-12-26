#pragma once
enum { POP_NONE, POP_OPTIONS, POP_FILES, POP_VOLUMES, POP_COLORS, POP_DATE, POP_WEEK, POP_CLOCK, POP_RGB };
static struct {
    u64 key;
    u64 choice;
    int type, x, y, w, h, top, at, rows, cols, total, year, month, offset, row_height;
    int day, value[3];
    int file_index[FILE_CAP + 4];
} popup;
static const u32 palette[] = {0x000000, 0x444444, 0x808080, 0xbfbfbf, 0xe6e6e6, 0xffffff, 0x801122, 0xcc2138,
                              0xff0000, 0xff7632, 0xf5bd00, 0xffff00, 0x14532d, 0x008000, 0x42b883, 0x00ff00,
                              0x12d3bb, 0x00ffff, 0x181869, 0x0000ff, 0x2368dd, 0x7d36be, 0xff00ff, 0xff89bd};
static void overlay_text(Text label, int x, int y, int w, int h, u32 ink) {
    if (w <= 0 || !label || used + length(label) + 1 >= COUNT(pool)) return;
    copy(pool + used, label, length(label) + 1);
    Node text = {.font = fonts, .x = x, .y = y + scroll, .w = w, .h = h, .start = used};
    text.s.size = fonts->size;
    text.s.color = ink;
    draw_text(&text, 0);
}
#if USE_FIELDS
static int report_height(Node *run, Text s, int width) {
    if (!s || !*s) return 0;
    int rows = 0;
    do {
        s += next_line(run, s, width);
        if (*s == '\n') ++s;
        while (*s == ' ')
            ++s;
        rows++;
    } while (*s);
    return rows * line_height(run) + 2;
}
#endif
#include "picker.h"
static int accepts_file(Text extensions, Text name) {
    if (!extensions || !*extensions) return 1;
    int dot = -1;
    for (int i = 0; name[i]; ++i)
        if (name[i] == '.') dot = i;
    if (dot < 0) return 0;
    while (*extensions) {
        while (*extensions == ' ' || *extensions == ',')
            extensions++;
        int i = 0, match = 1;
        while (*extensions && *extensions != ',' && *extensions != ' ') {
            int c = name[dot + i];
            if (c >= 'A' && c <= 'Z') c += 'a' - 'A';
            if (*extensions++ != c) match = 0;
            if (c) i++;
        }
        if (match && !name[dot + i]) return 1;
    }
    return 0;
}
static void file_list(Node *n) {
    popup.total = popup.top = popup.at = 0;
    popup.type = POP_FILES;
    if (sys.volume_count > 1) popup.file_index[popup.total++] = -2;
    if (sys.path[1]) popup.file_index[popup.total++] = -1;
    if (sys.file_page) popup.file_index[popup.total++] = -3;
    for (int i = 0; i < sys.file_count; i++)
        if (sys.files[i].directory || accepts_file(n->field.accept, sys.files[i].name))
            popup.file_index[popup.total++] = i;
    if (sys.more_files) popup.file_index[popup.total++] = -4;
    if (sys.volume_count > 1 && popup.total > 1) popup.at = 1;
}
static int popup_disabled(Node *n, int i) {
    return popup.type == POP_OPTIONS &&
           (i < 0 || i >= n->field.choices || choices[n->field.first + i].disabled);
}
static u64 choice_key(Node *n, int i) {
    Field *f = &n->field;
    if (i < 0 || i >= f->choices) return 0;
    Choice *c = choices + f->first + i;
    return f->numeric || (f->selection && f->selection->numeric) ? node_key(1, (u32)c->number)
                                                                 : text_key(c->value);
}
static void adjust_popup(Node *n) {
    int header = popup.type == POP_DATE || popup.type == POP_WEEK ? 28 : 0;
    popup.row_height = popup.type == POP_OPTIONS ? option_height(n) : 28;
    if (popup.type == POP_OPTIONS) popup.choice = choice_key(n, popup.at);
    popup.offset = 0;
    if (popup.type == POP_DATE && popup.cols == 7) {
        int y = popup.year - 1, days = y + y / 4 - y / 100 + y / 400;
        for (int m = 1; m < popup.month; m++)
            days += month_days(popup.year, m);
        popup.offset = days % 7;
    }
    popup.rows = min_i(popup.type == POP_COLORS ? 4 : 8,
                       max_i(1, (popup.total + popup.offset + popup.cols - 1) / popup.cols));
    popup.rows = min_i(popup.rows, max_i(1, (sys.height - 6) / popup.row_height));
    int row = (popup.at + popup.offset) / popup.cols;
    popup.top = clamp(popup.top, row - popup.rows + 1, row);
    popup.top = max_i(0, popup.top);
    popup.w = min_i(sys.width, max_i(n->w, popup.cols > 1 ? 210 : 180));
    popup.h = popup.rows * popup.row_height + 4 + header + (popup.type == POP_COLORS ? 32 : 0);
    if (numeric_popup()) {
        popup.w = min_i(sys.width, max_i(252, n->w));
        popup.h = popup.total * 40 + 44;
    }
    popup.x = clamp(n->x, 0, sys.width - popup.w);
    popup.y = n->y + n->h - scroll;
    if (popup.y + popup.h > sys.height) popup.y = max_i(0, n->y - scroll - popup.h);
}
static void popup_next(Node *n, int dir) {
    if (numeric_popup()) {
        spin_channel(-dir);
        return;
    }
    if (!popup.total) return;
    for (int i = 0; i < popup.total; ++i) {
        popup.at = (popup.at + dir + popup.total) % popup.total;
        if (!popup_disabled(n, popup.at)) break;
    }
    adjust_popup(n);
}
static void show_popup(Node *n) {
    Field *f = &n->field;
    memset(&popup, 0, sizeof(popup));
    popup.key = n->key;
    popup.cols = 1;
    if (f->type == FIELD_FILE) {
        popup.type = POP_FILES;
        refresh_files();
        file_list(n);
    } else if (f->type == FIELD_TIME)
        open_clock(n);
    else if (f->type == FIELD_WEEK) {
        Text date = date_valid(f->text, FIELD_WEEK) ? f->text : sys.date;
        popup.type = POP_WEEK;
        popup.cols = 7;
        popup.year = length(date) >= 4 ? clamp(decimal_at(date, 0, 4), 1, 9999) : 2000;
        popup.total = weeks(popup.year);
        popup.at = date_valid(date, FIELD_WEEK) ? decimal_at(date, 6, 2) - 1 : 0;
    } else if (f->type == FIELD_COLOR) {
        popup.type = POP_COLORS;
        popup.cols = 6;
        popup.total = COUNT(palette);
        for (int i = 0; i < popup.total; i++)
            if ((int)palette[i] == parse_color(f->text)) popup.at = i;
    } else if (f->type == FIELD_DATE || f->type == FIELD_DATETIME_LOCAL || f->type == FIELD_MONTH) {
        popup.type = POP_DATE;
        popup.cols = 7;
        Text date = date_valid(f->text, f->type) ? f->text : sys.date;
        popup.year = length(date) >= 7 ? decimal_at(date, 0, 4) : 2000;
        popup.month = length(date) >= 7 ? decimal_at(date, 5, 2) : 1;
        popup.year = clamp(popup.year, 1, 9999);
        popup.month = clamp(popup.month, 1, 12);
        if (f->type == FIELD_MONTH) {
            popup.cols = 3;
            popup.total = 12;
            popup.at = popup.month - 1;
        } else {
            popup.total = month_days(popup.year, popup.month);
            popup.at = length(date) >= 10 ? clamp(decimal_at(date, 8, 2) - 1, 0, popup.total - 1) : 0;
        }
    } else {
        popup.type = POP_OPTIONS;
        popup.total = f->choices;
        popup.at = max_i(0, f->selected);
        if (popup.total && popup_disabled(n, popup.at)) popup_next(n, 1);
    }
    adjust_popup(n);
}
// An open list may change on a timer or in a change handler. Keep the
// highlighted value when its row moves, and never read a removed row.
static void sync_choices(Node *n) {
    popup.total = n->field.choices;
#if USE_LISTBOX
    if (n->field.rows > 1) {
        popup.type = POP_NONE;
        return;
    }
#endif
    if (!popup.total) {
        popup.type = POP_NONE;
        return;
    }
    if (choice_key(n, popup.at) != popup.choice) {
        popup.at = clamp(popup.at, 0, popup.total - 1);
        for (int i = 0; i < popup.total; i++) {
            if (choice_key(n, i) == popup.choice && !popup_disabled(n, i)) {
                popup.at = i;
                break;
            }
        }
    }
    if (popup_disabled(n, popup.at)) popup_next(n, 1);
    adjust_popup(n);
}
static void calendar_page(int forward) {
    if (popup.type == POP_WEEK) {
        popup.year = clamp(popup.year + forward, 1, 9999);
        popup.total = weeks(popup.year);
        popup.at = min_i(popup.total - 1, popup.at);
    } else if (popup.cols == 3)
        popup.year = clamp(popup.year + forward, 1, 9999);
    else {
        int index = clamp((popup.year - 1) * 12 + popup.month - 1 + forward, 0, 9999 * 12 - 1);
        popup.month = index % 12 + 1;
        popup.year = index / 12 + 1;
        popup.total = month_days(popup.year, popup.month);
        popup.at = min_i(popup.total - 1, popup.at);
    }
}
static void date_pair(u16 *to, int value);
static void draw_option_row(Node *n, int id, int x, int y, int w, int h, int active, int list) {
    if (w <= 0 || h <= 0) return;
    Choice *item = choices + n->field.first + id;
    int rich = 0;
#if USE_RICH_CHOICES
    rich = item->face;
#endif
    int selected = !item->heading && choice_matches(&n->field, item);
    int tinted = rich || list;
    u32 ink = item->disabled ? 0x808080 : active && !tinted ? 0xffffff : list ? n->s.color : 0x111111;
    u32 background = active ? (tinted ? 0xe2edff : 0x185abc)
                     : list ? (selected ? 0xecf3fe : TRANSPARENT)
                            : 0xffffff;
    rect(x, y, w, h, 1, background, 0, 0);
    if (active && tinted) rect(x, y, 3, h, 1, 0x185abc, 0, 0);
    if (selected && w >= 24) rect(x + w - 15, y + (h - 7) / 2, 7, 7, 4, tinted ? 0x185abc : ink, 0, 0);
#if USE_RICH_CHOICES
    if (rich) {
        draw_choice(n, rich, x + 5, y + 3, w - 23, h - 6, ink);
        if (item->disabled && nodes[rich].s.bg == TRANSPARENT && nodes[rich].s.color == n->s.color) {
            for (int j = max_i(clip.top, y); j < min_i(clip.bottom, y + h); j++)
                for (int k = max_i(clip.left, x); k < min_i(clip.right, x + w); k++)
                    dot(k, j, 0xffffff, 106);
        }
        return;
    }
#endif
    overlay_text(item->label, x + 5, y + (h - 22) / 2, w - 23, 22, ink);
}
static void draw_popup(Node *n) {
    adjust_popup(n);
    int x = popup.x, y = popup.y, w = popup.w, h = popup.h;
    rect(x, y, w, h, 3, 0xffffff, 1, 0x666666);
    if (numeric_popup()) {
        draw_channels(x, y, w);
        return;
    }
    if (popup.type == POP_COLORS) {
        rect(x + 4, y + h - 31, w - 8, 27, 3, 0xe5edfc, 0, 0);
        overlay_text(L"Mix RGB   PgDn", x + 10, y + h - 28, w - 16, 24, 0x183f81);
    }
    if (popup.type == POP_DATE || popup.type == POP_WEEK) {
        u16 title[8] = {0};
        date_pair(title, popup.year / 100);
        date_pair(title + 2, popup.year);
        if (popup.cols == 7 && popup.type == POP_DATE) {
            title[4] = '-';
            date_pair(title + 5, popup.month);
        }
        overlay_text(title, x + w / 2 - (popup.cols == 7 ? 33 : 20), y + 3, 90, 22, 0x222222);
        for (int j = -5; j <= 5; j++) {
            int gap = j < 0 ? -j : j;
            rect(x + 10 + gap, y + 16 + j, 2, 1, 0, 0x333333, 0, 0);
            rect(x + w - 13 - gap, y + 16 + j, 2, 1, 0, 0x333333, 0, 0);
        }
        y += 28;
    }
    if (!popup.total) overlay_text(L"Empty", x + 7, y + 3, w - 12, 22, 0x777777);
    for (int i = 0; i < popup.cols * popup.rows; i++) {
        int id = popup.top * popup.cols + i - popup.offset;
        if (id < 0) continue;
        if (id >= popup.total) break;
        int left = x + 2 + i % popup.cols * (w - 4) / popup.cols,
            top = y + 2 + i / popup.cols * popup.row_height, cell = (w - 4) / popup.cols;
        int active = id == popup.at;
        if (popup.type == POP_COLORS) {
            rect(left + 1, top + 1, cell - 2, 26, 2, 0xffffff, active ? 2 : 1, active ? 0x000000 : 0xaaaaaa);
            rect(left + 4, top + 4, cell - 8, 20, 1, palette[id], 0, 0);
            continue;
        }
        if (popup.type == POP_OPTIONS) {
            draw_option_row(n, id, left, top, cell, popup.row_height, active, 0);
            continue;
        }
        u32 bg = active ? 0x185abc : 0xffffff;
        u32 fg = popup_disabled(n, id) ? 0x888888 : active ? 0xffffff : 0x111111;
        rect(left, top, cell, popup.row_height, 1, bg, 0, 0);
        Text label = 0;
        u16 digits[16];
        if (popup.type == POP_DATE || popup.type == POP_WEEK) {
            int_string(digits, id + 1);
            label = digits;
        } else if (popup.type == POP_VOLUMES) {
            label = sys.volumes[id].name;
        } else if (popup.type == POP_FILES) {
            int index = popup.file_index[id];
            label = index == -2   ? L"Change volume..."
                    : index == -3 ? L"Previous files"
                    : index == -4 ? L"More files"
                    : index < 0   ? L".."
                                  : sys.files[index].name;
            if (index >= 0 && sys.files[index].directory)
                rect(left + cell - 15, top + 10, 9, 7, 1, 0xe0a12a, 0, 0);
        }
        overlay_text(label, left + 5, top + (popup.row_height - 22) / 2, cell - (popup.cols > 1 ? 6 : 23), 22,
                     fg);
    }
    if (popup.total > popup.rows && popup.cols == 1)
        rect(x + w - 4, y + 2 + popup.top * (h - 4) / popup.total, 2,
             max_i(4, popup.rows * (h - 4) / popup.total), 1, 0x888888, 0, 0);
}
static void date_pair(u16 *to, int value) {
    to[0] = (u16)('0' + value / 10 % 10);
    to[1] = (u16)('0' + value % 10);
}
static void step_clock(Node *n, int step) {
    u16 *s = n->field.text;
    int care = n->state->caret;
    if (n->field.type == FIELD_WEEK) {
        if (!date_valid(s, FIELD_WEEK)) {
            copy(s, L"2000-W01", TEXT_CAP);
            if (length(sys.date) >= 4)
                for (int j = 0; j < 4; j++)
                    s[j] = sys.date[j];
        }
        int year = decimal_at(s, 0, 4), week = decimal_at(s, 6, 2);
        if (care <= 4)
            year = clamp(year + step, 1, 9999);
        else
            week = clamp(week + step, 1, 53);
        date_pair(s, year / 100);
        date_pair(s + 2, year);
        date_pair(s + 6, week);
        if (!date_valid(s, FIELD_WEEK)) date_pair(s + 6, 52);
    } else {
        if (n->field.type == FIELD_DATETIME_LOCAL) {
            if (!date_valid(s, FIELD_DATETIME_LOCAL)) copy(s, L"2000-01-01T00:00", TEXT_CAP);
            s += 11;
            care -= 11;
        }
        if (!time_valid(s)) copy(s, L"00:00", TEXT_CAP);
        int seconds = length(s) > 5;
        int at = care <= 2 ? 0 : care <= 5 || !seconds ? 3 : 6;
        int max = at ? 60 : 24;
        date_pair(s + at, (decimal_at(s, at, 2) + step + max) % max);
    }
    n->state->invalid = 0;
}
static void choose_day(Node *n, int day) {
    u16 *v = n->field.text;
    if (n->field.type == FIELD_DATETIME_LOCAL && !date_valid(v, FIELD_DATETIME_LOCAL))
        copy(v, L"2000-01-01T00:00", TEXT_CAP);
    date_pair(v, popup.year / 100);
    date_pair(v + 2, popup.year);
    v[4] = '-';
    date_pair(v + 5, popup.month);
    if (n->field.type == FIELD_MONTH)
        v[7] = 0;
    else {
        v[7] = '-';
        date_pair(v + 8, day);
        if (n->field.type == FIELD_DATE) v[10] = 0;
    }
}
static int pick_popup(Node *n) {
    int i = popup.at;
    if (i < 0 || i >= popup.total || popup_disabled(n, i)) return 0;
    if (popup.type == POP_VOLUMES) {
        choose_volume(i);
        file_list(n);
        return 0;
    }
    if (popup.type == POP_FILES) {
        int index = popup.file_index[i];
        if (index == -2) {
            popup.type = POP_VOLUMES;
            popup.top = 0;
            popup.total = sys.volume_count;
            popup.at = sys.volume;
            return 0;
        }
        if (index >= sys.file_count) {
            file_list(n);
            return 0;
        }
        if (index < 0 || sys.files[index].directory) {
            if (index == -3 || index == -4)
                page_files(index == -3 ? -1 : 1);
            else if (index == -1)
                parent_dir();
            else
                open_entry(index);
            file_list(n);
            return 0;
        }
        Text selected = entry_path(sys.files[index].name);
        if (length(selected) >= TEXT_CAP) {
            sys.status = L"File path too long";
            return 0;
        }
        copy(n->field.text, selected, TEXT_CAP);
    } else if (popup.type == POP_RGB)
        color_text(mixed_rgb(), n->field.text);
    else if (popup.type == POP_CLOCK) {
        u16 *v = n->field.text;
        if (n->field.type == FIELD_DATETIME_LOCAL) {
            choose_day(n, popup.day);
            v[10] = 'T';
            v += 11;
        }
        write_clock(v);
    } else if (popup.type == POP_WEEK) {
        u16 *v = n->field.text;
        date_pair(v, popup.year / 100);
        date_pair(v + 2, popup.year);
        v[4] = '-';
        v[5] = 'W';
        date_pair(v + 6, i + 1);
        v[8] = 0;
    } else if (popup.type == POP_DATE) {
        if (n->field.type == FIELD_DATETIME_LOCAL) {
            popup.day = i + 1;
            open_clock(n);
            adjust_popup(n);
            return 0;
        }
        if (popup.cols == 3) popup.month = i + 1;
        choose_day(n, i + 1);
    } else if (popup.type == POP_COLORS)
        color_text(palette[i], n->field.text);
    else
        select_option(n, i);
    if (!n->field.multiple) popup.type = POP_NONE;
    n->state->anchor = n->state->caret = length(n->field.text);
    n->state->invalid = 0;
    return 1;
}
