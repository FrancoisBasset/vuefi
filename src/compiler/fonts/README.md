# Monochrome symbols

VueFI uses these unmodified static WOFF files from Fontsource. A font is opened by the compiler only when a character needs a fallback. Only the rasterized masks used by the app go into the EFI. The [SIL Open Font License 1.1 and copyright notices](../../../THIRD_PARTY.md) ship with both the npm package and the executable.

| File         | Source in the package                                                                                                                                              | SHA-256                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| emoji.woff   | [@fontsource/noto-emoji 5.3.3](https://www.npmjs.com/package/@fontsource/noto-emoji/v/5.3.3) · files/noto-emoji-emoji-400-normal.woff                              | `61c7949ebb9d401f397826415e64525f60298bf2a9c469f9720aa17817877331` |
| symbols.woff | [@fontsource/noto-sans-symbols-2 5.3.1](https://www.npmjs.com/package/@fontsource/noto-sans-symbols-2/v/5.3.1) · files/noto-sans-symbols-2-symbols-400-normal.woff | `037f0debac96bfbae0376e70a419ddef2c0b17b12655396c89ac6d950ee2bca0` |
| math.woff    | Same package · files/noto-sans-symbols-2-math-400-normal.woff                                                                                                      | `540d58da6f5cb26baa0ceab20839b647d1f9ba54ef3dcf692ffb36a82c2c3059` |
| braille.woff | Same package · files/noto-sans-symbols-2-braille-400-normal.woff                                                                                                   | `6cd8557e6e6e8d27083438707a91b9c8af7c8baddd1b158c7af22ecc242e4f6a` |

For an update, use `npm pack --ignore-scripts` in a temporary directory, extract the listed members, compare the package licenses and update this table. Keeping four files avoids shipping every CSS file, weight and duplicate subset in the two source packages.
