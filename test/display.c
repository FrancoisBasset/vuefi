// Host GOP sink, deliberately using non-aligned widths and clipped edges.
#include <assert.h>
#include "base.h"
#include "efi.h"
#include "scanout.h"
#include "frames.h"
enum { CAP = 1920 * 1080 };
static u32 buffer[2][CAP], output[CAP];
static int calls, area, fail;
static Status transfer(Graphics *g, u32 *p, u32 op, u64 sx, u64 sy, u64 dx, u64 dy, u64 w, u64 h,
                       u64 stride) {
    assert(op == 2 && !sx && !sy && w && h && g == display);
    assert(dx + w <= sys.width && dy + h <= sys.height && stride == 4 * sys.width);
    calls++;
    area += (int)(w * h);
    if (fail) return 7;
    for (int j = 0; j < h; j++)
        copy_pixels(output + (dy + j) * sys.width + dx, p + j * sys.width, (int)w);
    return 0;
}
static void compare(Region cursor) {
    calls = area = 0;
    assert(!present_frame(cursor));
    assert(calls <= (sys.height + BAND_HEIGHT - 1) / BAND_HEIGHT);
    assert(area <= sys.width * sys.height);
    for (int i = 0; i < sys.width * sys.height; i++)
        assert(output[i] == pixels[i]);
}
static void exercise(int width, int height) {
    sys.width = width;
    sys.height = height;
    int count = width * height;
    spare = buffer[1];
    retained = 0;
    pixels = buffer[0];
    fill_pixels(pixels, count, 0x151515);
    compare((Region){0});
    assert(area == count && calls == 1);
    begin_paint();
    assert(pixels != retained);
    begin_paint();
    assert(pixels != retained);
    copy_pixels(pixels, retained, count);
    compare((Region){0});
    assert(!area && !calls);
    begin_paint();
    copy_pixels(pixels, retained, count);
    pixels[count - 1] = 0x223344;
    compare((Region){0});
    assert(area <= BAND_HEIGHT && calls == 1);
    // The overlay was restored in memory but is still visible on the GPU.
    begin_paint();
    copy_pixels(pixels, retained, count);
    int w = min_i(60, width), h = min_i(60, height);
    for (int y = height - h; y < height; y++)
        fill_pixels(output + y * width + (width - w), w, 0xffffff);
    compare((Region){width - w, height - h, w, h});
    assert(area <= w * (h + BAND_HEIGHT - 1));
    u32 seed = 42;
    for (int j = 0; j < 90; j++) {
        begin_paint();
        copy_pixels(pixels, retained, count);
        for (int i = 0; i < j % 27; i++) {
            seed = 1664525u * seed + 1013904223;
            pixels[seed % count] ^= 0x5aa5fa;
        }
        compare((Region){0});
    }
    // A dense change is one blit. A failed transfer propagates to EFI.
    begin_paint();
    for (int i = 0; i < count; i++)
        pixels[i] = retained[i] ^ 0xff;
    compare((Region){0});
    assert(area == count && calls == 1);
    begin_paint();
    pixels[0] = retained[0] ^ 0xff;
    fail = 1;
    assert(present_frame((Region){0}) == 7);
    fail = 0;
    // Without memory for a second frame every refresh remains correct.
    spare = retained = 0;
    compare((Region){0});
    begin_paint();
    pixels[count - 1]++;
    compare((Region){0});
    assert(area == count && calls == 1);
}
static void check_frames(void) {
    u8 packet[256];
    u16 result[128];
    for (int n = 1; n < 100; n++) {
        for (int align = 0; align < 16; align++) {
            u8 *start = packet + align;
            u16 *out = result + align + 1;
            out[-1] = out[n] = 0x1745;
            start[0] = n;
            start[1] = 0x80;
            start[2] = 0x42;
            start[3] = 0xbe;
            assert(frame_decode(out, n, start, 4, FRAME_PLAIN));
            for (int i = 0; i < n; i++)
                assert(out[i] == 0xbe42);
            assert(!frame_decode(out, n - 1, start, 4, FRAME_PLAIN));
            assert(!frame_decode(out, n, start, 3, FRAME_PLAIN));
            assert(out[-1] == 0x1745 && out[n] == 0x1745);
            start[1] = 0;
            for (int i = 0; i < n; i++) {
                start[2 + 2 * i] = i;
                start[3 + 2 * i] = 0xff - i;
            }
            assert(frame_decode(out, n, start, 2 + 2 * n, FRAME_PLAIN));
            for (int i = 0; i < n; i++)
                assert(out[i] == i + 256 * (255 - i));
            assert(!frame_decode(out, n, start, 1 + 2 * n, FRAME_PLAIN));
            assert(!frame_decode(out, n, start, 3 + 2 * n, FRAME_PLAIN));
            assert(out[-1] == 0x1745 && out[n] == 0x1745);
        }
    }
}
static void check_patches(void) {
    // Independent spatial phrase: repeat a three-color pattern across
    // overlapping ranges of every size and alignment.
    u16 out[320];
    for (int n=1;n<256;n++)for(int size=1;size<=8;size++){
        u8 data[32]={size,0};
        for(int i=0;i<size;i++)data[2+i*2]=i+31;
        int at=2+2*size;
        data[at+2]=size;
        data[at+4]=n;
        int bytes=at+6, count=size+n;
        assert(!frame_decode(out,count,data,bytes,FRAME_PLAIN));
        assert(!frame_decode(out,count,data,bytes-1,FRAME_SPATIAL));
        assert(!frame_decode(out,count-1,data,bytes,FRAME_SPATIAL));
        out[count]=77;
        assert(frame_decode(out,count,data,bytes,FRAME_SPATIAL));
        for(int i=0;i<count;i++)assert(out[i]==31+i%size);
        assert(out[count]==77);
        data[at+2]=size+1;
        assert(!frame_decode(out,count,data,bytes,FRAME_SPATIAL));
        data[at+2]=0;
        assert(!frame_decode(out,count,data,bytes,FRAME_SPATIAL));
    }
    u8 change[]={0,128,20,0,1,128,84,0,0,128,3,0};
    frame_run(out,42,24);
    assert(!frame_decode(out,24,change,sizeof(change),FRAME_SPATIAL));
    assert(frame_decode(out,24,change,sizeof(change),FRAME_TEMPORAL));
    for(int i=0;i<24;i++)assert(out[i]==(i==20?84:42));
    change[2]=0;
    assert(!frame_decode(out,24,change,sizeof(change),FRAME_TEMPORAL));
    change[2]=25;
    assert(!frame_decode(out,24,change,sizeof(change),FRAME_TEMPORAL));
}
static void check_rgba(void) {
    u8 bitmap[4*272];
    u32 dst[272];
    for(int i=0;i<272;i++){
        bitmap[4*i]=(u8)(i*11);bitmap[4*i+1]=(u8)(i*47);
        bitmap[4*i+2]=(u8)(230-i*9);
        bitmap[4*i+3]=i<16?255:i<32?0:(u8)(i*101);
    }
    for(int shift=0;shift<4;shift++)for(int n=0;n<256;n++){
        fill_pixels(dst,272,0x775599);
        int start=4-shift;
        rgba_row(dst+start,bitmap+4*shift,n);
        for(int j=0;j<272;j++){
            u32 expected=0x775599;
            if(j>=start && j<start+n){
                const u8 *p=bitmap+4*(j-start+shift);
                expected=blend(expected,(p[0]<<16)|(p[1]<<8)|p[2],p[3]);
            }
            assert(dst[j]==expected);
        }
    }
}
int main(void) {
    check_rgba();
    check_frames();
    check_patches();
    Graphics g = {.blit = transfer};
    display = &g;
    exercise(1, 1);
    exercise(15, 9);
    exercise(16, 16);
    exercise(17, 17);
    exercise(31, 83);
    exercise(97, 76);
    exercise(639, 481);
    exercise(1280, 800);
    exercise(1920, 1080);
    return 0;
}
