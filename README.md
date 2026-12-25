<p align="center">
  <img src="docs/wordmark.svg" width="270" alt="VueFI">
</p>

<h1 align="center">Build UEFI apps with Vue-style components</h1>
<p align="center">
  <strong>Write App.vue. Boot BOOTX64.EFI.</strong><br>
  <a href="docs/guide.md">Démarrer en français</a> ·
  <a href="docs/syntax.md">Syntax</a> ·
  <a href="docs/examples.md">Examples</a> ·
  <a href="docs/uefi.md">Firmware</a> ·
  <a href="https://github.com/FrancoisBasset/vuefi/releases/tag/v0.1.0">Downloads</a> ·
  <a href="CONTRIBUTING.md">Contribute</a> ·
  <a href="https://github.com/FrancoisBasset/vuefi/actions/workflows/ci.yml">Builds &amp; tests</a>
</p>

![VueFI dashboard running in OVMF, with firmware time, memory and volume entries](docs/images/dashboard.png)

*The [dashboard](examples/dashboard/App.vue) running under QEMU with OVMF. Its clock, memory snapshot and file count come from the firmware.*

VueFI compiles a small, typed subset of Vue 3 single-file components to **standalone x86-64 UEFI applications**. It turns templates, state and handlers into native code, draws through the firmware's Graphics Output Protocol and handles keyboard and pointer input. Your EFI contains the UI, fonts and PNG assets. It needs no OS, browser, JavaScript engine or WebAssembly runtime.

## First boot

Use Node.js 20.19 or newer with npm and Git. VueFI has been tested on Linux x64 with Node 20 and 24. The compiler arrives as an npm dependency. Allow roughly 420 MiB for the installed tools. QEMU and OVMF are optional for development.

```sh
mkdir vuefi-lab
cd vuefi-lab
npm init -y
npm install FrancoisBasset/vuefi#v0.1.0
npx vuefi new my-first-app --template counter
cd my-first-app
npx vuefi dev
```

Without Git, download [vuefi-0.1.0.tgz](https://github.com/FrancoisBasset/vuefi/releases/download/v0.1.0/vuefi-0.1.0.tgz) into `vuefi-lab` and use `npm install ./vuefi-0.1.0.tgz` for the install step. VueFI is distributed through GitHub Releases. The bare command `npm install vuefi` would look for a separate npm registry package.

Open the URL printed in your terminal. Press **Enter**, then change the color in `App.vue` and save. Compatible edits keep your counter. Stop the server with Ctrl+C, or open a second terminal in the app directory.

```sh
npx vuefi build
npx vuefi run
```

`build` writes **`dist/EFI/BOOT/BOOTX64.EFI`**. `run` rebuilds and boots the directory read-only in a networkless QEMU VM. It needs `qemu-system-x86_64` and x64 OVMF. On Ubuntu, install them with `sudo apt install qemu-system-x86 ovmf`. See the [firmware guide](docs/uefi.md) for other paths, the signed-boot limitation and safe testing.

Generated projects pin the GitHub release archive matching the CLI version that created them. If you move a project out of the parent directory, run `npm install` inside the project to restore its own tools.

## Your whole app

Replace `App.vue` with this component.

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

<style>
main {
  background: #101520;
  color: white;
  padding: 24px;
  gap: 18px;
  align-items: center;
  justify-content: center;
}
button { background: #66efbc; border-radius: 12px; padding: 12px 20px; }
</style>
```

## CLI

| Command | What it does |
| --- | --- |
| `vuefi new [name] [-t template] [-y]` | Ask for a name and a starter, or use explicit choices. |
| `vuefi dev [dir] [--port 5173]` | Watch components and PNGs. Preview the shared C renderer compiled to WebAssembly on localhost. |
| `vuefi check [dir]` | Check syntax, types, assets and companion apps without linking. |
| `vuefi build [dir]` | Compile the app and check its PE header, imports and relocations. |
| `vuefi run [dir]` | Boot the real EFI under QEMU and OVMF. |
| `vuefi doctor` | Check Node, compiler and optional emulation tools. |
| `vuefi help` | List commands, options and examples. |

Tab or the arrows move focus. Enter or Space activates a button. Esc returns to the caller. A Simple Pointer interface or the emulated USB mouse enables clicks. The preview simulates firmware data and never boots another program.

## Pick a starter

| [Hello](examples/hello) | [Counter](examples/counter) | [Dashboard](examples/dashboard) | [Calculator](examples/calculator) |
|:---:|:---:|:---:|:---:|
| [![Hello](docs/images/hello.png)](examples/hello/App.vue) | [![Counter](docs/images/counter-click.png)](examples/counter/App.vue) | [![Dashboard](docs/images/dashboard.png)](examples/dashboard/App.vue) | [![Calculator](docs/images/calculator.png)](examples/calculator/App.vue) |
| [**Explorer**](examples/explorer) | [**Diagnostics**](examples/diagnostics) | [**Game**](examples/game) | [**Boot menu**](examples/boot) |
| [![Explorer](docs/images/explorer-file.png)](examples/explorer/App.vue) | [![Diagnostics](docs/images/diagnostics.png)](examples/diagnostics/App.vue) | [![Night Shift](docs/images/game.png)](examples/game/App.vue) | [![Launcher](docs/images/boot.png)](examples/boot/App.vue) |

All eight images are firmware captures. Try `npx vuefi new arcade -t game` or `npx vuefi new launcher -t boot`. The launcher includes two separately compiled child applications.

**Try them all in a single boot.** Download the [prebuilt gallery for x64](https://github.com/FrancoisBasset/vuefi/releases/download/v0.1.0/vuefi-gallery-x64.zip), extract the whole archive and follow `README.txt`. From a checkout, run `npm ci` and `npm run gallery -- --run` with QEMU and OVMF installed. The [gallery](tools/gallery/App.vue) is itself a VueFI application. Type 1–8 to launch an example, then press Esc to return. `npm run gallery` alone builds the complete volume in `tools/gallery/dist`.

## Scope of 0.1

- Local components, typed props, payload-free emits, refs, computed expressions, integer math, strings, events, conditions, loops, inputs, PNGs and a small flex-style layout engine.
- Firmware clock, graphics dimensions, available memory at startup, read-only directory listing on the app volume and launching a named EFI through firmware image services.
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

The firmware tests compile all starters, boot them without a guest OS, send keyboard and mouse events, inspect screen pixels and exercise both child images. Read [how it works](docs/architecture.md) or [start contributing](CONTRIBUTING.md).

[MIT](LICENSE) · [Third-party notices](THIRD_PARTY.md) · Independent project, unaffiliated with Vue.js or the UEFI Forum.

**Make UEFI development fun again.**
