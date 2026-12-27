#pragma once
static void v_region(Surface *s, Node *target) {
    int *p = target->shape;
    p[0] = 4;
    p[1] = s->image.width;
    p[2] = s->image.height;
    p[3] = p[4] = 0;
    target->region = p;
    s->target = 1 + (int)(target - nodes);
}
static void v_path(Surface *s, const Vertex *raw, int count) {
    for (int j = 0; j < count; j++) {
        Vertex point = v_point(s->brush.matrix, raw[j].x, raw[j].y);
        v_vertex(&s->path, point, raw[j].move);
        if (raw[j].closed && s->path.count) s->path.points[s->path.count - 1].closed = 1;
    }
}
static Affine v_object_box(Surface *s) {
    Affine undo, m = s->brush.matrix;
    if (!s->path.count || !v_invert(m, &undo)) return (Affine){0};
    double left = 65536, top = 65536, right = -65536, bottom = -65536;
    for (int j = 0; j < s->path.count; j++) {
        Vertex point = s->path.points[j];
        Vertex a = v_point(undo, point.x, point.y);
        if (a.x < left) left = a.x;
        if (a.x > right) right = a.x;
        if (a.y < top) top = a.y;
        if (a.y > bottom) bottom = a.y;
    }
    return v_mul(m, (Affine){right - left, 0, 0, bottom - top, left, top});
}
