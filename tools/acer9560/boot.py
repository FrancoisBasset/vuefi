#!/usr/bin/env python3
"""Boot tests on TCG only, no networking, no passthrough, no host disks."""
from pathlib import Path
import json, os, subprocess as sp, sys, time, tempfile, zipfile
from PIL import Image

os.chdir(Path(__file__).resolve().parent)
mode=sys.argv[1]
timed=mode in ['sim2','sim3','sim4']
vm=timed or mode in ['f2','f3','f4','cancel']
name='timed-only' if timed else 'q35-only' if vm else 'VueFI-9560-SCI'
assert vm or mode in ('cd','hybrid','zip')
path=Path('out')
ovmf=os.environ.get('OVMF','/usr/share/edk2/x64/OVMF.4m.fd')
def qmp(execute,**kw):
    p.stdin.write(json.dumps(dict(execute=execute,arguments=kw))+'\r\n')
    p.stdin.flush()
    while True:
        line=p.stdout.readline()
        if not line: raise AssertionError('QEMU stopped early')
        obj=json.loads(line)
        if 'error' in obj: raise RuntimeError(obj['error'])
        if 'return' in obj: return obj['return']
def key(k):
    qmp('human-monitor-command',**{'command-line':'sendkey '+k})
    time.sleep(.45)
def screenshot(tag):
    img=path/(mode+'-'+tag+'.png')
    qmp('screendump',filename=str(img.absolute()),format='png')
    with Image.open(img) as screen:
        return screen.convert('RGB')
def contains(screen,c):
    return sum(n for n,v in screen.getcolors(100000) if v==c)
teal=(102,224,195)
warn=(255,188,132)
panel=(21,43,51)
def until(tag,ok,limit=20):
    end=time.monotonic()+limit
    while time.monotonic()<end:
        frame=screenshot(tag)
        if frame.getpixel((0,0))==(13,27,32) and ok(frame):
            time.sleep(.22)
            return screenshot(tag)
        time.sleep(.3)
    raise AssertionError('unexpected screen: '+tag)
with tempfile.TemporaryDirectory() as d:
    image=path/(name+'.iso')
    if mode=='zip':
        with zipfile.ZipFile(path/(name+'-USB.zip')) as archive:
            assert not archive.testzip()
            archive.extractall(d)
        image='fat:ro:'+d
    media=['-cdrom',str(image),'-boot','d'] if mode=='cd' or vm else [
        '-drive',f'file={image},format=raw,if=none,id=stick,readonly=on',
        '-device','qemu-xhci','-device','usb-storage,drive=stick,bootindex=1']
    p=sp.Popen(['qemu-system-x86_64','-machine','q35,accel=tcg','-cpu','max','-m','512','-smp','2',
        '-bios',ovmf,'-display','none','-qmp','stdio','-monitor','none','-serial','none',
        '-net','none','-no-reboot',*media],stdin=sp.PIPE,stdout=sp.PIPE,text=True)
    try:
        assert 'QMP' in json.loads(p.stdout.readline())
        qmp('qmp_capabilities')
        if not vm:
            frame=until('refused',lambda f:contains(f,warn)>20)
            assert not contains(frame,panel)
            key('f2');key('ret')
            after=screenshot('guard')
            assert after.tobytes()==frame.tobytes()
            print(mode,'production image refused this non-Acer VM')
        else:
            menu=until('menu',lambda f:contains(f,panel)>20000)
            key('f2' if mode=='cancel' else 'f'+mode[-1])
            confirm=until('confirm',lambda f:contains(f,warn)>20 and contains(f,panel)>10000)
            if mode=='cancel':
                key('esc')
                assert screenshot('back').tobytes()==menu.tobytes()
                print('Cancelled without handoff')
            else:
                key('ret')
                end=until('result',lambda f:contains(f,warn)>15 and contains(f,panel)<100,26)
                # Check the measured SCI_EN and GP indicators in the first
                # and final rows of the actual framebuffer, not just boot.
                w,h=end.size
                size=max([14]+[n for n in (16,20,26,34) if w>=46*n and h>=33*n])
                step=size*3//2
                def indicator(row,col,span):
                    x=(w-size*42)//2+size*col
                    y=(h-20*step)//2+row*step
                    return end.crop((x,y,x+span*size,y+step))
                time_latch=timed and mode!='sim3'
                assert contains(indicator(7,37,4),warn)>5
                assert (contains(indicator(7,22,3),teal)>2)==(not timed)
                assert (contains(indicator(12,22,3),teal)>2)==(not timed or time_latch)
                assert contains(indicator(12,37,4),teal if time_latch else warn)>5
                assert (contains(indicator(11,37,4),teal)>5)==time_latch
                print(mode,'result visible, checking firmware shutdown',flush=True)
                assert p.wait(timeout=80)==0
                print(mode,'automatic shutdown complete')
    finally:
        if p.poll() is None: p.terminate()
        p.wait(timeout=8)
