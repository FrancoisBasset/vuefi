<p align="center">
  <img src="docs/wordmark.svg" width="270" alt="VueFI">
</p>

<h1 align="center">Build UEFI apps with Vue-style components</h1>
<p align="center">
  <strong>Write App.vue. Boot BOOTX64.EFI.</strong><br>
  <a href="docs/guide.md">Démarrer en français</a> ·
  <a href="docs/syntax.md">Syntax</a> ·
  <a href="docs/compatibility.md">Compatibility</a> ·
  <a href="docs/examples.md">Examples</a> ·
  <a href="docs/uefi.md">Firmware</a> ·
  <a href="CONTRIBUTING.md">Contribute</a> ·
  <a href="https://github.com/FrancoisBasset/vuefi/actions/workflows/ci.yml">Builds &amp; tests</a>
</p>

![VueFI dashboard running in OVMF, with firmware time, memory and volume entries](docs/images/dashboard.png)

*The [dashboard](examples/dashboard/App.vue) running under QEMU with OVMF. Its clock, memory snapshot and file count come from the firmware.*

VueFI compiles a small, typed subset of Vue 3 single-file components to **standalone x86-64 UEFI applications**. It turns templates, state and handlers into native code, draws through the firmware's Graphics Output Protocol and handles keyboard and pointer input. Your EFI contains the UI, fonts, graphics and any embedded video and audio. It needs no OS, browser, JavaScript engine or WebAssembly runtime.

## First boot

Use Node.js 20.19 or newer with npm. Node 24 on Linux x64 is the locally tested setup. The compiler arrives as an npm dependency. Allow roughly 420 MiB for the installed tools. QEMU and OVMF are optional for development.

Install from GitHub with npm and Git. The short command `npm install vuefi` requires a separate public npm release.

```sh
mkdir vuefi-lab
cd vuefi-lab
npm init -y
npm install FrancoisBasset/vuefi
npx vuefi new my-first-app --yes
cd my-first-app
npx vuefi dev
```

Without Git, use `npm install https://codeload.github.com/FrancoisBasset/vuefi/tar.gz/refs/heads/master` or `npm install ./vuefi-0.60.0.tgz` at the installation step. For an existing app, run `npm install -D FrancoisBasset/vuefi` inside the project and check `npx vuefi --version`.

