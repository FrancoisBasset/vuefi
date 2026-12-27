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

## stb_vorbis

VueFI uses the [MIT license option](LICENSE-stb) for [stb_vorbis.c](https://github.com/nothings/stb/blob/21866938dc8288aec83f31bb02e655a0d3847cd7/stb_vorbis.c). Only applications with `<audio :file>` carry the decoder and its MIT notice. The standard `src` path still performs conversion on the development machine.

The [reader](../vorbis.h) checks one logical [Ogg stream](https://xiph.org/ogg/doc/framing.html) with [Vorbis](https://www.xiph.org/vorbis/doc/Vorbis_I_spec.html) identification, page checksums and a bounded final sample count. It uses stb's pull API for compressed inputs up to 16 MiB. This makes seeking possible with one decoder, without a new file system or allocator inside the vendor library. We considered libvorbis and its libogg dependency. The single translation unit and caller-provided arena fit the existing C and WebAssembly builds. We still recommend trusted inputs.

The [port](../vorbis_port.h) supplies the required declarations, in-place sorting, trigonometric functions, exponent scaling and integer lookup root. A fixed 2 MiB arena covers setup and working memory. An additional 64 blocks of 2,048 stereo samples cover the hardware mixer queue even at 4× speed and 96 kHz. All file bytes, playback state and decoded samples belong to the individual player. The host preview has no audio or file imports.

### Updating stb_vorbis

1. Review the license and source at a pinned upstream revision. The original SHA-256 digest for `21866938dc8288aec83f31bb02e655a0d3847cd7` is `97a8febc738e6a29fafc8d8bc557c7f17ad3db7ba6544485f59395cc6008b764`.
2. Apply [the two port hooks](vorbis.patch) from inside this directory with `patch -p0 < vorbis.patch` to a fresh upstream file. The result has SHA-256 digest `3aae9bda3648501b885e84e7c46754a0edf1d2405cd31c4ee2280774f5457a92`. Review new calls to C library functions, allocations and seek logic. Update the digest test with the reviewed source.
3. Run `node test/vorbis.test.js` and `node test/mp3.test.js` to compare decoded channels and loops with FFmpeg. Use `npm run test:package` for the installed CLI, and `npm run test:uefi` and `npm run test:virtualbox` for the stereo output of the physical driver code in virtual machines.

## Miniaac

The [AAC reader](../aac.h) uses John Regan’s [Miniaac 1.0.1](https://buffering.party/software/miniaac/) under the [0BSD license](LICENSE-maac). The generated C header is usable without a system math library, heap, filesystem, threads or startup routine. Both targets build the same compact codebooks. VueFI keeps decoder state per stream and passes a single AAC-LC access unit to the low-level API. Only a mono element or one stereo pair, fill data and an end marker are accepted. ADTS packet boundaries follow the [ADTS header syntax](https://ffmpeg.org/doxygen/trunk/adts__header_8c_source.html). Unsupported extensions and incomplete input produce a player error.

### Updating Miniaac

1. Review the [upstream release archive](https://buffering.party/software/miniaac/miniaac-1.0.1.tar.gz) and its license. Version 1.0.1 has SHA-256 `a1e3e5bc6c6c66961b332431c955528577163113535831483ac285e6602d07a8`. The original `maac.h` has SHA-256 `a3b9f2bff81a1c4a3393dbf94d842ef73fdb5f336f8abbe8c54d522bd72bc1cf`.
2. Keep `LICENSE` as `LICENSE-maac`. From this directory apply [the two changes](maac.patch) with `patch -p1 < maac.patch` to an unmodified header. This removes an unused stdio include and corrects the left half of a LONG_START frame to use the previous long window shape. The right half uses the current short shape. Compare the [reference implementation](https://ffmpeg.org/doxygen/6.1/aacdec__template_8c_source.html). Verify the resulting digest in [the AAC tests](../../test/aac.test.js).
3. Run `node test/aac.test.js`, `npm run test:package`, `npm run test:uefi` and `npm run test:virtualbox`. The comparisons use separate FFmpeg decoding. For deterministic PCM comparisons, the test encoder disables synthesized noise. The sound-card tests use the default encoder settings. Confirm the notice is in the EFI for the file reader and absent from a simple app.

The mono [window transition fixture](../../test/fixtures/window.m4a) contains 5,201 samples of a generated 600 Hz test signal at 48 kHz. We retain the exact bytes because later encoders can choose a different window sequence. The command used FFmpeg 6.1.1.

```sh
ffmpeg -f lavfi -i "sine=frequency=600:sample_rate=48000:duration=1" -af atrim=end_sample=5201 -c:a aac -aac_pns 0 -movie_timescale 48000 window.m4a
```

## h264bsd

Only a `<video :file>` accepting MP4, MOV or M4V needs [h264bsd](https://github.com/oneam/h264bsd/tree/42bcb5d753ad86d84903354bf3c68423c28adb7b/src). This portable software decoder handles the Baseline profile without a platform media stack, system threads or disk APIs. The original Android sources use the [Apache License 2.0](avc/LICENSE-APACHE). The [upstream notice](avc/NOTICE.md) also covers the wrapper code under MIT. VueFI includes both texts in the reader’s executable. VueFI does not link a copy of FFmpeg.

The [adapter](../avc.c) builds as a separate freestanding translation unit. It provides bounded allocation for one group of decoder structures, in-place packets and a fixed-point 4:2:0 conversion. It uses no global file or presentation state. The display thread sets a temporary allocator context for a synchronous call. The audio service operates independently. Reopening or seeking to an independent group resets the decoder. [Movie indexing](../movie.h), [streaming](../movie_frame.h) and the [AAC track](../m4a.h) are VueFI code.

### Updating h264bsd

1. Review the license and all source changes since `42bcb5d753ad86d84903354bf3c68423c28adb7b`. Copy the 52 C sources and headers from the upstream `src` directory without recoding them. Keep the upstream license as `avc/NOTICE.md` and the full Apache 2.0 text. Check the exact file names and SHA-256 digests in [the movie tests](../../test/movie.test.js).
2. Review dependencies, allocation sizes, packet mutation, supported profiles and the cropping contract. The reader passes individual NAL units after checking their lengths. It rejects changing parameter sets, interlacing, B frames and streams with more than four references. Use trusted local media.
3. Run `node test/movie.test.js` for independent reference images and PCM comparisons. Test the packaged build without FFmpeg, the raw attachment on a QEMU USB volume and stereo output in both QEMU and VirtualBox. Recheck `VUEFI_BENCH_VIDEO=avc npm run benchmark` before publishing a change to the decoder.

## lwIP

Only network-enabled EFI applications link the raw API of [lwIP 2.2.1](https://github.com/lwip-tcpip/lwip/tree/STABLE-2_2_1_RELEASE). The files under `lwip/` are verbatim from the [release archive](https://codeload.github.com/lwip-tcpip/lwip/tar.gz/refs/tags/STABLE-2_2_1_RELEASE), SHA-256 `ce0b7461c0ad9602c376f0bf07c5eb7253b48c7bf66f011c6bf3e2a96731c539`. Copy the upstream `COPYING` and only the translation units and headers required by [stack.c](../net/stack.c), keeping their paths relative to `src/`. A Clang dependency file (`-MMD`) lists them. The firmware platform definitions in [port/](../net/port/) use `NO_SYS` and the callback API, without a POSIX compatibility layer. Firmware supplies Ethernet I/O, memory operations and a millisecond clock. Run `node test/network.test.js` and `npm run test:network` after updating the sources.
