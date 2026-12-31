# Intel Wireless-AC 9560 for UEFI x64

## Standalone ACPI station for the Acer Predator PH317-52

Use `vuefi network --acer9560` for direct boot or `vuefi new station --network acer9560` for a Vue launcher. The standalone image targets the PH317-52 with Insyde V1.26 and the PCI function below. It checks the firmware tables, the hardware identity and the DMA reservation before handoff. The user must confirm before the application ends UEFI boot services. It then checks ACPI mode and the actual radio input. A single conditional ACPI_ENABLE request follows the procedure measured on this PC. The boot service driver described below never issues that command.

The station uses direct PCI access and an identity-mapped DMA arena only when the matching VT-d unit reports no active translation or protected-memory region. It does not reprogram VT-d. F2 starts an interactive survey. F3 takes a visible SSID and an optional passphrase before handoff, F5 reads the profile from the boot volume. Run `vuefi wifi`, fill in `.env` and rebuild to include it in `private/<project>.iso`. Keep that image private. It contains the password in plain text. Use `--public` for an image without credentials. Only the built-in AT keyboard is supported after handoff. F4 disconnects and scans again. F10 or five minutes without keyboard input requests shutdown. The standalone station keeps its connection until shutdown.

## Vue application after ACPI

From a project that uses `fetch`, `useNetwork()` or a remote image, run `vuefi wifi` on the target laptop. This records `network.driver` as `acer9560` in the project. Set the profile in `.env`, then run `vuefi build` and boot `dist/acer-app/private/<project>.iso`. Keep the complete `dist/acer-app/EFI` tree together. The parent, `BOOT/BOOTX64.EFI`, loads the station `VNET9560.EFI` from the same volume. They negotiate a versioned interface on the parent handle before any handoff. The station stays in control of ACPI, PCI access, Wi-Fi, lwIP and shutdown. With a valid boot profile it mounts the component immediately after handoff. Session ABI 4 alternates application frames, keyboard and mouse input with station work. A manual selection opens the component once an address is available. The parent uses a reserved heap, the linear framebuffer, keyboard events and transport callbacks. HTTP, TLS and image decoding execute in the parent. There is no second DHCP negotiation.

The connected application has experimental support for one directly attached Logitech USB Laser Mouse (046d:c062, boot protocol) on the integrated Intel xHCI controller (8086:a36d). Connect it before boot or while the app runs. The firmware device path, if present, only determines the first port to try. The station monitors all USB 2 root ports advertised by the controller, including the USB 2 side of USB 3 sockets. It verifies the speed, identity and HID descriptors before configuring a device. Unplugging cancels the current press and retires the device slot. Plugging into the same or another socket starts detection automatically. No hubs, wheel, I²C touchpad or USB keyboard support.

