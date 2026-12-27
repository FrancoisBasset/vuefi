// The same names must survive the FAT, Joliet and plain ISO views of an
// image. Check them once here so adding a decoder cannot lose its suffix.
export const attachmentName =
  /^[A-Z0-9_]{1,25}\.(WAV|MP3|AAC|M4A|MP4|M4V|MOV|OGG|OGA|BMP|PNG|JPE?G|GIF|VFM|AVI)$/
