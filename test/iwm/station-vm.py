#!/usr/bin/env python3
"""Boot disposable UEFI media. Only the app test adds a NIC for loopback HTTPS."""

import json
import os
from pathlib import Path
import shutil
import signal
import subprocess as sp
import sys
import tempfile
import time

from PIL import Image

medium, mode, image = sys.argv[1:4]
assert mode in (
    "ports", "reject", "manual", "profile", "typed", "cancel", "invalid", "launcher",
    "child", "blocked", "vtd", "active", "badcal", "nomaster", "retry", "app",
    "app-blocked", "app-mismatch", "app-denied", "app-rescan", "app-direct",
    "app-prod", "app-offline", "app-prod-blocked", "app-prod-mismatch",
)
assert medium in ("folder", "usb", "cdrom")
rom = os.environ.get("VUEFI_OVMF", "/usr/share/edk2/x64/OVMF.4m.fd")
capture = os.environ.get("VUEFI_CAPTURE_DIR")
bg, teal = (13, 27, 32), (102, 224, 195)
warning, panel = (255, 188, 132), (21, 43, 51)


def qmp(execute, **kw):
    p.stdin.write(json.dumps(dict(execute=execute, arguments=kw)) + "\n")
    p.stdin.flush()
    while True:
        line = p.stdout.readline()
        if not line:
            raise AssertionError("early QEMU exit")
        msg = json.loads(line)
        if "error" in msg:
            raise RuntimeError(msg["error"])
        if "return" in msg:
            return msg["return"]


def keys(*names):
    for k in names:
        qmp("human-monitor-command", **{"command-line": "sendkey " + k + " 65"})
        time.sleep(0.17)


def shot(name):
    file = folder / "frame.png"
    qmp("screendump", filename=str(file), format="png")
    with Image.open(file) as s:
        screen = s.convert("RGB")
    if name and capture:
        Path(capture).mkdir(parents=True, exist_ok=True)
        screen.save(Path(capture) / f"{mode}-{medium}-{name}.png")
    return screen


def count(screen, color):
    return sum(n for n, value in screen.getcolors(100000) if value == color)


def screen_wait(name, match, delay=20, station=True):
    end = time.monotonic() + delay
    while time.monotonic() < end:
        frame = shot("")
        if (not station or frame.getpixel((0, 0)) == bg) and match(frame):
            time.sleep(0.25)
            return shot(name)
        time.sleep(0.2)
    shot("timeout")
    raise AssertionError("timeout at " + name)


def log_wait(name, suffix, delay=18):
    end = time.monotonic() + delay
    while time.monotonic() < end:
        markers = log.read_text()
        if "!" in markers:
            break
        if markers.endswith(suffix):
            time.sleep(0.2)
            pic = shot(name)
            assert count(pic, warning if suffix.endswith("F") else teal) > 10
            return pic
        time.sleep(0.15)
    shot("failure-" + name)
    raise AssertionError(name + " state " + repr(markers[:100]))


