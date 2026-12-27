#pragma once
enum { HD_MAX_ROUTES = 16, HD_MAX_STEPS = 4, HD_MAX_CONNECTIONS = 32 };
typedef struct {
    int node, index, inputs;
    u32 caps;
} HdStep;
typedef struct {
    int pin, dac, group, codec, kind, score, format;
    u32 pin_caps, widget_caps, dac_caps, vendor;
    int count, index, pins, plugged;
    HdStep path[HD_MAX_STEPS];
} Route;
