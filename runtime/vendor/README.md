# Optional runtime decoders

## Wuffs

`wuffs-v0.4.c` is the unmodified [Wuffs C release](https://github.com/google/wuffs/blob/d78e136370711c9a2938f4d044634ede9821bb5c/release/c/wuffs-v0.4.c) at revision `d78e136370711c9a2938f4d044634ede9821bb5c`. VueFI uses the [MIT license option](LICENSE-MIT). A build using the runtime decoder appends the notice to the `.vuefi` section. The file stays local so building a project never downloads code from upstream.

Only `<img :file="path">` includes the [photo reader](../photo.h) and [GIF player](../gif.h). Static PNG and JPEG assets still become pixel data on the host. A native decoder is useful when a user supplies the picture *after* compilation. Wuffs lets us feed a 64 KiB window from a firmware file or preview volume. The decoder uses no host service, file API, graphics backend or thread.

The GIF and LZW modules use caller-owned storage per image slot. The player decodes transparent patches over the current RGBA surface and copies the affected rectangle for restore-previous disposal. It keeps only one frame header ahead to distinguish stills and completed sequences. See the [GIF89a specification](https://www.w3.org/Graphics/GIF/spec-gif89a.txt) and `node test/gif.test.js`.

The [module list](../wuffs.h) enables PNG, JPEG and RGBA for photos. For `<video :file>` and `compression="jpeg"` the [video reader](../mjpeg.h) uses JPEG and RGB565. It writes one sequential frame directly into the shared video buffer without a second output surface. Adaptive video with known sources has no JPEG dependency. The headers in `freestanding/` are declarations for the C release. The adapter initializes a single shared decoder and gives unused allocation helpers internal linkage. The linker drops them. Only VueFI owns file handles, pixel buffers and temporary working memory. Full-size decoder output is bounded before any pixel allocation. The active build checks that neither the EFI nor the preview needs a dynamic library.

### Updating Wuffs

1. Review the upstream source, license, generated release and [published digests](https://github.com/google/wuffs-mirror-release-c/blob/main/sync.txt). Pin the reviewed commit instead of following a branch.
2. Copy `release/c/wuffs-v0.4.c` without rewriting line endings, copy `LICENSE-MIT` and update this file. Check `sha256sum runtime/vendor/wuffs-v0.4.c` against upstream and update the test fixture. Current digest is `5b2475dcc2488cace29dc9e62d94b509c2176b8a5e0529387c8c4d369784ad6b`.
3. Recheck the module list, constructor declarations and freestanding shims. Exercise `node test/photos.test.js`, `node test/bitmap.test.js`, `node test/jpeg.test.js` and `npm run test:uefi`. Run `npm run test:virtualbox` on a compatible machine. Confirm the notice is present in the photo reader and absent from a simple application.

## minimp3

The [MP3 reader](../mp3.h) compiles the original [minimp3.h](https://github.com/lieff/minimp3/blob/43ca0d8b20ff6a03c69de11f355364fc290c0cb7/minimp3.h) at revision `43ca0d8b20ff6a03c69de11f355364fc290c0cb7`. It is dedicated to the public domain under [CC0 1.0](LICENSE-CC0). The reader is enabled for `<audio :file>`. These applications carry the CC0 text in the `.vuefi` section. Builds using only `src` continue to use host conversion.

We use the Layer III frame API with 16-bit output, caller-owned storage and the scalar path in both targets. There is no dependency on a hosted file API, a system sound library or a general heap. The UEFI and preview readers share indexing, bounded reads, seek preroll, gapless trim and resampling. See the [upstream layer around the frame API](https://github.com/lieff/minimp3/blob/43ca0d8b20ff6a03c69de11f355364fc290c0cb7/minimp3_ex.h) and the [FFmpeg demuxer](https://github.com/FFmpeg/FFmpeg/blob/master/libavformat/mp3dec.c) for Xing and decoder delay conventions.

### Updating minimp3

1. Review the upstream changes and the public domain dedication. Pin the reviewed commit and copy the header and `LICENSE` (stored as `LICENSE-CC0`) without editing them.
2. Check `sha256sum runtime/vendor/minimp3.h`. The current digest is `fd0653dd2fc64a508013bf1069259a1d83dd225ebbebc2971295f1249603bd4e`. Update the digest test with the reviewed source.
3. Review the adapter's calls to the header parsing helpers and any new C library requirements. Run `node test/mp3.test.js`, `node test/wave.test.js`, `npm run test:uefi` and `npm run test:virtualbox`. The tests compare seeks and loops to independently decoded PCM and capture both output channels in the VMs. Check the decoder and notice stay out of an application without a file player.
