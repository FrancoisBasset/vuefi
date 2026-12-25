"""Build the files attached to a VueFI release. Never publish or sign them."""

import hashlib
import json
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]


def checksums(files):
    return "".join(
        f"{hashlib.sha256(data).hexdigest()}  {name}\n"
        for name, data in sorted(files.items())
    ).encode()


def gallery(destination):
    # Package only the images from this build, even in a working checkout
    # with stale files under tools/gallery/dist.
    images = json.loads(subprocess.check_output(
        ["node", "tools/gallery.js", "--json"], cwd=ROOT
    ))
    volume = ROOT / "tools/gallery/dist"
    files = {Path(p).relative_to(volume).as_posix(): Path(p).read_bytes() for p in images}
    if "EFI/BOOT/BOOTX64.EFI" not in files or len(files) != 11:
        raise ValueError("Expected the gallery, eight examples and two child images")
    for notice in ("LICENSE", "THIRD_PARTY.md"):
        files[notice] = (ROOT / notice).read_bytes()
    instructions = (ROOT / "tools/gallery/README.txt").read_text(encoding="utf-8")
    files["README.txt"] = instructions.replace("@VERSION@", VERSION).encode()
    files["SHA256SUMS"] = checksums(files)
    with zipfile.ZipFile(destination, "w") as archive:
        for name, data in sorted(files.items()):
            # Keep host timestamps, permissions and path prefixes out of the ZIP.
            entry = zipfile.ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED)


def main():
    output = ROOT / "dist/release"
    output.parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        stage = Path(tmp)
        gallery(stage / "vuefi-gallery-x64.zip")
        counter = stage / "counter"
        counter.mkdir()
        shutil.copyfile(ROOT / "test/fixtures/simple-counter.vue", counter / "App.vue")
        subprocess.run(["node", "bin/vuefi.js", "build", counter], cwd=ROOT, check=True)
        shutil.copyfile(counter / "dist/EFI/BOOT/BOOTX64.EFI", stage / "BOOTX64.EFI")
        subprocess.run(
            ["npm", "pack", "--ignore-scripts", "--silent", "--pack-destination", stage],
            cwd=ROOT, check=True,
        )
        names = ["BOOTX64.EFI", "vuefi-gallery-x64.zip", f"vuefi-{VERSION}.tgz"]
        sums = checksums({name: (stage / name).read_bytes() for name in names})
        (stage / "SHA256SUMS").write_bytes(sums)
        output.mkdir(exist_ok=True)
        for name in names + ["SHA256SUMS"]:
            (stage / name).replace(output / name)
        print(f"Release files in {output}")


if __name__ == "__main__":
    main()
