#!/usr/bin/env python3
"""Verify the allowlist, PE subsystem and byte identity across both boot paths."""
from pathlib import Path
import hashlib
import os
import struct
import subprocess as sp
import tempfile
import zipfile

os.chdir(Path(__file__).resolve().parent)
out = Path("out")
name = "VueFI-9560-SCI"
image = out / (name + ".iso")
data = image.read_bytes()
efi = (out / (name + ".efi")).read_bytes()
expected = {"EFI/BOOT/BOOTX64.EFI": efi, "EFI/INTER.TXT": (out / "INTER.TXT").read_bytes()}

assert efi[:2] == b"MZ"
pe = struct.unpack_from("<I", efi, 60)[0]
assert efi[pe:pe+6] == b"PE\0\0d\x86"
assert struct.unpack_from("<H", efi, pe+24)[0] == 0x20b
assert struct.unpack_from("<H", efi, pe+24+68)[0] == 10
assert not any(efi[pe+24+120:pe+24+128])
assert b"Q\x00E\x00M\x00U\x00" not in efi and b"T\x00C\x00G\x00" not in efi
assert data[510:512] == bytes([85,170]) and data[450] == 239
start, blocks = struct.unpack_from("<II", data, 454)
assert start == 2048 and (start+blocks)*512 == len(data)

report = sp.check_output(["xorriso", "-indev", str(image), "-report_el_torito", "plain",
                          "-report_system_area", "plain"], text=True, stderr=sp.DEVNULL)
assert "UEFI  y" in report and "0xef" in report

def files(root):
    return {f.relative_to(root).as_posix().upper(): f.read_bytes()
            for f in root.rglob("*") if f.is_file()}

with tempfile.TemporaryDirectory() as work:
    root = Path(work)
    fat = root / "usb.img"
    fat.write_bytes(data[start*512:(start+blocks)*512])
    sp.run(["7z", "x", "-tFAT", "-y", "-o"+str(root/"fat"), str(fat)],
           check=True, stdout=sp.DEVNULL)
    assert files(root / "fat") == expected
    (root / "cd").mkdir()
    sp.run(["bsdtar", "-xf", str(image), "-C", str(root / "cd")], check=True)
    assert files(root / "cd") == expected

archive = out / (name + "-USB.zip")
with zipfile.ZipFile(archive, "w") as z:
    for key, blob in expected.items():
        z.writestr(zipfile.ZipInfo(key, date_time=(2026,1,1,0,0,0)), blob, compress_type=zipfile.ZIP_DEFLATED)
with zipfile.ZipFile(archive) as z:
    assert not z.testzip() and {key: z.read(key) for key in z.namelist()} == expected
print("UEFI x64, El Torito, MBR FAT + USB ZIP verified. Only BOOTX64.EFI and INTER.TXT.")
print(hashlib.sha256(data).hexdigest(), image)
