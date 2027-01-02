#pragma once
// Right handed coordinates, column-major matrices, intrinsic XYZ Euler angles.
typedef struct {
    double x, y, z, w;
} T3Vector;
typedef struct {
    double e[16];
} T3Matrix;
static T3Vector t3_xyz(double x, double y, double z) {
    return (T3Vector){x, y, z, 0};
}
static T3Vector t3_sub(T3Vector a, T3Vector b) {
    return t3_xyz(a.x - b.x, a.y - b.y, a.z - b.z);
}
static T3Vector t3_add(T3Vector a, T3Vector b) {
    return t3_xyz(a.x + b.x, a.y + b.y, a.z + b.z);
}
static T3Vector t3_scale(T3Vector a, double k) {
    return t3_xyz(a.x * k, a.y * k, a.z * k);
}
static double t3_dot(T3Vector a, T3Vector b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
}
static double t3_length(T3Vector a) {
    return v_sqrt(t3_dot(a, a));
}
static T3Vector t3_unit(T3Vector a) {
    double n = t3_length(a);
    return n > 1e-14 ? t3_scale(a, 1 / n) : t3_xyz(0, 0, 0);
}
static T3Vector t3_cross(T3Vector a, T3Vector b) {
    return t3_xyz(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}
static T3Vector t3_mix(T3Vector a, T3Vector b, double f) {
    return t3_add(a, t3_scale(t3_sub(b, a), f));
}
static T3Vector t3_product(T3Vector a, T3Vector b) {
    return t3_xyz(a.x * b.x, a.y * b.y, a.z * b.z);
}
static T3Vector t3_qmul(T3Vector a, T3Vector b) {
    return (T3Vector){a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
                      a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
                      a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, a.w * b.w - t3_dot(a, b)};
}
static T3Vector t3_qunit(T3Vector q) {
    double n = v_sqrt(t3_dot(q, q) + q.w * q.w);
    return n > 1e-14 ? (T3Vector){q.x / n, q.y / n, q.z / n, q.w / n} : (T3Vector){0, 0, 0, 1};
}
static T3Vector t3_axis(T3Vector a, double angle) {
    T3Vector v = t3_scale(t3_unit(a), v_sin(angle * .5));
    v.w = v_cos(angle * .5);
    return v;
}
static T3Vector t3_euler(T3Vector r) {
    double x = v_sin(.5 * r.x), y = v_sin(.5 * r.y), z = v_sin(.5 * r.z);
    double a = v_cos(.5 * r.x), b = v_cos(.5 * r.y), c = v_cos(.5 * r.z);
    return (T3Vector){x * b * c + a * y * z, a * y * c - x * b * z, a * b * z + x * y * c,
                      a * b * c - x * y * z};
}
static T3Matrix t3_id(void) {
    return (T3Matrix){{1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1}};
}
static T3Matrix t3_multiply(T3Matrix a, T3Matrix b) {
    T3Matrix c = {0};
    for (int col = 0; col < 16; col += 4)
        for (int k = 0; k < 4; k++)
            for (int j = 0; j < 4; j++)
                c.e[col + j] += a.e[4 * k + j] * b.e[col + k];
    return c;
}
static T3Matrix t3_translate(double x, double y, double z) {
    T3Matrix m = t3_id();
    m.e[12] = x;
    m.e[13] = y;
    m.e[14] = z;
    return m;
}
static T3Matrix t3_resize(double x, double y, double z) {
    T3Matrix m = t3_id();
    m.e[0] = x;
    m.e[5] = y;
    m.e[10] = z;
    return m;
}
static T3Matrix t3_rotate(T3Vector q) {
    double x = q.x, y = q.y, z = q.z, w = q.w;
    return (T3Matrix){{1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
                       2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
                       2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1}};
}
static T3Vector t3_column(const T3Matrix *m, int i) {
    const double *a = m->e + i * 4;
    return t3_xyz(a[0], a[1], a[2]);
}
static T3Vector t3_direction(const T3Matrix *m, T3Vector v) {
    const double *a = m->e;
    return t3_xyz(a[0] * v.x + a[4] * v.y + a[8] * v.z, a[1] * v.x + a[5] * v.y + a[9] * v.z,
                  a[2] * v.x + a[6] * v.y + a[10] * v.z);
}
static T3Vector t3_point(const T3Matrix *m, T3Vector v) {
    return t3_add(t3_direction(m, v), t3_column(m, 3));
}
static T3Vector t3_apply(const T3Matrix *m, T3Vector v) {
    double w = m->e[3] * v.x + m->e[7] * v.y + m->e[11] * v.z + m->e[15];
    return t3_scale(t3_point(m, v), mod_div(1, w));
}
static T3Matrix t3_basis(T3Vector x, T3Vector y, T3Vector z, T3Vector pos) {
    return (T3Matrix){{x.x, x.y, x.z, 0, y.x, y.y, y.z, 0, z.x, z.y, z.z, 0, pos.x, pos.y, pos.z, 1}};
}
static T3Matrix t3_look(T3Vector axis, T3Vector up) {
    if (t3_dot(axis, axis) < 1e-18) axis.z = 1;
    T3Vector z = t3_unit(axis), x = t3_cross(up, z);
    if (t3_dot(x, x) < 1e-18) x = t3_cross(v_abs(z.y) < .9 ? t3_xyz(0, 1, 0) : t3_xyz(1, 0, 0), z);
    x = t3_unit(x);
    return t3_basis(x, t3_cross(z, x), z, t3_xyz(0, 0, 0));
}
static T3Matrix t3_trs(T3Vector p, T3Matrix r, T3Vector s) {
    for (int i = 0; i < 3; i++) {
        r.e[i] *= s.x;
        r.e[4 + i] *= s.y;
        r.e[8 + i] *= s.z;
    }
    r.e[12] = p.x;
    r.e[13] = p.y;
    r.e[14] = p.z;
    return r;
}
// Cofactors give an inverse transpose for nonuniformly scaled normals.
static T3Matrix t3_normals(const T3Matrix *m, double *sign) {
    T3Vector x = t3_column(m, 0), y = t3_column(m, 1), z = t3_column(m, 2);
    T3Vector a = t3_cross(y, z), b = t3_cross(z, x), c = t3_cross(x, y);
    *sign = t3_dot(x, a) < 0 ? -1 : 1;
    return t3_basis(t3_scale(a, *sign), t3_scale(b, *sign), t3_scale(c, *sign), t3_xyz(0, 0, 0));
}
