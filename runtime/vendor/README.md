# Wuffs in VueFI

`wuffs-v0.4.c` is the unmodified [Wuffs C release](https://github.com/google/wuffs/blob/d78e136370711c9a2938f4d044634ede9821bb5c/release/c/wuffs-v0.4.c) at revision `d78e136370711c9a2938f4d044634ede9821bb5c`. VueFI uses the [MIT license option](LICENSE-MIT). A build using the runtime decoder appends the notice to the `.vuefi` section. The file stays local so building a project never downloads code from upstream.

Only `<img :file="path">` includes [the adapter](../photo.h). Static PNG and JPEG assets still become pixel data on the host. A native decoder is useful when a user supplies the picture *after* compilation. Wuffs provides both readers through one C interface with caller-owned storage. It lets us feed the same 64 KiB window from a firmware file or preview volume. The decoder uses no host service, file API, graphics backend or thread.

The module list enables PNG and JPEG, their dependencies and RGBA output. The headers in `freestanding/` are declarations for the C release. The adapter initializes a single shared decoder and gives unused allocation helpers internal linkage. The linker drops them. Only VueFI owns file handles, pixel buffers and temporary working memory. Full-size decoder output is bounded before any pixel allocation. The active build checks that neither the EFI nor the preview needs a dynamic library.

## Updating

1. Review the upstream source, license, generated release and [published digests](https://github.com/google/wuffs-mirror-release-c/blob/main/sync.txt). Pin the reviewed commit instead of following a branch.
2. Copy `release/c/wuffs-v0.4.c` without rewriting line endings, copy `LICENSE-MIT` and update this file. Check `sha256sum runtime/vendor/wuffs-v0.4.c` against upstream and update the test fixture. Current digest is `5b2475dcc2488cace29dc9e62d94b509c2176b8a5e0529387c8c4d369784ad6b`.
3. Recheck the module list, constructor declarations and freestanding shims. Exercise `node test/photos.test.js`, `node test/bitmap.test.js` and `npm run test:uefi`. Run `npm run test:virtualbox` on a compatible machine. Confirm the notice is present in the photo reader and absent from a simple application.
