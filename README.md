<p align="center">
  <img src="docs/wordmark.svg" width="270" alt="VueFI">
</p>

<h1 align="center">Build UEFI apps with Vue-style components</h1>
<p align="center">
  <strong>Write App.vue. Boot BOOTX64.EFI.</strong><br>
  <a href="docs/guide.md">Démarrer en français</a> ·
  <a href="docs/README.md">Guides</a> ·
  <a href="docs/syntax.md">Syntax</a> ·
  <a href="docs/compatibility.md">Compatibility</a> ·
  <a href="docs/examples.md">Examples</a> ·
  <a href="docs/uefi.md">Firmware</a> ·
  <a href="CONTRIBUTING.md">Contribute</a> ·
  <a href="https://github.com/FrancoisBasset/vuefi/actions/workflows/ci.yml">Builds &amp; tests</a>
</p>

![Cue Studio editing a film in QEMU with OVMF](docs/images/studio.png)

*[Cue Studio](examples/studio/App.vue) running in UEFI. One Vue file plays a stereo film, draws a Canvas timeline, animates SVG meters and adds named cues to a table.*

VueFI compiles a typed subset of Vue 3 single-file components to **standalone x86-64 UEFI applications**. Templates, state and handlers become native code. Your application draws through the firmware’s Graphics Output Protocol. It needs no OS, browser, JavaScript interpreter or WebAssembly runtime.

