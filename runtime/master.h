#pragma once
// One software bus for all players. The short test signal is independent
// of project assets. Time and latency are in stereo frames at 48 kHz.
typedef struct {
    Text name, driver;
    int rate, pin, active, present;
} AudioOutput;
enum { OUTPUT_LIMIT = 16, TEST_LENGTH = 28800 };
static AudioOutput outputs[OUTPUT_LIMIT];
static int output_count, current_output = -1, master_volume = 100, master_muted;
static int test_frames, test_channel, test_transfer_ms = -1;
static void test_progress(int ms) {
    // Only positive progress reported by a real device counts. A synthetic
    // clock, a muted mix or a moving progress bar cannot confirm audibility.
    if (test_frames && ms > 0) test_transfer_ms = min_i(TEST_LENGTH / 48, max_i(0, test_transfer_ms) + ms);
}
static void select_output(int index);
static void refresh_outputs(void);
static void audio_volume(int value) {
    master_volume = clamp(value, 0, 100);
    ++audio_revision;
}
static void audio_mute(int muted) {
    master_muted = !!muted;
    ++audio_revision;
}
static void audio_test(int channel) {
    check((u32)channel < 3, L"Choose 0 (stereo), 1 (left) or 2 (right)");
    if (!sys.audio || fault) return;
    test_transfer_ms = -1;
    test_channel = channel;
    test_frames = TEST_LENGTH;
    ++audio_revision;
}
static void master_mix(int *left, int *right, int offset) {
    if (test_frames && offset < test_frames && offset >= test_frames - TEST_LENGTH) {
        int position = TEST_LENGTH - test_frames + offset;
        // A 600 Hz triangle at low level with 5 ms fades to avoid clicks.
        int x = (position + 20) % 80;
        int ramp = min_i(240, min_i(position, TEST_LENGTH - 1 - position));
        int sample = ((x < 40 ? x : 80 - x) - 20) * 200 * ramp / 240;
        if (test_channel != 2) *left += sample * 100;
        if (test_channel != 1) *right += sample * 100;
    }
    int gain = master_muted ? 0 : master_volume;
    *left = (*left / 100) * gain;
    *right = (*right / 100) * gain;
}
static void init_outputs(void) {
    output_count = 0;
    current_output = -1;
    test_frames = 0;
}
static void output_add(Text name, Text driver, int rate, int pin, int present, int active) {
    if (output_count >= OUTPUT_LIMIT) return;
    if (active) current_output = output_count;
    outputs[output_count++] = (AudioOutput){name, driver, rate, pin, active, present};
}
