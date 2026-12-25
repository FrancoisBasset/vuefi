# Changelog

## 0.1.0 · First release

- Compile Vue-style single-file components to standalone x86-64 UEFI applications.
- Use typed refs, computed expressions, local components, props, events, conditions, loops, inputs and embedded PNGs.
- Preview changes locally with WebAssembly, keep compatible ref state and boot native images under QEMU.
- Read firmware data and directory entries, and launch sibling EFI applications through firmware services.
- Start from eight examples including a four-level puzzle and a launcher with two child images.
- Build one bootable gallery with all eight examples, numeric shortcuts and a shared volume.
- Install from the GitHub tag or its npm tarball. Generated projects use the matching release archive.

See the [language reference](docs/syntax.md) and [firmware guide](docs/uefi.md) for scope and known limitations.
