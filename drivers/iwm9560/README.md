# Intel Wireless-AC 9560 for UEFI x64

Experimental boot service driver for Intel PCI 8086:A370, subsystem 8086:0034, revision 10. Only visible infrastructure networks with open access or WPA2-Personal and CCMP are eligible. No WPA3-only, enterprise or required management frame protection. Physical radio operation remains unverified.

Create a project with `vuefi new station --network intel9560` and run `vuefi build station`. Copy the complete dist/EFI directory to a private FAT32 test drive. The driver is loaded on demand, from the application's own boot volume. Booting an image requires firmware willing to run its unsigned EFI executables.

When startup reports `radio blocked`, check the hardware radio switch and airplane mode, then choose Scan. Update the application and driver together. INIT may read factory data with the switch closed. Calibration and runtime startup require a valid open switch. On a startup block the driver returns EFI_NO_MEDIA after releasing PCI and DMA resources. VueFI can then unload it and start a fresh copy for the next scan. The two hexadecimal fields show the startup stage and the value of CSR_GP_CNTRL.

To rebuild just the driver, extract EFI/IWMSRC.TGZ into an empty directory and run `node drivers/iwm9560/build.mjs` there with Node 20.19+ and clang and lld-link on PATH. The output is IWM9560.EFI. The build does not require the separate Intel microcode. The CLI normally supplies the compiler via Zig.

Use `vuefi new usb-lab -t pc-kit --network intel9560` for the diagnostic kit. Choose F2, then 4. Only Wi-Fi applications can load the companion driver. The hardware overview runs before that point.

See ORIGINS.md for licensing, attribution and firmware identification.