After handoff, the station requests ownership and resets the host controller once, even if the mouse is initially absent. The boot volume and other USB devices are unavailable during this session. A separate 288 KiB DMA reservation is checked against the final memory map and reserved regions. It includes up to 64 scratchpad pages. The PH317-52 reported HCSPARAMS2 0x14200054 (34 pages). The scratchpad pointer array, event ring segment table and device context base address array have separate aligned regions. See [xHCI 1.2b §§4.20 and 5.3.4](https://cdrdv2-public.intel.com/625472/625472_xHCI_Rev1_2b.pdf#page=349).

F8 opens or closes the mouse diagnostic without interrupting network requests. F4 disconnects and opens the keyboard-only network picker. A user confirmed mouse operation on the PH317-52 after the stage 16 memory fix. Automated tests cover hotplug on all four virtual QEMU sockets. Individual physical sockets still need verification.

When launched by the connected application, the station reads `EFI/WIFI.CFG` from its boot volume before leaving boot services. A valid visible open or WPA2 profile starts the ACPI handoff without confirmation. With no compatible profile it offers the manual menu. The station observes a 10 ms baseline and proceeds after 100 ms of stable ACPI and radio permission, allowing up to 3 s for a slow response. HTTP requests wait for an address without spending their HTTP timeout. Switching networks cancels pending requests. The standalone station and launcher keep their confirmation step.

To rebuild the station from **application** media, extract `EFI/IWMSRC.TGZ` in an empty directory and run `node drivers/iwm9560/build.mjs --acer-app` with Node 20.19+, Clang and lld-link. Keep the resulting `VNET9560.EFI` beside `IWM9.UC`. The user component and any private credentials are outside the station archive. Rebuild the parent from the original application project using the same VueFI version.

## Hardware checks and rebuilding the standalone station

Both backends walk PCI capabilities without modifying their headers. A [configuration dump for A370/0034 revision 10](https://forum.manjaro.org/t/wifi-5-4-80-2-no-wifi-interface-intel-wireless-ac-9560/42622) places PCI Express at 0x40 with NEXT at 0x41 pointing to MSI-X at 0x80. The station previously tried to clear 0x41 as a retry timeout and required it to read back as zero. The test controller reproduces this layout with MSI and MSI-X disabled at entry. The station checks PCI_COMMAND before and after enabling bus mastering and records both readbacks for the error screen.

The standalone PCI 2 station obtained an IP address on a physical PH317-52 after the ACPI transition. This result is specific to the machine and BIOS above. The station does not test Internet access. The controller model also exercises open networks, WPA2-Personal and DHCP.

To rebuild from the **station** media, extract `EFI/IWMSRC.TGZ` into an empty directory. With Node 20.19+, Clang and lld-link on PATH, run `node drivers/iwm9560/build.mjs --acer9560`. Use the resulting `ACER9560.EFI` as `EFI/BOOT/BOOTX64.EFI` for direct boot or as `EFI/ACER9560.EFI` beside a launcher. Retain the separate Intel microcode, notices and corresponding source. The build uses the generated Inter atlas supplied in the archive.

## Boot service driver

Experimental boot service driver for Intel PCI 8086:A370, subsystem 8086:0034, revision 10. Only visible infrastructure networks with open access or WPA2-Personal and CCMP are eligible. No WPA3-only, enterprise or required management frame protection. Physical radio operation remains unverified.

Create a project with `vuefi new station --network intel9560` and run `vuefi build station`. Copy the complete dist/EFI directory to a private FAT32 test drive. The driver is loaded on demand, from the application's own boot volume. Booting an image requires firmware willing to run its unsigned EFI executables.

The 9560 requests PCI ownership and signals OS_ALIVE three times before the first MAC reset. The first request precedes the early MAC access, the [second follows RF identification](https://github.com/gregkh/linux/blob/v7.3.10/drivers/net/wireless/intel/iwlwifi/pcie/gen1_2/trans.c#L4365-L4368) and the [third starts hardware initialization](https://github.com/gregkh/linux/blob/v7.3.10/drivers/net/wireless/intel/iwlwifi/pcie/gen1_2/trans.c#L1785-L1805). UEFI checks every request and stops on failure. Ownership and permission to use the radio are separate signals.

INIT may read factory data under RF-kill. At stage 13 the driver has stopped the probe, rearmed the hardware switch and waited for up to three seconds. If the switch opens, stage 14 starts a fresh INIT with the same validated factory data. Calibration and runtime startup require a valid open switch. A sustained block returns EFI_NO_MEDIA after releasing PCI and DMA resources. Scan starts a fresh attempt. The boot service driver never writes to the EC, requests ACPI mode or overrides a radio block.

For a scan from TPL_APPLICATION, only the stopped-phase sleep restores the caller's priority so TPL_CALLBACK notifications can run. The scan reserves the driver until activation returns. Other clients cannot submit another operation, replace credentials or unload the image during that window. A caller at TPL_CALLBACK keeps its priority. The simulated controller tests exercise both cases. Whether a platform notification can release RF-kill on a particular PC is unknown.

The PCI startup order follows [Linux 7.3.10, gen1/2 transport](https://github.com/gregkh/linux/blob/v7.3.10/drivers/net/wireless/intel/iwlwifi/pcie/gen1_2/trans.c). The driver reacquires PCI ownership after reset, reports OS_ALIVE before APM and preserves the 9560 revision and platform link policy. Like [Linux MVM](https://github.com/gregkh/linux/blob/v7.3.10/drivers/net/wireless/intel/iwlwifi/mvm/fw.c) it restricts antenna chains to the common firmware and factory masks. UEFI polls the radio input between the two INIT images. No OS, persistent service or platform-specific driver is loaded.

To rebuild just the driver, extract EFI/IWMSRC.TGZ into an empty directory and run `node drivers/iwm9560/build.mjs` there with Node 20.19+ and clang and lld-link on PATH. The output is IWM9560.EFI. The build does not require the separate Intel microcode. The CLI normally supplies the compiler via Zig.

Use `vuefi new usb-lab -t pc-kit --network intel9560` for the diagnostic kit. Choose F2, then 4. Only Wi-Fi applications can load the companion driver. The hardware overview runs before that point.

See ORIGINS.md for licensing, attribution and firmware identification.
