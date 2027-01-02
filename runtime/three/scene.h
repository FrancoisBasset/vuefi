#pragma once
#include "algebra.h"
enum { T3_OBJECT, T3_SCENE, T3_MESH, T3_PERSPECTIVE, T3_ORTHO, T3_AMBIENT, T3_DIRECTIONAL, T3_POINT };
enum { T3_BASIC, T3_LAMBERT, T3_NORMAL };
typedef struct {
    float x, y, z, nx, ny, nz, u, v;
} T3Vertex;
typedef struct {
    u16 a, b, c;
} T3Face;
typedef struct {
    const T3Vertex *vertices;
    const T3Face *faces;
    int count, triangles;
    T3Vector scale;
    int disposed;
} T3Geometry;
typedef struct {
    int shading, color, side, wireframe, transparent, testDepth, writeDepth;
    double opacity;
    const Image *texture;
    int disposed;
} T3Material;
typedef struct T3Node T3Node;
struct T3Node {
    int kind, visible, background, color;
    double intensity, distance;
    T3Vector position, rotation, scale, quaternion, up, target;
    int orient;
    double fov, aspect, near, far, left, right, top, bottom, zoom;
    T3Matrix world;
    T3Geometry *geometry;
    T3Material *material;
    T3Node *parent, *child, *next;
};
typedef struct {
    Surface *surface;
    float *depth;
    u8 *samples;
    int clear, alpha, disposed, animation;
    int calls, triangles;
} T3Renderer;
static int t3_width(T3Renderer *r) {
    return r->surface->image.width * (r->samples ? 2 : 1);
}
static int t3_height(T3Renderer *r) {
    return r->surface->image.height * (r->samples ? 2 : 1);
}
static u8 *t3_target(T3Renderer *r) {
    return r->samples ? r->samples : r->surface->data;
}
static T3Node t3_node(int kind) {
    return (T3Node){.kind = kind,
                    .visible = 1,
                    .background = -1,
                    .color = 0xffffff,
                    .intensity = 1,
                    .scale = {1, 1, 1},
                    .quaternion = {0, 0, 0, 1},
                    .up = {0, 1, 0},
                    .zoom = 1,
                    .world = t3_id()};
}
static void t3_remove(T3Node *parent, T3Node *node) {
    if (node->parent != parent || !parent) return;
    T3Node **link = &parent->child;
    while (*link && *link != node)
        link = &(*link)->next;
    if (*link == node) *link = node->next;
    node->parent = node->next = 0;
}
static void t3_attach(T3Node *parent, T3Node *node) {
    int depth = 0;
    for (T3Node *p = parent; p; p = p->parent) {
        if (p == node || ++depth > 32) {
            check(0, L"Three scene cycle or depth over 32");
            return;
        }
    }
    t3_remove(node->parent, node);
    T3Node **link = &parent->child;
    while (*link)
        link = &(*link)->next;
    *link = node;
    node->parent = parent;
}
static void t3_clear(T3Node *node) {
    while (node->child)
        t3_remove(node, node->child);
}
static T3Matrix t3_local(T3Node *n) {
    T3Matrix m;
    if (n->orient == 2) {
        int camera = n->kind == T3_PERSPECTIVE || n->kind == T3_ORTHO;
        m = t3_look(camera ? t3_sub(n->position, n->target) : t3_sub(n->target, n->position), n->up);
    } else
        m = t3_rotate(n->orient ? t3_qunit(n->quaternion) : t3_euler(n->rotation));
    return t3_trs(n->position, m, n->scale);
}
static T3Matrix t3_world(T3Node *n) {
    T3Matrix m = t3_local(n);
    int depth = 0;
    for (T3Node *p = n->parent; p; p = p->parent) {
        if (++depth > 32) {
            check(0, L"Three scene depth over 32");
            break;
        }
        m = t3_multiply(t3_local(p), m);
    }
    return m;
}
typedef struct {
    T3Node *mesh;
    double z;
} T3Draw;
typedef struct {
    T3Renderer *renderer;
    T3Vector eye, x, y, z, ambient;
    int perspective;
    double near, far, sx, sy, dx, dy;
    T3Node *lights[8];
    T3Draw draw[128];
    int count, lit, visited, faces;
} T3View;
static T3Vector t3_rgb(int c) {
    return t3_xyz(((c >> 16) & 255) / 255., ((c >> 8) & 255) / 255., (c & 255) / 255.);
}
static int t3_view(T3View *v, T3Node *cam) {
    T3Matrix m = t3_world(cam);
    v->eye = t3_column(&m, 3);
    v->x = t3_unit(t3_column(&m, 0));
    v->y = t3_unit(t3_column(&m, 1));
    v->z = t3_unit(t3_column(&m, 2));
    v->near = cam->near;
    v->far = cam->far;
    if (!(cam->near >= 0 && cam->far > cam->near && cam->zoom > 0)) return 0;
    v->perspective = cam->kind == T3_PERSPECTIVE;
    if (v->perspective) {
        if (!(cam->aspect > 0 && cam->near > 0 && cam->fov > 0 && cam->fov < 180)) return 0;
        v->sy = cam->zoom / mod_tan(cam->fov * V_PI / 360.);
        v->sx = v->sy / cam->aspect;
    } else {
        double w = cam->right - cam->left, h = cam->top - cam->bottom;
        if (!w || !h) return 0;
        v->sx = 2 * cam->zoom / w;
        v->sy = 2 * cam->zoom / h;
        v->dx = -(cam->right + cam->left) * .5 * v->sx;
        v->dy = -(cam->top + cam->bottom) * .5 * v->sy;
    }
    return 1;
}
static void t3_collect(T3View *v, T3Node *node, const T3Matrix *parent, int depth) {
    if (!node->visible || fault) return;
    if (++v->visited > 512 || depth > 32) {
        check(0, L"Three scene exceeds 512 nodes or depth 32");
        return;
    }
    node->world = t3_local(node);
    if (parent) node->world = t3_multiply(*parent, node->world);
    if (node->kind == T3_MESH && !node->material->disposed && !node->geometry->disposed) {
        if (v->count == COUNT(v->draw) || (v->faces += node->geometry->triangles) > 65536) {
            check(0, L"Three frame exceeds 128 meshes or 65536 triangles");
            return;
        }
        // Opaque objects draw first. Sort transparent objects back-to-front.
        int i = v->count++;
        double z =
            node->material->transparent ? t3_dot(v->z, t3_sub(t3_column(&node->world, 3), v->eye)) : -1e30;
        while (i && v->draw[i - 1].z > z) {
            v->draw[i] = v->draw[i - 1];
            --i;
        }
        v->draw[i] = (T3Draw){node, z};
    }
    if (node->kind == T3_AMBIENT)
        v->ambient = t3_add(v->ambient, t3_scale(t3_rgb(node->color), node->intensity));
    if (node->kind == T3_POINT || node->kind == T3_DIRECTIONAL) {
        if (v->lit == COUNT(v->lights)) {
            check(0, L"Three supports eight directional or point lights");
            return;
        }
        v->lights[v->lit++] = node;
    }
    for (T3Node *child = node->child; child && !fault; child = child->next)
        t3_collect(v, child, &node->world, depth + 1);
}
static T3Vector t3_light(T3View *v, T3Material *mat, T3Vector p, T3Vector n) {
    if (mat->shading == T3_NORMAL)
        return t3_xyz(.5 + .5 * t3_dot(n, v->x), .5 + .5 * t3_dot(n, v->y), .5 + .5 * t3_dot(n, v->z));
    T3Vector color = t3_rgb(mat->color);
    if (mat->shading == T3_BASIC) return color;
    T3Vector light = v->ambient;
    for (int i = 0; i < v->lit; i++) {
        T3Node *source = v->lights[i];
        T3Vector dir = t3_column(&source->world, 3);
        double k = source->intensity;
        if (source->kind == T3_POINT) {
            dir = t3_sub(dir, p);
            double distance = t3_length(dir);
            if (source->distance > 0) k *= v_bound(1 - distance / source->distance, 0, 1);
            k /= mod_max(1, distance * distance);
        }
        double d = t3_dot(n, t3_unit(dir));
        if (mat->side == 2)
            d = v_abs(d);
        else if (mat->side == 1)
            d = -d;
        if (d > 0) light = t3_add(light, t3_scale(t3_rgb(source->color), d * k));
    }
    return t3_product(color, light);
}
