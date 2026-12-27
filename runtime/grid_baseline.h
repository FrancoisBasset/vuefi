#pragma once
// First and last baselines are independent sharing groups. A spanning
// item joins the row at its start or end respectively. Block-axis auto
// margins absorb free space before alignment and opt out of both groups.
static int grid_baseline_kind(Node *p, Node *a) {
    if (a->s.mt == MARGIN_AUTO || a->s.mb == MARGIN_AUTO) return 0;
    int align = align_of(p, a);
    return align == BASELINE || align == LAST_BASELINE ? align : 0;
}
static void grid_collect_baselines(Node *p) {
    for (int j = 0; j < p->flow_count; j++) {
        Node *a = item(p, j);
        int group = grid_baseline_kind(p, a);
        if (!group) continue;
        GridRange rows = grid_slot(a)->axis[1];
        if (group == BASELINE) {
            TrackSize *first = grid_sizes + rows.pos;
            int rise = margin(a->s.mt) + text_baseline(a, 0);
            first->rise = max_i(first->rise, rise);
        } else {
            TrackSize *last = grid_sizes + rows.pos + rows.count - 1;
            int drop = margin(a->s.mb) + a->h - text_baseline(a, 1);
            last->drop = max_i(last->drop, drop);
        }
    }
}
// Include the space needed above or below the aligned item in its
// intrinsic contribution. Short rows can then grow around mixed fonts.
static int grid_baseline_space(Node *p, Node *a, GridRange rows) {
    int group = grid_baseline_kind(p, a);
    if (group == BASELINE) return grid_sizes[rows.pos].rise - margin(a->s.mt) - text_baseline(a, 0);
    if (group == LAST_BASELINE)
        return grid_sizes[rows.pos + rows.count - 1].drop - margin(a->s.mb) - a->h + text_baseline(a, 1);
    return 0;
}
static void grid_place_baseline(Node *p, Node *a, TrackSize *first, TrackSize *last) {
    int group = grid_baseline_kind(p, a);
    if (group == BASELINE) a->fy = first->pos + first->rise - text_baseline(a, 0);
    if (group == LAST_BASELINE) a->fy = last->pos + last->size - last->drop - text_baseline(a, 1);
}
