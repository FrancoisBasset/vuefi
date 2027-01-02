#pragma once
#include "scene.h"
#include "raster.h"
static void t3_draw_mesh(T3View *v, T3Node *node) {
    static T3Clip transformed[4096];
    const T3Geometry *g = node->geometry;
    if (g->count > COUNT(transformed)) {
        check(0, L"Three geometry exceeds 4096 vertices");
        return;
    }
    T3Matrix model = t3_multiply(node->world, t3_resize(g->scale.x, g->scale.y, g->scale.z));
    double sign;
    T3Matrix normal = t3_normals(&model, &sign);
    T3Material *material = node->material;
    for (int i = 0; i < g->count; i++) {
        const T3Vertex *a = g->vertices + i;
        T3Vector world = t3_point(&model, t3_xyz(a->x, a->y, a->z));
        T3Vector local = t3_sub(world, v->eye);
        T3Vector n = t3_unit(t3_direction(&normal, t3_xyz(a->nx, a->ny, a->nz)));
        T3Clip *p = transformed + i;
        p->color = t3_light(v, material, world, n);
        p->x = t3_dot(v->x, local) * v->sx + v->dx;
        p->y = t3_dot(v->y, local) * v->sy + v->dy;
        p->z = -t3_dot(v->z, local);
        p->w = v->perspective ? p->z : 1;
        p->u = a->u;
        p->v = a->v;
        p->mask = 0;
        if (!(v_abs(p->x) < 1e20 && v_abs(p->y) < 1e20 && v_abs(p->z) < 1e20)) {
            check(0, L"Invalid Three transform");
            return;
        }
        for (int j = 0; j < 6; j++)
            if (t3_distance(v, p, j) < 0) p->mask |= 1u << j;
    }
    v->renderer->calls++;
    for (int i = 0; i < g->triangles; i++) {
        T3Face face = g->faces[i];
        t3_clip(v, material, sign, transformed + face.a, transformed + face.b, transformed + face.c);
    }
}
static void t3_clear_frame(T3Renderer *r, int color, int alpha) {
    int length = t3_width(r) * t3_height(r);
    u8 *p = t3_target(r);
    for (int i = 0; i < length; i++, p += 4) {
        p[0] = color >> 16;
        p[1] = color >> 8;
        p[2] = color;
        p[3] = alpha;
    }
    memset(r->depth, 0, (usize)length * sizeof(float));
}
// Resolve a two-by-two supersampled frame into straight RGBA. Weight each
// channel by coverage so a transparent canvas has no black fringe at edges.
static void t3_resolve(T3Renderer *r) {
    if (!r->samples) return;
    int width = t3_width(r), height = t3_height(r);
    u8 *out = r->surface->data;
    for (int y = 0; y < height; y += 2)
        for (int x = 0; x < width; x += 2, out += 4) {
            const u8 *a = r->samples + 4 * (y * width + x), *b = a + 4 * width;
            int alpha = a[3] + a[7] + b[3] + b[7];
            for (int i = 0; i < 3; i++) {
                int sum = a[i] * a[3] + a[i + 4] * a[7] + b[i] * b[3] + b[i + 4] * b[7];
                out[i] = alpha ? (u8)((sum + alpha / 2) / alpha) : 0;
            }
            out[3] = (u8)((alpha + 2) / 4);
        }
}
static void t3_render(T3Renderer *r, T3Node *scene, T3Node *camera) {
    static T3View view;
    if (r->disposed || !r->surface) {
        check(0, L"Render with a live Three renderer");
        return;
    }
    view = (T3View){.renderer = r};
    r->calls = r->triangles = 0;
    if (!t3_view(&view, camera)) {
        check(0, L"Invalid Three camera or clipping planes");
        return;
    }
    t3_clear_frame(r, scene->background >= 0 ? scene->background : r->clear,
                   scene->background >= 0 ? 255 : r->alpha);
    t3_collect(&view, scene, 0, 0);
    for (int i = 0; i < view.count && !fault; i++)
        t3_draw_mesh(&view, view.draw[i].mesh);
    t3_resolve(r);
}
