#pragma once
// Reuse the normal layout engine for a non-interactive option fragment.
// Its only visual instances are the selected content and the popup row.
// Repositioning the fragment here cannot affect document flow or focus.
static void draw_choice(Node *control, int first, int x, int y, int width, int height, u32 ink) {
    if (width <= 0 || height <= 0) return;
    Node *root = nodes + first;
    if (root->hidden) return;
    measure(first);
    size_item(root, width, height, 1);
    size_branch(first, 0);
    place(first, x + margin(root->s.ml), y + scroll + max_i(0, (height - root->h) / 2));
    ClipRect outer = clip;
    clip.left = max_i(outer.left, x);
    clip.right = min_i(outer.right, x + width);
    clip.top = max_i(outer.top, y);
    clip.bottom = min_i(outer.bottom, y + height);
    for (int i = first; i < root->end; i++) {
        Node *n = nodes + i;
        if (n->hidden || n->s.invisible || !n->alpha) continue;
        int top = n->y - scroll;
        clip.alpha = n->alpha;
#if USE_COMPOSITE
        // Inside the select's layer the outer opacity is still pending.
        if (layer_depth) {
            int alpha = 255;
            for (int j = i; j >= first; j = nodes[j].parent)
                alpha = alpha * nodes[j].s.opacity / 255;
            clip.alpha = alpha;
        }
#endif
#if USE_PARAGRAPHS
        if (n->first_piece) {
            paint_pieces(n, n->s.bg, 0, n->s.color == control->s.color ? ink : n->s.color);
            continue;
        }
#endif
        draw_surface(n, top, n->s.bg);
        if (n->font) {
            u32 saved = n->s.color;
            if (saved == control->s.color) n->s.color = ink;
            draw_text(n, 0);
            n->s.color = saved;
        }
        if (n->image) draw_picture(n);
    }
    clip = outer;
}