**Try it first.** Open a [successful GitHub build](https://github.com/FrancoisBasset/vuefi/actions/workflows/ci.yml?query=branch%3Amaster+is%3Asuccess) and download `vuefi-starter-kit-x64` under Artifacts. Boot `studio.iso` in an x64 UEFI VM and press **F1**. Try `testcard.iso` to check pointer motion and stereo channels. The [kit guide](docs/kit.md) covers both. For all 48 apps in one menu, choose `vuefi-showcase-x64`.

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

Without Git, use `npm install https://codeload.github.com/FrancoisBasset/vuefi/tar.gz/refs/heads/master` or `npm install ./vuefi-0.100.0.tgz` at the installation step. For an existing app, run `npm install -D FrancoisBasset/vuefi` inside the project and check `npx vuefi --version`.

To install the CLI globally, use `npm install --global --include=optional https://codeload.github.com/FrancoisBasset/vuefi/tar.gz/refs/heads/master`. Run `vuefi doctor` and `vuefi new --list`. With a global install, use `vuefi` directly for each command. See the [installation guide](docs/guide.md#1-installer-le-framework) for PATH and local version checks.

Open the URL printed by `vuefi dev`. Type your name and watch the heading change. The default [minimal starter](examples/minimal/App.vue) has no CSS. Try adding `<style>h1 { color: #234567; }</style>` and save. Compatible style edits keep the name you typed. Stop the server with Ctrl+C, or open a second terminal in the app directory.

```sh
npx vuefi build
npx vuefi run
```

`vuefi build` produces a production app with no built-in diagnostic screens or debug shortcuts. Use `vuefi build --dev` to keep these tools on a real PC. Development files go under `dist/dev/` so testing cannot overwrite the production EFI or ISO. Both modes preserve your component’s own UI, error handlers and shortcuts. See [build modes](docs/guide.md#production-et-développement).

| Output | Use |
| --- | --- |
| `dist/EFI/BOOT/BOOTX64.EFI` | Native x86-64 UEFI executable. Companion apps live alongside the `BOOT` directory. |
| `dist/my-first-app.iso` | Hybrid UEFI image containing this build’s executables and any external media. Boot it as a virtual CD or write it as a disk image to a test USB drive. |

The CLI lists external media when a clip is too large to embed. In that case, keep the full `dist/EFI` directory or use the ISO. See [media packaging](#video-and-audio).

`run` rebuilds and boots the development ISO as a read-only USB drive in a QEMU VM with networking off by default. Start `npx vuefi run --network nat` for [Ethernet, DHCP and DNS](docs/network.md). Try `npx vuefi run --media cdrom` for optical boot. Only emulation needs `qemu-system-x86_64` and x64 OVMF. On Ubuntu, install them with `sudo apt install qemu-system-x86 ovmf`.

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

## Tailwind CSS by default

Use utilities directly in `App.vue`. VueFI runs the official Tailwind CSS 4 compiler on the development machine and translates the styles into native drawing and layout code. The EFI renders offline without a CSS parser, JavaScript or a browser. No extra install, CSS import or configuration is needed.

```html
<button class="rounded-xl bg-teal-700 px-5 py-3 text-white hover:bg-teal-800 focus:ring-2">
  Start
</button>
```

Try `npx vuefi new my-dashboard -t tailwind` and switch between light and dark themes. See the [utility reference, limits and examples](docs/tailwind.md) for responsive layouts, reactive classes and `@apply`. Preflight is omitted to preserve VueFI defaults. Set `"tailwind": false` in `vuefi.config.json` to opt out.

[![Tailwind CSS dashboard running under OVMF](docs/images/tailwind-dark.png)](examples/tailwind/App.vue)

## Native pages and history

Run `vuefi new atlas -t router -y` to try [Waypost](examples/router). From `atlas/`, run `vuefi routes` to see the generated paths, then `vuefi dev`. Open `/#/trails/lake?view=profile` in the preview. The same links and controls work offline in the EFI.

Add `<RouterView />` to `App.vue` and put each page in `pages/`. A file named `pages/trails/[id].vue` receives the address `/trails/lake` through `useRoute()`.

```js
const route = useRoute()
const router = useRouter()

function openTrail() {
  router.push({ name: 'trails-id', params: { id: 'lake' }, query: { view: 'notes' } })
}
```

Read `route.params.id` and `route.query.view` in the template. Call `router.back()` to return. The [routing guide](docs/routing.md) covers nested views, shared layouts, guards and the 64-entry history.

## Modules and Three.js

Import JavaScript, erasable TypeScript, JSON, compatible npm exports or versioned HTTPS modules. VueFI compiles reachable code and provides native adapters for selected APIs. `vuefi deps` tells you which path each dependency takes. See the [package compatibility table and CDN guide](docs/modules.md).

```sh
npx vuefi new facet -t three -y
cd facet
npx vuefi deps
npx vuefi build --offline
```

![Three native scenes in Facet](docs/images/facet.png)

Start [Facet](examples/three/App.vue) with `npx vuefi dev` or boot `dist/facet.iso`. Use F1–F3 to switch scenes and P to pause. The [Three.js subset](docs/three.md) renders triangles in software. It requires no browser, GPU driver or internet connection in firmware.

## CLI

| Command | What it does |
| --- | --- |
| `vuefi new --list` | Browse starter projects by category and see which ones require FFmpeg. |
| `vuefi new [name] [-t template] [-y]` | Ask for a name and a starter, or use explicit choices. |
| `vuefi new atlas -t router` | Try [Waypost](examples/router), an offline trail atlas with native navigation. |
| `vuefi deps [dir]` | Show imports, used exports and native adapters. Download missing public CDN sources and record their hashes. |
| `vuefi cache clean` | Remove downloaded module files in this project. Keep `vuefi.lock.json`. |
| `vuefi routes [dir]` | List [routes](docs/routing.md), page files, names, layouts and redirects. |
| `vuefi new my-stick -t pc-kit` | Build a [PC Kit](docs/pc-kit.md) with local tools and Ethernet, Wi-Fi and USB variants. |
| `vuefi new theatre -t streaming --network wifi` | Configure a Connected starter for `wifi`, `ethernet` or USB tethering (`usb`). See [firmware interfaces](docs/network.md#choisir-la-connexion-à-la-création-du-projet). |
| `vuefi dev [dir] [--port 5173] [--network auto]` | Preview the shared C renderer on localhost with live reload and optional `slow` or `offline` network simulation. |
| `vuefi check [dir]` | Check syntax, types, assets and companion apps. Verify direct media with the native readers without writing build outputs. |
| `vuefi wifi [dir]` | Set up `vuefi.config.json` and `.env` for a [private Wi-Fi ISO](docs/wifi.md). |
| `vuefi build [dir]` | Compile production EFI files and a hybrid ISO. Use `--public` to omit the Wi-Fi profile or `--no-iso` to skip packaging. |
| `vuefi build --dev [dir]` | Build with runtime diagnostics under `dist/dev/`. Combine with `--public` to omit the Wi-Fi profile. |
| `vuefi run [dir] [--media usb]` | Test a development image as `usb` (default) or `cdrom`. Use `folder` to boot loose files from `dist/dev/`. |
| `vuefi asset <https-url> [--sha256 digest]` | Save an [SVG or font](docs/remote.md#svg-et-polices-hors-ligne) inside the project. Offline builds verify the saved content. |
| `vuefi media <file> --inspect` | Check MP4, MOV or M4V with the VueFI decoder. Use `--split` separately for [FAT32](docs/large-video.md). |
| `vuefi media <file> [--quality hd] [--fps 30] [--compression jpeg]` | Convert an extra clip for a runtime file picker. Ordinary `src` files are converted automatically. |
| `vuefi doctor` | Check Node, compiler and optional emulation tools. |
| `vuefi help` | List commands, options and examples. |

Try editing a background color in `App.vue`. Watch for `relinked` in the terminal when the preview can reuse its code. When the preview reads **Styles**, the film keeps playing, the focus stays in your input and your Canvas keeps its pixels. The dev server also reuses unchanged clips between edits. Check [reload times](docs/performance.md#rechargement-de-laperçu) with `npm run benchmark:dev` in a checkout.

Tab or the arrows move focus. Enter or Space activates a button. Esc returns to the caller. Move the pointer over a button to see a hand, or over an input to see a text cursor. Use the wheel to scroll long views. The preview simulates firmware data and never boots another program.

For [VirtualBox](docs/uefi.md#virtualbox), choose **EFI 64-bit**, **USB Tablet** and **USB 3.0 (xHCI)** before booting the ISO. `vuefi run` configures an absolute USB tablet in QEMU automatically. On physical PCs, support depends on firmware pointer protocols or access to a compatible USB HID mouse. Rebuild with VueFI 0.3.0 or later for faster relative mouse movement on larger screens.

Use `--offline` to require a populated module cache, or `--frozen-lockfile` to refuse new CDN URLs. Both work with `dev`, `check`, `build`, `run`, `routes` and `deps`. Commit `vuefi.lock.json` with the project. [Offline builds and limits](docs/modules.md).

## Video and audio

For a standalone signal check, run `npx vuefi new signal -t testcard -y`. Inside `signal`, run `npx vuefi check` then `npx vuefi build`. Boot the ISO and press **V**. A hand makes one revolution in six seconds while a pulse alternates left and right. At low speaker volume, try **L**, **R** or **B** for a test tone on each channel or both. This starter needs no converter.

| Source | How it gets to the screen |
| --- | --- |
| `<video src="./intro.mp4" controls />` | Automatic conversion with FFmpeg and ffprobe on the development machine. This also handles WebM, AVI and animated GIF. Use [quality settings](docs/media.md#choisir-la-qualité) or `compression="jpeg"` for detailed films. |
| `<video direct src="./card.mp4" controls />` | Keep the original file. The firmware player supports a subset of [H.264 Baseline and Motion JPEG in MP4, MOV or M4V](docs/mp4.md), plus [Motion JPEG AVI](docs/avi.md). Run `vuefi check` to verify a direct source. |
| `<audio direct src="./tone.wav" controls />` | Read compatible [WAV, MP3, AAC, M4A and Ogg Vorbis](docs/audio.md) streams with the native decoders. |
| `<audio :file="path" formats="wav,mp3" controls />` | Pick a file from a mounted volume at runtime. Restrict [the decoders included in the EFI](docs/media.md#choisir-les-décodeurs) or omit `formats` for all available readers. |

**Streaming.** Try [Screening room](docs/streaming.md) to play MP4 from HTTP(S), fetch a JSON catalog and seek without downloading the whole movie. The server must support byte ranges for files over 1 MiB. Use `vuefi network --demo --video ./film.mp4` to [try your own movie](docs/streaming.md#lire-votre-propre-film) over loopback. For live MP3, [Wideband](docs/radio.md) uses a continuous HTTP response and a three-second PCM ring.

**Remote images.** Start the [photo journal](docs/remote.md) with `vuefi new photos -t remote-gallery`. Fetch JSON, bind images inside a loop and try a local fallback. VueFI loads visible rows progressively and reuses decoded images when you scroll back. The [image cache](docs/remote.md#listes-et-défilement) has a 32 MiB memory budget.

**HTTPS.** Try the [weather starter](examples/weather/App.vue) for live requests over [verified TLS 1.2 and 1.3](docs/https.md). It can also use a local sample.

**Downloads.** The [downloads starter](docs/downloads.md) inspects HTTP metadata, checks the response length and can save a new copy to a selected writable test volume in UEFI. The preview can verify reception without writing to disk.

**Networking.** Start `vuefi network --demo` in one terminal. Create an `http-client` project, run `vuefi run --network nat` in the project and press **Send**. The [native fetch guide](docs/fetch.md) covers async handlers, cancellation, progress and JSON.

**USB Ethernet.** For systems with USB I/O and no firmware network driver, opt into [USB RNDIS](docs/network.md#adaptateur-usb-rndis) with `"preferredInterface": "usb"` or start with `vuefi new tether -t usb-network`. Press C for a local address and T for a manual HTTPS check. QEMU tests cover DHCP, DNS, HTTP, HTTPS and removal. Physical tethering remains unverified.

**Wi-Fi.** The [Wi-Fi starter](docs/wifi.md) uses the system's UEFI Wi-Fi 2 protocols. For Intel Wireless-AC 9560 with PCI ID `8086:A370`, subsystem `8086:0034` and revision `10`, try `vuefi new station --network intel9560`. The [experimental x64 driver](docs/intel9560.md) supports visible open and WPA2-Personal (CCMP) networks in tests with a simulated controller. The boot service driver still needs hardware validation.

**Set up Wi-Fi once.** Run `vuefi wifi` in your network project. The command records `network.driver` in `vuefi.config.json` and creates `.env` if needed. Set `WIFI_SSID` and `WIFI_PASSWORD`, then use `vuefi build`. The [Wi-Fi guide](docs/wifi.md) describes the driver options and how to switch targets.

**Keep private images and USB drives to yourself.** Anyone with access can read the Wi-Fi password in plain text. Both images use the project name. For `weather`, build `dist/private/weather.iso` for yourself or use `vuefi build --public` to create `dist/weather.iso` without credentials.

**Acer Predator PH317-52.** On this model with Insyde V1.26 and the Intel 9560, `vuefi wifi` can select `acer9560` automatically. With a valid profile on the boot volume, `dist/acer-app/private/weather.iso` exits boot services without confirmation and shows your component before radio startup. Wi-Fi connects in the background. `fetch` waits for the connection, including in `onMounted`. Without a usable profile, production starts offline. After handoff, F10 powers off. Use `vuefi build --dev` for manual Wi-Fi selection and F4 to change networks. The [standalone station](docs/acer9560.md) keeps its confirmation step and has obtained an IP address on the physical Acer. Background startup and HTTPS have been tested with a simulated radio in QEMU.

**USB mouse on the Acer.** Connected applications can use a directly attached [Logitech USB Laser Mouse](docs/acer9560.md#souris-usb-dans-lapplication) (`046d:c062`) after the ACPI handoff. Plug it in at startup or while the app runs. In a `--dev` build, press **F8** to check detection without disconnecting Wi-Fi. VueFI resets the USB controller at startup, even when no mouse is attached. Other USB devices on that controller are unavailable during the session.

**Storage.** Small clips are embedded by default. Larger ones stream from `dist/EFI`. The [large video guide](docs/large-video.md) covers automatic H.264 conversion, native MP4 playback and FAT32 splitting beyond 4 GiB. Try `vuefi new player -t large-video`. Use `vuefi build --media-storage embedded` to require a single binary per app, or `--media-storage external` to stream every clip. See [controls, events, refs and limits](docs/media.md).

**Sound.** Try the [audio-test starter](examples/audio-test/App.vue) to switch analog outputs, adjust master gain and test each channel. [Hardware reports](docs/devices.md) identify where a driver stopped. If an [Audio I/O revision 4 driver](docs/audio.md#si-le-firmware-fournit-déjà-une-sortie) is already present, VueFI can use its playback ports. The Intel HD Audio and AC97 drivers have been tested on emulated hardware in QEMU and VirtualBox. Try `npx vuefi run --audio hda`. Physical hardware remains unverified. Without a compatible output, video and input continue to work.

## Pick a starter

Run `npx vuefi new --list`, then `npx vuefi new my-app -t studio` with the name you want. Choose from [48 examples](docs/examples.md) and the [PC Kit](docs/pc-kit.md) collection. Templates that convert media require FFmpeg and ffprobe during development.

Use `vuefi devices` on Linux to inspect host controllers. Boot the [devices starter](docs/devices.md) to examine PCI IDs and audio driver status inside UEFI.

| Starter | Try this |
| --- | --- |
| [three](docs/three.md) | Inspect a 27-piece cube, an orrery and a local glTF model in Facet. |
| [studio](docs/studio.md) | Press **F1** to play. Drag the waveform, press **F2**, type a cue name and hit Enter. |
| [widgets](examples/widgets/App.vue) | Use **F1–F8** to tour the controls. On **F6**, reorder rows with **F10** while editing. |
| [forms](examples/forms/App.vue) | File a flight plan using [validation](docs/validation.md), [graphical pickers](docs/pickers.md) and a [modal dialog](docs/dialog.md). |
| [cinema](examples/cinema/App.vue) · [audio](examples/audio/App.vue) | Switch [WebVTT captions](docs/captions.md) with **C**, or try gapless loops, balance and channel meters. |
| [library](examples/library/App.vue) · [viewer](examples/viewer/App.vue) | Browse [mounted volumes](docs/files.md). Use **F7** in the library for an original MP4, **G** in the viewer for an animated GIF. |
| [sketch](examples/sketch/App.vue) · [lantern](examples/lantern/App.vue) | Paint with [Canvas 2D](docs/canvas.md) or pilot a boat to collect fireflies. |
| [orbits](examples/orbits/App.vue) · [motion](examples/motion/App.vue) | Explore [SVG paths](docs/svg.md), [MathML](docs/math.md) and [CSS keyframes and transitions](docs/motion.md). |
| [editor](examples/editor/App.vue) · [fieldbook](examples/fieldbook/App.vue) | [Select and paste styled text](docs/selection.md), drag a clip, or add a row through a scoped slot. |
| [setup](examples/setup/App.vue) · [pulse](examples/pulse/App.vue) | Change visual settings for this session or [measure rendering speed](docs/performance.md). |
| [departure](examples/departure/App.vue) · [testcard](docs/testcard.md) | Play an intro before launching a utility, or check a PC’s input and sound. |
| [minimal](examples/minimal/App.vue) | Start with a heading, field and button. Add your own CSS. |

Each starter defines its own appearance. The eight captures below come from native applications in OVMF.

| [Hello](examples/hello) | [Counter](examples/counter) | [Dashboard](examples/dashboard) | [Calculator](examples/calculator) |
|:---:|:---:|:---:|:---:|
| [![Hello](docs/images/hello.png)](examples/hello/App.vue) | [![Counter](docs/images/counter-click.png)](examples/counter/App.vue) | [![Dashboard](docs/images/dashboard.png)](examples/dashboard/App.vue) | [![Calculator](docs/images/calculator.png)](examples/calculator/App.vue) |
| [**Explorer**](examples/explorer) | [**Diagnostics**](examples/diagnostics) | [**Game**](examples/game) | [**Boot menu**](examples/boot) |
| [![Explorer](docs/images/explorer-file.png)](examples/explorer/App.vue) | [![Diagnostics](docs/images/diagnostics.png)](examples/diagnostics/App.vue) | [![Night Shift](docs/images/game.png)](examples/game/App.vue) | [![Launcher](docs/images/boot.png)](examples/boot/App.vue) |

## Boot the full collection

**Boot all [48 apps](docs/examples.md) together.** With FFmpeg and ffprobe installed, run `npm ci` and `npm run showcase` from a checkout. Boot `tools/showcase/dist/showcase.iso` in x64 UEFI mode. F1–F3 and F6–F9 switch pages, 1–8 launch an app, F4 opens Cue Studio, F5 opens Signal check and Esc returns to the menu. Try [Firefly ferry](examples/lantern/App.vue), [Frame monitor](examples/pulse/App.vue) and [Departures](examples/departure/App.vue) with its opening film and two EFI utilities.

![The VueFI application launcher running on OVMF](docs/images/showcase.png)

**Try eight examples without FFmpeg.** From a checkout, run `npm ci` and `npm run gallery -- --run` with QEMU and OVMF installed. The [gallery](tools/gallery/App.vue) is itself a VueFI application. Type 1–8 to launch an example, then press Esc to return. `npm run gallery` alone builds `tools/gallery/dist/gallery.iso` and its EFI files.

## Learn the framework

- [Component syntax](docs/syntax.md), [records, effects and dynamic views](docs/reactivity.md), [named frames](docs/navigation.md) and [local files](docs/links.md)
- [Style reference](docs/styles.md), [responsive dimensions](docs/responsive.md), [Flexbox](docs/flex.md), [grid](docs/grid.md), [text sizing](docs/sizing.md) and [controls over video](docs/position.md)
- [Keyboard and pointer events](docs/input.md), [custom fonts](docs/styles.md#polices-locales), [Unicode](docs/unicode.md) and [the full guide index](docs/README.md)

## Supported environment

Start with the [compatibility tables](docs/compatibility.md) for HTML, inputs, CSS, Vue directives, events, SVG, MathML and media. Each entry describes its native behavior, dependencies and limits. Try a [search field](docs/fields.md), [multiple selection](docs/choices.md), [calendar](docs/pickers.md), [confirmation dialog](docs/dialog.md) or [volume picker](docs/files.md) by pasting the example into `App.vue`.

- Local components, typed props, scoped slots, component models, scalar event payloads, refs, reactive records, typed arrays, computed expressions, effects, integer math, strings, events, conditions, loops, forms, images, tables, Canvas, SVG and software media playback.
- Firmware clock, graphics dimensions, available memory at startup, read-only browsing across [mounted volumes](docs/uefi.md#parcourir-le-volume), and launching a named EFI on the boot volume through firmware image services.
- x64 only, unsigned, GOP required. Tested with OVMF in virtual machines. Hardware results for the Wi-Fi station and USB mouse are specific to the [tested Acer configuration](docs/acer9560.md).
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

[VueFI MIT license](LICENSE) · [Optional GPL-2.0-only Intel 9560 driver and separate firmware terms](drivers/iwm9560/ORIGINS.md) · [Third-party notices](THIRD_PARTY.md) · Independent project, unaffiliated with Vue.js or the UEFI Forum.

**Make UEFI development fun again.**
