# Third-party notices

VueFI rasterizes glyphs from [Inter](https://github.com/rsms/inter), [Noto Emoji](https://github.com/googlefonts/noto-emoji) and [Noto Sans Symbols 2](https://github.com/notofonts/symbols) at build time.
The resulting glyph data is distributed under the SIL Open Font License 1.1.
Each VueFI application includes the VueFI and font license texts in its read-only
`.vuefi` section. Read them with `strings BOOTX64.EFI` or any PE section viewer.

The host uses Vue's template parser, Babel's JavaScript parser, PostCSS, Tailwind CSS,
opentype.js, pngjs and a Zig toolchain distributed by zigc. These packages
run on the development machine. Their respective licenses are supplied
in the installed packages. VueFI is an independent project.

## Application modules and 3D

The [module compiler](docs/modules.md) and [software renderer](docs/three.md)
are part of VueFI. The Three, date, validation, color, class, ID and event
adapters implement selected operations directly. The packages in
`devDependencies` are used for tests and reference comparisons. Facet and
its crystal model are original examples. No CDN cache is shipped in this package.

Applications can also compile third-party sources. Check the licenses of
the modules and assets you include and retain the required notices when
distributing your own EFI and ISO files.

## Optional Intel Wireless-AC 9560 boot driver

The package includes the source of a separate GPL-2.0-only boot service driver,
[its license](drivers/iwm9560/COPYING) and [origins](drivers/iwm9560/ORIGINS.md).
The port uses parts of psmedley/iwlwifi, OpenBSD iwm and the BSD-licensed
wpa_supplicant 2.12.2. The [Intel microcode](drivers/iwm9560/firmware/LICENCE.iwlwifi_firmware)
is distributed unmodified under its own terms. All of these files are optional
at application build time. An Intel-enabled build puts the independent
`IWM9560.EFI` image and the microcode `IWM9.UC` on the boot volume.
Keep `INTEL.TXT`, `IWMINFO.TXT` and the complete corresponding source
`IWMSRC.TGZ` with that volume. The [standalone build instructions](drivers/iwm9560/README.md)
are also included in the archive. No driver object is linked into a generated Vue component.

The optional Acer PH317-52 station is a separate GPL-2.0-only EFI application.
It links the Intel driver with a freestanding adapter, VueFI handoff code and
lwIP. The station's source archive includes these sources and an Inter atlas.
See the [station guide](docs/acer9560.md) and its bundled notices.

## Inter, Noto Emoji and Noto Sans Symbols 2

```text
Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter) Inter-Italic[opsz,wght].ttf: Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)

Noto Emoji, Copyright 2013 Google LLC
Noto Sans Symbols 2, Copyright 2022 The Noto Project Authors (https://github.com/notofonts/symbols)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.

```

## lwIP

UEFI programs that use networking link the Ethernet and TCP/IP modules of
[lwIP 2.2.1](https://github.com/lwip-tcpip/lwip/tree/STABLE-2_2_1_RELEASE)
under its [BSD license](runtime/vendor/lwip/COPYING). The notice is also
included in the native application's `.vuefi` section.

## Mbed TLS and TF-PSA-Crypto

The HTTPS client uses selected unmodified files from
[Mbed TLS 4.1.2](https://github.com/Mbed-TLS/mbedtls/releases/tag/mbedtls-4.1.2)
and its bundled TF-PSA-Crypto source, under Apache-2.0. The archive is
`mbedtls-4.1.2.tar.bz2`, SHA-256
`392215e5e4846df04e2f4c4516079303bd73edde837d8f3e68fb4d4d7ddf0126`.
See [Mbed TLS license](runtime/vendor/mbedtls/LICENSE) and
[TF-PSA-Crypto license](runtime/vendor/mbedtls/tf-psa-crypto/LICENSE).
Both files are included in the EFI notice section when linked.
The port configuration and source manifest live in `runtime/net/tls`.
By default the build uses Node.js's [bundled Mozilla root certificates](https://nodejs.org/api/tls.html#tlsrootcertificates).
The weather starter optionally displays [Open-Meteo](https://open-meteo.com/)
data under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
