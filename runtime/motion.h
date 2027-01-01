#pragma once
#if USE_MOTION
// Only applications that use transitions or keyframes get this store.
// Each tween can be redirected at any frame without snapping back to its start.
#define MOTION_ENUM(field) MOTION_##field,
enum { MOTION_FIELDS(MOTION_ENUM) };
#define MOTION_OFFSET(field) __builtin_offsetof(Style, field),
static const int motion_offsets[] = {MOTION_FIELDS(MOTION_OFFSET)};
typedef struct {
    int from, to, shown;
    u32 start;
    const Transition *program;
} Tween;
typedef struct {
    u64 key;
    u32 seen, stamp;
    u64 age;
    const Animation *animation;
    int paused, started, finished, transitioning;
    u64 iteration;
    Tween values[MOTION_COUNT];
} CssMotion;
static CssMotion motions[MAX_NODES];
static int motion_dirty;
static struct {
    u64 key;
    int kind;
} signals[MAX_NODES];
static int signal_count, signal_index;
static void motion_signal(Node *n, int kind) {
    if (!(n->listeners & LISTEN(kind))) return;
    if (signal_count >= MAX_NODES) {
        check(0, L"Too many animation events");
        return;
    }
    signals[signal_count].key = n->key;
    signals[signal_count++].kind = kind;
}
static u32 motion_elapsed(u32 now, u32 then) {
    return (now - then) & 0x7fffffffu;
}
typedef struct {
    int ready, show, active, first;
    u32 start;
} Presence;
static void presence(Presence *p, int show, int appear, int duration) {
    int fresh = !p->ready;
    if (fresh || p->show != !!show) {
        p->start = elapsed_time;
        p->active = !fresh || (appear && show);
        p->show = !!show;
        p->ready = 1;
    }
    u32 age = motion_elapsed(elapsed_time, p->start);
    p->first = !age;
    if (age >= (u32)clamp(duration, 0, 3600000)) p->active = 0;
    motion_dirty |= p->active;
}
static int tween_number(int a, int b, int t) {
    return a + (int)(((long long)b - a) * t / 10000);
}
static int interpolate(int id, int a, int b, int t) {
    if (t <= 0 || a == b) return a;
    if (t >= 10000) return b;
    if (id == MOTION_bg || id == MOTION_color || id == MOTION_stroke) {
        if (a == TRANSPARENT) return b;
        if (b == TRANSPARENT) return a;
        int result = 0;
        for (int shift = 0; shift <= 16; shift += 8)
            result |= tween_number((a >> shift) & 255, (b >> shift) & 255, t) << shift;
        return result;
    }
    if (id == MOTION_width || id == MOTION_height) {
        if (!a || !b) return a;
        if (a <= DIM_MIN_CONTENT || b <= DIM_MIN_CONTENT) return a;
        if (a == DIM_ZERO) a = 0;
        if (b == DIM_ZERO) b = 0;
        if ((a < 0 && b > 0) || (b < 0 && a > 0)) return a;
        int n = tween_number(a, b, t);
        return n ? n : DIM_ZERO;
    }
    if (a == INSET_AUTO || b == INSET_AUTO) return a;
#if USE_GEOMETRY
    if (a <= CSS_FORMULA || b <= CSS_FORMULA) return a;
#endif
    return tween_number(a, b, t);
}
// Solve the time coordinate of the four standard cubic Bezier curves.
// Use fixed point for identical endpoints in WebAssembly and UEFI.
static int cubic(int x1, int x2, int t) {
    int a = tween_number(0, x1, t), b = tween_number(x1, x2, t), c = tween_number(x2, 10000, t);
    return tween_number(tween_number(a, b, t), tween_number(b, c, t), t);
}
static int timing_curve(int curve, int t) {
    if (curve == 5) return 10000;
    if (t <= 0 || t >= 10000 || !curve) return t;
    if (curve == 6) return 0;
    static const int curves[][4] = {
        {0}, {2500, 1000, 2500, 10000}, {4200, 0, 10000, 10000}, {0, 0, 5800, 10000}, {4200, 0, 5800, 10000}};
    int custom[4];
    const int *c = custom;
    if (curve & (1 << 28)) {
        for (int i = 0; i < 4; ++i)
            custom[i] = ((curve >> (i * 7)) & 127) * 100;
    } else
        c = curves[curve];
    int lo = 0, hi = 10000;
    while (lo < hi) {
        int mid = (lo + hi) / 2;
        if (cubic(c[0], c[2], mid) < t)
            lo = mid + 1;
        else
            hi = mid;
    }
    return cubic(c[1], c[3], lo);
}
static CssMotion *motion_slot(Node *n) {
    int slot = -1;
    for (int i = 0; i < MAX_NODES; i++) {
        CssMotion *m = motions + i;
        if (m->key == n->key) return m;
        if (slot < 0 && (!m->key || generation - m->seen > 1)) slot = i;
    }
    if (slot < 0) slot = (int)(n - nodes);
    motions[slot] = (CssMotion){0};
    return motions + slot;
}
static int keyframe_time(CssMotion *m, Node *n) {
    const Animation *a = m->animation;
    if (!a) return -1;
    int before = m->age < (u32)a->delay;
    u64 time = before ? 0 : m->age - a->delay;
    u64 round = time / a->duration;
    int after = a->repeats && round >= (u32)a->repeats;
    if (!before) {
        if (!m->started) motion_signal(n, EV_ANIMATIONSTART);
        m->started = 1;
        if (!after && m->iteration != round) motion_signal(n, EV_ANIMATIONITERATION);
        m->iteration = round;
        if (after && !m->finished) motion_signal(n, EV_ANIMATIONEND);
        m->finished = after;
    }
    if (!m->paused && !after) motion_dirty = 1;
    if ((before && !(a->fill & 2)) || (after && !(a->fill & 1))) return -1;
    int t = after ? 10000 : (int)(time % a->duration * 10000 / a->duration);
    if (after) round = a->repeats - 1;
    if ((a->direction & 1) ^ ((a->direction & 2) && ((int)round & 1))) t = 10000 - t;
    return t;
}
static int keyframe_value(const Animation *a, int id, int base, int at) {
    int t0 = 0, t1 = 10000, start = base, end = base, curve = a->curve;
    for (int j = 0; j < a->count; j++) {
        const AnimationStep *k = a->steps + j;
        if (!(k->mask & (1u << id))) continue;
        if (k->at == at) return k->values[id];
        if (k->at < at) {
            t0 = k->at;
            start = k->values[id];
            curve = k->curve < 0 ? a->curve : k->curve;
        } else {
            t1 = k->at;
            end = k->values[id];
            break;
        }
    }
    if (start == end) return start;
    return interpolate(id, start, end, timing_curve(curve, (at - t0) * 10000 / (t1 - t0)));
}
static void apply_motion(Node *n) {
    Style *s = &n->s;
    CssMotion *m = motion_slot(n);
    u32 now = elapsed_time;
    int fresh = !m->key || generation - m->seen > 1;
    if (fresh || s->animation != m->animation) {
        m->animation = s->animation;
        m->age = 0;
        m->iteration = 0;
        m->started = m->finished = 0;
    } else if (!m->paused)
        m->age += motion_elapsed(now, m->stamp);
    m->key = n->key;
    m->seen = generation;
    m->stamp = now;
    m->paused = s->paused;
    int at = keyframe_time(m, n), moving = 0;
    if (s->bg == TRANSPARENT) s->bg_alpha = 0;
    for (int id = 0; id < MOTION_COUNT; id++) {
        int *field = (int *)((u8 *)s + motion_offsets[id]);
        int target = *field;
        Tween *t = m->values + id;
        if (fresh || !s->transition) {
            *t = (Tween){target, target, target, now, 0};
        } else if (target != t->to) {
            t->from = t->shown;
            t->to = target;
            t->start = now;
            t->program = 0;
            for (const Transition *p = s->transition; p->mask; p++)
                if (p->mask & (1u << id)) t->program = p;
        }
        const Transition *p = t->program;
        int age = (int)motion_elapsed(now, t->start);
        if (!p || age >= p->delay + p->duration || t->from == t->to) {
            t->shown = t->to;
            t->program = 0;
        } else {
            int phase =
                age < p->delay
                    ? 0
                    : timing_curve(p->curve, (int)((long long)(age - p->delay) * 10000 / p->duration));
            t->shown = interpolate(id, t->from, t->to, phase);
            moving = 1;
            motion_dirty = 1;
        }
        *field = at < 0 ? t->shown : keyframe_value(m->animation, id, t->shown, at);
    }
    if (!fresh && m->transitioning != moving)
        motion_signal(n, moving ? EV_TRANSITIONSTART : EV_TRANSITIONEND);
    m->transitioning = moving;
}
#endif