def field(frame):
    # The input is in the center. Exclude the live countdown at the bottom.
    h = frame.height
    return frame.crop((0, h // 2, frame.width, h * 2 // 3)).tobytes()


def enter_secret(wrong=False):
    # AZERTY is the default. QMP takes the physical positions on a US keyboard.
    keys("t", "e", "s", "t", "6", "t", "o", "k", "e", "n", "x" if wrong else "slash")
    time.sleep(0.2)
    masked = shot("masked-wrong" if wrong else "masked")
    keys("ret")
    return field(masked)


def vue_screen(name, color):
    end = time.monotonic() + 24
    while time.monotonic() < end:
        frame = shot("")
        if "!" in log.read_text() or count(frame, (182, 32, 98)) > 500:
            break
        if count(frame, color) > 1024:
            shot(name)
            return
        time.sleep(0.25)
    shot("failed-" + name)
    raise AssertionError(name + " " + log.read_text()[:100])


def cursor_at(name, moved=False, ink=255):
    # The target is blank, so only the native cursor can add a dark outline
    # and white (pressed: grey) fill. Check the original hotspot is restored.
    def matches(frame):
        if frame.getpixel((0, 0)) == bg:
            return False  # The diagnostic page also has no cursor.
        cx, cy = frame.width // 2, frame.height // 2
        gain = max(1.5, min(4, max(frame.size) / 640))

        def patch(x, y):
            return frame.crop((x - 12, y - 5, x + 24, y + 28))

        outline = (17, 17, 17)
        center = patch(cx, cy)
        if moved and count(center, outline):
            return False
        area = patch(cx + int(80 * gain), cy + int(32 * gain)) if moved else center
        if not ink:
            return not count(area, outline) and not count(area, (255, 255, 255))
        return count(area, outline) > 10 and count(area, (ink,) * 3) > 20

    screen_wait(name, matches, delay=5, station=False)


def plug_mouse(port):
    qmp("device_add", driver="usb-mouse", id=f"mouse{port}", bus="xhci.0",
        port=str(port), usb_version=1)


def check_motion(name):
    cursor_at(name + "-center")
    qmp("human-monitor-command", **{"command-line": "mouse_move 80 32"})
    cursor_at(name + "-moved", moved=True)


def check_wheel(name):
    # Track the top of the solid 64px PNG. A wheel-only report must scroll
    # exactly once, even when no movement or button change wakes the app.
    def sprite_top(frame):
        return next((y for y in range(frame.height) if frame.getpixel((60, y)) == (18, 239, 183)), None)

    start = sprite_top(shot(""))
    assert start is not None and start >= 48, "Missing scroll marker"
    for button, expected in (("wheel-down", start - 48), ("wheel-up", start)):
        for down in (True, False):
            qmp("input-send-event", events=[{"type": "btn", "data": {"button": button, "down": down}}])
        frame = screen_wait(name + "-" + button, lambda f: sprite_top(f) == expected, delay=5, station=False)
        assert sprite_top(frame) == expected, "Repeated wheel event"


def hotplug_app():
    # No mouse during firmware enumeration. Watch the first automatic
    # attachment in F8, then switch ports from the running app itself.
    keys("f8")
    first = log_wait("mouse-absent", "SAJI")
    assert count(first, warning) > 40 and not count(first, panel)
    # A full-speed tablet also has an interrupt endpoint. It must not be
    # accepted as a boot mouse or consume the only available slot forever.
    qmp("device_add", driver="usb-tablet", id="tablet", bus="xhci.0", port="3", usb_version=1)
    rejected = screen_wait("tablet", lambda f: f.tobytes() != first.tobytes())
    assert count(rejected, warning) > 40
    qmp("device_del", id="tablet")
    screen_wait("tablet-removed", lambda f: f.tobytes() != rejected.tobytes())
    plug_mouse(3)
    screen_wait("mouse-ready", lambda f: not count(f, warning) and count(f, teal) > 30)
    keys("f8")
    check_motion("mouse-port3")
    for current, following in ((3, 2), (2, 2), (2, 1)):
        qmp("device_del", id=f"mouse{current}")
        cursor_at(f"mouse-port{current}-removed", moved=True, ink=0)
        plug_mouse(following)
        check_motion(f"mouse-port{following}")
    assert log.read_text() == "SAJI"
    power_off()


def production_keys():
    # Check each component handler actually ran. Merely swallowing the key
    # without opening a diagnostic page would leave the previous color up.
    for key, color in (("f2", (68, 85, 34)), ("f4", (34, 102, 119)), ("f8", (136, 34, 85))):
        keys(key)
        vue_screen("owned-" + key, color)


def click_target():
    for down in (True, False):
        qmp("input-send-event", events=[{"type": "btn", "data": {"button": "left", "down": down}}])
        cursor_at("mouse-down" if down else "mouse-up", moved=True, ink=192 if down else 255)
    vue_screen("clicked", (189, 99, 250))


def spinner(frame):
    corner = frame.crop((frame.width - 64, frame.height - 64, frame.width, frame.height))
    if count(corner, (23, 37, 49)) > 40:
        return corner.tobytes()


def wifi_label(frame):
    w, h = frame.size
    return frame.crop((w - 220, h - 56, w - 60, h - 16))


def check_indicator_gone(frame):
    # The fixture has a uniform background behind both the text and the dots.
    w, h = frame.size
    area = frame.crop((w - 240, h - 64, w, h))
    assert area.getcolors(1) == [(area.width * area.height, (16, 30, 41))], "Wi-Fi indicator not cleared"


def check_pending(name):
    marker = Path(name)
    end = time.monotonic() + 24
    while not marker.exists():
        if time.monotonic() > end:
            shot(name + "-missing")
            raise AssertionError(name + " did not reach the server")
        time.sleep(0.1)
    # Wait longer than the spinner delay while the HTTP response is held.
    time.sleep(0.45)
    check_indicator_gone(shot(name))
    marker.unlink()


def connected_app():
    # The simulated radio stays inhibited for 2.2 s. Check that the spinner
    # animates and that only the non-blocking mode accepts the keystroke.
    initial = screen_wait("wifi", spinner, delay=2, station=False)
    first = spinner(initial)
    label = wifi_label(initial)
    # Allow antialiasing while requiring a line of bright glyphs left of the dots.
    ink = label.convert("L").point(lambda value: 255 if value > 150 else 0).getbbox()
    assert ink and ink[2] - ink[0] > 80 and ink[3] - ink[1] > 6, "Missing Wi-Fi startup label"
    assert not log.read_text()
    keys("shift-9")
    expected = (42, 153, 116) if mode == "app-prod" else (32, 139, 202)

    def animated(frame):
        current = spinner(frame)
        return current and current != first and count(frame, expected) > 1024

    second = screen_wait("editing-offline", animated, delay=2, station=False)
    assert wifi_label(second).tobytes() == label.tobytes(), "Wi-Fi label changed during animation"
    assert not log.read_text()
    check_pending("sprite-pending")
    vue_screen("https-png", (18, 239, 183))
    assert log.read_text() == "SAJI"
    cursor_at("mouse-center")
    check_wheel("mouse")
    if mode == "app-prod":
        production_keys()
        assert log.read_text() == "SAJI"
        qmp("human-monitor-command", **{"command-line": "mouse_move 80 32"})
        cursor_at("mouse-target", moved=True)
        click_target()
        power_off()
        return
    # F8 owns only the framebuffer. A held key or movement on the
    # diagnostic page must not change the app input or trigger a rescan.
    keys("f8")
    initial = screen_wait("mouse-info", lambda f: count(f, teal) > 30)
    assert not count(initial, panel)
    keys("shift-1")
    qmp("human-monitor-command", **{"command-line": "mouse_move 30 12"})
    screen_wait("mouse-report", lambda f: f.tobytes() != initial.tobytes())
    keys("f8")
    cursor_at("mouse-return")
    assert log.read_text() == "SAJI"
    qmp("human-monitor-command", **{"command-line": "mouse_move 80 32"})
    cursor_at("mouse-target", moved=True)
    keys("backspace", "shift-1", "shift-5", "shift-0", "ret")
    check_pending("pending")
    keys("f4")
    log_wait("rescan", "ISL")
    keys("down", "ret")
    log_wait("open", "LP")
    keys("ret")
    vue_screen("cancelled", (33, 183, 253))
    keys("f2", "ctrl-a", "4", "2", "ret")
    vue_screen("resumed", (249, 204, 51))
    cursor_at("mouse-resumed", moved=True)
    click_target()
    qmp("device_del", id="mouse")
    cursor_at("mouse-removed", moved=True, ink=0)
    keys("f8")
    screen_wait("mouse-unplugged", lambda f: count(f, warning) > 20)
    keys("f8")
    vue_screen("mouse-back", (189, 99, 250))
    # A mouse found by firmware on port 2 can move to another port after
    # the network switch, with no keyboard action or component remount.
    plug_mouse(4)
    check_motion("mouse-port4")
    vue_screen("mouse-reconnected", (189, 99, 250))
    check_wheel("mouse-port4")
    power_off()


def power_off():
    keys("f10")
    assert p.wait(timeout=12) == 0


def session():
    assert "QMP" in json.loads(p.stdout.readline())
    qmp("qmp_capabilities")
    if mode == "ports":
        # isa-debug-exit returns (value << 1) | 1. Failures report the C line.
        status = p.wait(timeout=20)
        assert status == 1, f"PCI test failed at station-ports.c:{status >> 1}, exit {status}"
        return
    if mode in ("launcher", "child"):
        screen_wait("vue", lambda f: count(f, teal) > 5000)
        keys("f2")
    if mode in ("reject", "launcher"):
        first = screen_wait("before", lambda f: count(f, warning) > 12)
        assert not count(first, panel)
        keys("f2", "ret")
        assert shot("refused").tobytes() == first.tobytes()
        if mode == "launcher":
            keys("esc")
            screen_wait("returned", lambda f: count(f, teal) > 5000)
        return
    if mode in ("app-offline", "app-prod-blocked", "app-prod-mismatch"):
        # A missing profile or unavailable radio must produce a catchable
        # network error and leave the application in control of the display.
        vue_screen("offline", (132, 81, 44))
        check_indicator_gone(shot(""))
        # An uncaught fetch failure must release the request and leave the
        # application's keyboard handlers usable without a fault screen.
        keys("f1")
        production_keys()
        if mode != "app-offline":
            power_off()
        return
    if mode.startswith("app"):
        # Vue is the first UI, including on an eventual connection error.
        vue_screen("mounted", (42, 153, 116))
        assert not count(shot(""), panel)
        if mode in ("app", "app-prod"):
            return connected_app()
        if mode == "app-direct":
            return hotplug_app()
        if mode == "app-blocked":
            screen_wait("inhibited", lambda f: count(f, warning) > 40 and not count(f, panel))
            assert log.read_text() == "B"
            return
        if mode == "app-rescan":
            keys("f4")
            log_wait("early-rescan", "SL")
        elif mode == "app-denied":
            log_wait("denied", "SAF", delay=42)
            keys("f4")
            log_wait("retry", "FSL")
        else:
            log_wait("mismatch", "SL")
        keys("ret")
        log_wait("manual", "LP")
        power_off()
        return
    menu = screen_wait("menu", lambda f: count(f, panel) > 22000)
    if mode == "invalid":
        keys("f5")
        screen_wait("ignored", lambda f: count(f, warning) > 10)
        assert not log.read_text()
        return
    if mode == "typed":
        keys("f3", "shift-a", "u", "r", "o", "r", "a", "ret")
        keys("t", "e", "s", "t", "minus", "t", "o", "k", "e", "n", "shift-1", "ret")
    else:
        keys("f5" if mode == "profile" else "f2")
    screen_wait("confirm", lambda f: 5000 < count(f, panel) < count(menu, panel) // 2)
    if mode == "cancel":
        keys("esc")
        assert shot("back").tobytes() == menu.tobytes() and not log.read_text()
        return
    keys("ret")
    if mode in ("blocked", "vtd"):
        # The post-handoff error view has no panel or selection and the
        # service loop must never emit its S (start scan) marker.
        screen_wait("inhibited", lambda f: count(f, warning) > 40 and not count(f, panel))
        assert log.read_text() == ("B" if mode == "blocked" else "D")
        return
    if mode in ("badcal", "nomaster"):
        log_wait("calibration" if mode == "badcal" else "pci", "SF")
        keys("f4")
        assert log.read_text() == "SF"
        power_off()
        return
    if mode == "active":
        log_wait("no-request", "SL")
        power_off()
        return
    if mode in ("manual", "child", "retry"):
        log_wait("scan", "SL")
        keys("ret")
        empty = field(log_wait("password", "LP"))
        if mode == "retry":
            wrong = enter_secret(True)
            log_wait("denied", "AF", delay=32)
            keys("f4")
            log_wait("rescan", "FSL")
            keys("ret")
            assert field(log_wait("cleared", "FSLP")) == empty
        masked = enter_secret()
        assert masked != empty
        if mode == "retry":
            # Two different passwords with the same length must look identical.
            assert masked == wrong
    log_wait("dhcp", "JI")
    if mode == "manual":
        keys("f4")
        log_wait("again", "SL")
        keys("down", "ret")
        log_wait("open", "LP")
        keys("ret")
        log_wait("open-ip", "JI")
    assert "!" not in log.read_text()
    power_off()


def on_timeout(*args):
    raise TimeoutError("QMP session timed out")


with tempfile.TemporaryDirectory() as tmp:
    folder = Path(tmp)
    log = folder / "events"
    media = ["-cdrom", image, "-boot", "d"]
    if medium != "cdrom":
        source = "fat:ro:" + image if medium == "folder" else image
        controller = "qemu-xhci,id=xhci,addr=14.0" if mode in ("app", "app-prod", "app-direct") else "qemu-xhci"
        # Leave port 1 available in app-direct. Together with app (2 to 4),
        # the two runs exercise all four of qemu-xhci's physical ports.
        storage = "usb-storage,drive=stick,bootindex=1"
        if mode == "app-direct":
            storage += ",bus=xhci.0,port=4"
        media = [
            "-drive", f"file={source},format=raw,if=none,id=stick,readonly=on",
            "-device", controller, "-device", storage,
        ]
        if mode in ("app", "app-prod"):
            media += ["-device", "usb-mouse,id=mouse,bus=xhci.0,port=2,usb_version=1"]
    boot = ["-bios", rom]
    if os.environ.get("VUEFI_VARS"):
        varstore = folder / "vars.fd"
        shutil.copyfile(os.environ["VUEFI_VARS"], varstore)
        boot = [
            "-drive", "format=raw,if=pflash,unit=0,readonly=on,file=" + rom,
            "-drive", "format=raw,if=pflash,unit=1,file=" + str(varstore),
        ]
    readback = {
        "blocked": 0xb1, "app-blocked": 0xb1, "vtd": 0xb2, "active": 0xb3, "badcal": 0xb4,
        "nomaster": 0xb5, "ports": 0xb6, "app": 0xb7,
        "app-prod": 0xb7, "app-prod-blocked": 0xb1, "app-prod-mismatch": 0xb8,
        "app-mismatch": 0xb8, "app-denied": 0xb8, "app-rescan": 0xb8, "app-direct": 0xb8,
    }.get(mode, 0xe9)
    devices = []
    if mode in ("app", "app-prod"):
        devices = [
            "-netdev", "user,id=wire", "-device",
            "virtio-net-pci,netdev=wire,disable-modern=on,disable-legacy=off,addr=05.0,"
            "mac=02:24:43:65:66:10,romfile=,rx_queue_size=256,tx_queue_size=256",
        ]
    if mode == "ports":
        # A separate, disconnected PCI endpoint at the exact bus/device/function.
        # No option ROM, network backend, radio or host PCI device.
        devices = [
            "-device", "pcie-root-port,id=port0,addr=14.0,chassis=1,multifunction=on",
            "-device", "e1000e,romfile=,addr=14.3",
            "-device", "isa-debug-exit,iobase=0xf4,iosize=0x04",
        ]
    p = sp.Popen(
        [
            os.environ.get("VUEFI_QEMU", "qemu-system-x86_64"),
            "-machine", "q35,accel=tcg", "-cpu", "max", "-m", "512", "-smp", "2",
            *boot, "-display", "none", "-qmp", "stdio", "-monitor", "none", "-serial", "none",
            "-chardev", "file,id=events,path=" + str(log),
            "-device", "isa-debugcon,chardev=events,readback=" + str(readback),
            "-net", "none", "-no-reboot", *devices, *media,
        ],
        stdin=sp.PIPE,
        stdout=sp.PIPE,
        text=True,
    )
    try:
        signal.signal(signal.SIGALRM, on_timeout)
        signal.alarm(105 if mode == "app" else 80)
        session()
        print(medium, mode, "ok", log.read_text()[:70], flush=True)
    finally:
        signal.alarm(0)
        if p.poll() is None:
            p.terminate()
        p.wait(timeout=8)