To install the CLI globally, use `npm install --global --include=optional https://codeload.github.com/FrancoisBasset/vuefi/tar.gz/refs/heads/master`. Run `vuefi doctor` and `vuefi new --list`. With a global install, use `vuefi` directly for each command. See the [installation guide](docs/guide.md#1-installer-le-framework) for PATH and local version checks.

Open the URL printed in your terminal. Type your name and watch the heading change. The default [minimal starter](examples/minimal/App.vue) has no CSS. Try adding `<style>h1 { color: #234567; }</style>` and save. Compatible style edits keep the name you typed. Stop the server with Ctrl+C, or open a second terminal in the app directory.

```sh
npx vuefi build
npx vuefi run
```

Each build produces two ways to boot the same app.

| Output | Use |
| --- | --- |
| `dist/EFI/BOOT/BOOTX64.EFI` | Native x86-64 UEFI executable. Companion apps live alongside the `BOOT` directory. |
| `dist/vuefi.iso` | Hybrid UEFI image containing this build’s executables and any external media. Boot it as a virtual CD or write it as a disk image to a test USB drive. |

Large converted clips automatically go to `dist/EFI/*.VFM`. [Original files](docs/media.md#conserver-le-fichier-original) keep their extension. Copy the whole `dist/EFI` directory if the CLI lists media files. Use `vuefi build --media-storage embedded` to require a single binary per app or `--media-storage external` to stream every clip from disk. [How media works](docs/media.md). To control a [list of audio or video players](docs/media.md#lecteurs-dans-une-boucle), give each row a `:key` and use `ref([])` to address the current order. Reordering the list preserves the playhead.

Adaptive compression keeps the same RGB565 pixels. For detailed movies, try [`compression="jpeg"`](docs/media.md#réduire-la-taille-dun-film) to trade some image precision for smaller files. Use `vuefi media intro.mp4 --vfm1` when exporting to a [player built before 0.25](docs/media.md#compatibilité-des-fichiers-vfm). For higher resolution, add `quality="high" fps="30"` to a video or select [an HD conversion profile](docs/media.md#choisir-la-qualité).

`run` rebuilds and boots the ISO as a read-only USB drive in a networkless QEMU VM. Try `npx vuefi run --media cdrom` for optical boot. Only emulation needs `qemu-system-x86_64` and x64 OVMF. On Ubuntu, install them with `sudo apt install qemu-system-x86 ovmf`.

**Writing the image erases the selected drive.** Back it up and verify the target first. Use a disk image writer on the whole USB device. Copying the ISO as an ordinary file will not create the EFI partition. The images are unsigned and require x64 UEFI. See the [firmware guide](docs/uefi.md#démarrer-sur-une-clé-usb) for instructions and Secure Boot limitations.

## Your whole app

Replace `App.vue` with this counter. The [built-in styles](docs/syntax.md#styles) use black text on a white page and compact, neutral controls. Add a `<style>` block to customize individual elements.

```vue
<script setup>
const count = ref(0)
</script>

<template>
  <main>
    <h1>Hello, UEFI!</h1>
    <p>Clicks so far · {{ count }}</p>
    <button @click="count++">Click me!</button>
  </main>
</template>
```

## CLI

| Command | What it does |
| --- | --- |
| `vuefi new --list` | Browse starter projects by category and see which ones require FFmpeg. |
| `vuefi new [name] [-t template] [-y]` | Ask for a name and a starter, or use explicit choices. |
| `vuefi dev [dir] [--port 5173]` | Watch components and local media. Preview the shared C renderer compiled to WebAssembly on localhost. |
| `vuefi check [dir]` | Check syntax, types, assets and companion apps. Verify direct media with the native readers without writing build outputs. |
| `vuefi build [dir] [--no-iso]` | Compile the native EFI files and build a hybrid ISO. Use `--no-iso` to skip packaging. |
| `vuefi run [dir] [--media usb]` | Test the image as `usb` (default) or `cdrom`. Use `folder` to boot the loose files in `dist`. |
| `vuefi media <file> [--quality hd] [--fps 30] [--compression jpeg]` | Convert an extra clip for a runtime file picker. Ordinary `src` files are converted automatically. |
| `vuefi doctor` | Check Node, compiler and optional emulation tools. |
| `vuefi help` | List commands, options and examples. |

Try editing a background color in `App.vue`. Watch for `relinked` in the terminal when the preview can reuse its code. When the preview reads **Styles**, the film keeps playing, the focus stays in your input and your Canvas keeps its pixels. The dev server also reuses unchanged clips between edits. Check [reload times](docs/performance.md#rechargement-de-laperçu) with `npm run benchmark:dev` in a checkout.

Tab or the arrows move focus. Enter or Space activates a button. Esc returns to the caller. Move the pointer over a button to see a hand, or over an input to see a text cursor. Use the wheel to scroll long views. The preview simulates firmware data and never boots another program.

For [VirtualBox](docs/uefi.md#virtualbox), choose **EFI 64-bit**, **USB Tablet** and **USB 3.0 (xHCI)** before booting the ISO. `vuefi run` configures an absolute USB tablet in QEMU automatically. On physical PCs, support depends on firmware pointer protocols or access to a compatible USB HID mouse. Rebuild with VueFI 0.3.0 or later for faster relative mouse movement on larger screens.

## Pick a starter

**Edit text and drag a clip onto the page.** Try `npx vuefi new notes -t editor`. [Daybook](examples/editor/App.vue) keeps a scratchpad and undo history in RAM. See the [keyboard, clipboard, drag and pointer guide](docs/input.md). Try [selecting a flight code](docs/selection.md) with one click or copy styled paragraphs into a field.

**Measure a real frame.** Try `npx vuefi new monitor -t pulse` or run `npm run benchmark` from a checkout. [Compare update rates and memory use](docs/performance.md) on the same component in OVMF and WebAssembly.

**Size tracks to their labels.** [The route card](docs/sizing.md) aligns distances and units with the first or last line of each place name. Shorten the names to see the flexible column grow.

**Make room on a small display.** Try [the interactive swatch strip](docs/alignment.md). Switch between protected and fixed centering, mirror grid tracks and collapse a flex item while keeping the other controls on the same line.

**Explore the control gallery.** With FFmpeg installed, run `npx vuefi new kit -t widgets`. [Field kit](examples/widgets/App.vue) has eight pages, 22 input types and a live table. Press F6 and try reordering rows with F10 while editing. See [reactive records, lists, effects and dynamic views](docs/reactivity.md).

**Keep a file reader small.** Use `<audio :file="path" formats="wav,mp3" controls />` to open WAV and MP3 from a drive. [Choose which decoders to include](docs/media.md#choisir-les-décodeurs) or omit `formats` for the full selection. A player with a project `src` already includes only the code needed for its prepared media.

**Open media from a volume.** Run `npx vuefi new shelf -t library` with FFmpeg installed. [Media library](examples/library/App.vue) reads the boot image and other mounted drives. Try F2 for video, F3 for a picture and F4 for sound. Press **F7** to play [Cove, a raw MP4 with H.264 Baseline and AAC-LC](docs/mp4.md), or switch to **Audio only**. The simpler reader in the guide builds without FFmpeg. The native readers can open [Motion JPEG AVI with optional PCM audio](docs/avi.md), [integer and floating-point WAV](docs/audio.md#précision-des-fichiers-wav), [MP3](docs/audio.md#ouvrir-un-mp3-depuis-une-clé), [AAC-LC in ADTS](docs/audio.md#ouvrir-un-aac-depuis-une-clé), [M4A and AAC-LC soundtracks in MP4, M4V or MOV](docs/audio.md#ouvrir-un-m4a) or [Ogg Vorbis](docs/audio.md#ouvrir-un-ogg-vorbis) directly from a mounted volume. Run `npx vuefi new photos -t viewer` to pan, zoom and rotate PNG, JPEG, BMP or GIF files. In [the viewer](docs/images.md), press **G** to open or pause the bundled northern lights GIF. This starter runs without FFmpeg. Try `audio` for [playlists and stereo levels](docs/audio.md).

**Add a flight log.** Use [reactive pictograms](docs/unicode.md) in labels, buttons, Canvas and SVG. Try `<button>🔧 Settings</button>`. VueFI compiles the outlines as monochrome masks. The CSS text color sets the color of the icon.

**Compare easing curves.** Try `npx vuefi new race -t motion`. [Form and time](examples/motion/App.vue) animates native widgets and SVG on the same timeline. See [motion and filters](docs/motion.md), [group opacity](docs/opacity.md) and [local fonts](docs/styles.md#polices-locales).

**Try a responsive setup screen.** Run `npx vuefi new settings -t setup`. [Axis](examples/setup/App.vue) changes contrast, spacing and text size for the current session without writing to firmware variables. See the [native CSS guide](docs/styles.md), [reactive variables and selectors](docs/selectors.md), [generated labels and indicators](docs/generated.md), [a checklist with `:has()`](docs/relations.md), [flexible rows](docs/flex.md), [named grid areas](docs/grid.md), [scrollable tables](docs/table.md) and [merged cells](docs/timetable.md).

**Draw and animate.** Try `npx vuefi new sky -t orbits`. [Orbit lab](examples/orbits/App.vue) animates dashed orbits around an off-center radial gradient. It combines Canvas 2D, [reactive SVG](docs/svg.md), MathML and elapsed time. Read the [graphics and lifecycle guide](docs/graphics.md).

**Sketch with the mouse.** Run `npx vuefi new paper -t sketch`. [Ink & paper](examples/sketch/App.vue) uses [SVG masks](docs/svg.md) and [Canvas pixel buffers](docs/canvas.md) for a drawing desk with live shape previews, an eraser and single-step undo.

**Compose a trail log.** Run `npx vuefi new hike -t fieldbook`. The [Shoreline trail](examples/fieldbook/App.vue) starter uses a scoped slot, styled inline text and a table with reactive rows. See [documents, links, images and embedded views](docs/documents.md).

**Overlay a playback control.** [This three-chapter player](docs/position.md) moves a button out of the picture’s center while it plays. A grid marker follows the current chapter.

**Frame a responsive player.** Use `video { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; object-position: center; }` or [share a row between three tiles with calc()](docs/styles.md#dimensions-et-calculs). [Follow a tide marker](docs/responsive.md) with `min()`, `max()`, `clamp()` and `inset`.

**Open a local file.** Use `<a href="./Help.vue" target="panel">Help</a>` and `<iframe name="panel" />`. The [miniature control room](docs/navigation.md) swaps an MP4 and a WAV inside one frame.

**Mix text and actions.** [Compose a paragraph](docs/documents.md#composer-une-ligne) with nested formatting, wrapping links and highlighted words. Try changing its width. The link keeps one keyboard stop and follows the text on each line.

**Build a native form.** Run `npx vuefi new airfield -t forms`. Try the [flight plan](examples/forms/App.vue) with [validation messages and patterns](docs/validation.md), [SVG icons in a select](docs/choices.md), a range, a color picker and a modal dialog. See the [control and event reference](docs/forms.md).

Use `npx vuefi new my-app -t counter` for the styled counter. Every gallery starter defines its own appearance in its `.vue` files.

| [Hello](examples/hello) | [Counter](examples/counter) | [Dashboard](examples/dashboard) | [Calculator](examples/calculator) |
|:---:|:---:|:---:|:---:|
| [![Hello](docs/images/hello.png)](examples/hello/App.vue) | [![Counter](docs/images/counter-click.png)](examples/counter/App.vue) | [![Dashboard](docs/images/dashboard.png)](examples/dashboard/App.vue) | [![Calculator](docs/images/calculator.png)](examples/calculator/App.vue) |
| [**Explorer**](examples/explorer) | [**Diagnostics**](examples/diagnostics) | [**Game**](examples/game) | [**Boot menu**](examples/boot) |
| [![Explorer](docs/images/explorer-file.png)](examples/explorer/App.vue) | [![Diagnostics](docs/images/diagnostics.png)](examples/diagnostics/App.vue) | [![Night Shift](docs/images/game.png)](examples/game/App.vue) | [![Launcher](docs/images/boot.png)](examples/boot/App.vue) |

All eight images are firmware captures. Try `npx vuefi new arcade -t game` or `npx vuefi new launcher -t boot`. The launcher includes two separately compiled child applications.

**Check your hardware.** Run `npx vuefi new signal -t testcard`, then `cd signal` and `npx vuefi build`. Boot the resulting EFI or ISO. Press V to play a [test pattern](docs/testcard.md) with alternating left and right clicks. Press L, R or B for an isolated tone. The app includes the original MP4 and WAV in one executable. Try `<video direct src="./card.mp4" controls />` to keep a compatible file in its original format without installing FFmpeg.

**Play a short film in firmware.** Install FFmpeg with ffprobe on the development machine. Run `npx vuefi new projection -t cinema`, then `cd projection` and `npx vuefi run`. The [cinema starter](examples/cinema/App.vue) includes MP4 video, English and French captions and WAV audio. Focus the player and press **C** or click **CC** to switch captions. [Position two speakers](docs/captions.md) with WebVTT and read their active text from a video ref. The EFI can output stereo through Intel AC97 and supported Intel HD Audio controllers. Try `npx vuefi run --audio hda` in QEMU. Playback also works without sound. The drivers were tested in QEMU and VirtualBox. Physical hardware remains unverified. See [media controls, formats and limits](docs/media.md). Try [Field radio](examples/audio/App.vue) for stereo balance, live channel levels and short loops.

**Mark a frame in [Cue Studio](docs/studio.md).** Run `npx vuefi new desk -t studio` with FFmpeg installed. Inside `desk`, run `npx vuefi run --audio hda`. Press F1 to play, drag the waveform to seek, then press F2, name a cue and hit Enter. [One Vue file](examples/studio/App.vue) ties together a stereo film, SVG meters, a Canvas timeline, CSS animation, a form and an editable cue table.

![Cue Studio editing the Windward short film under QEMU with OVMF](docs/images/studio.png)

**Boot all [26 apps](docs/examples.md) together.** With FFmpeg and ffprobe installed, run `npm ci` and `npm run showcase` from a checkout. Boot `tools/showcase/dist/vuefi.iso` in x64 UEFI mode. F1–F3 switch pages, 1–8 launch an app, F4 opens Cue Studio, F5 opens Signal check and Esc returns to the menu. Try [Firefly ferry](examples/lantern/App.vue), [Frame monitor](examples/pulse/App.vue) and [Departures](examples/departure/App.vue) with its opening film and two EFI utilities.

![The VueFI application launcher running on OVMF](docs/images/showcase.png)

**Try eight examples without FFmpeg.** From a checkout, run `npm ci` and `npm run gallery -- --run` with QEMU and OVMF installed. The [gallery](tools/gallery/App.vue) is itself a VueFI application. Type 1–8 to launch an example, then press Esc to return. `npm run gallery` alone builds `tools/gallery/dist/vuefi.iso` and its EFI files.

## Supported environment

Start with the [compatibility tables](docs/compatibility.md) for HTML, inputs, CSS, Vue directives, events, SVG, MathML and media. Each entry describes its native behavior, dependencies and limits. Try a [search field](docs/fields.md), [multiple selection](docs/choices.md), [calendar](docs/pickers.md), [confirmation dialog](docs/dialog.md) or [volume picker](docs/files.md) by pasting the example into `App.vue`.

- Local components, typed props, scoped slots, component models, scalar event payloads, refs, reactive records, typed arrays, computed expressions, effects, integer math, strings, events, conditions, loops, forms, images, tables, Canvas, SVG and software media playback.
- Firmware clock, graphics dimensions, available memory at startup, read-only browsing across [mounted volumes](docs/uefi.md#parcourir-le-volume), and launching a named EFI on the boot volume through firmware image services.
- x64 only, unsigned, GOP required. Tested with OVMF in virtual machines. Physical hardware and other host platforms remain unverified.
- No DOM, virtual DOM, general-purpose JavaScript, runtime npm packages or full CSS. The [reference](docs/syntax.md) lists the supported grammar and limits.

## From a checkout

```sh
npm ci
npm run dev
npm run build
npm test
npm run test:package
npm run test:uefi
```

The test suite requires FFmpeg and ffprobe. Firmware tests boot native applications without a guest OS, send keyboard and mouse events, inspect screen pixels, measure AC97 and HD Audio output and exercise EFI launchers. With VirtualBox 7.2 installed, run `npm run test:virtualbox` to check a second emulator. Read [how it works](docs/architecture.md) or [start contributing](CONTRIBUTING.md).

[MIT](LICENSE) · [Third-party notices](THIRD_PARTY.md) · Independent project, unaffiliated with Vue.js or the UEFI Forum.

**Make UEFI development fun again.**
