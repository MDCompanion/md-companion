# Install and update MD Companion

[Downloads](https://github.com/MDCompanion/md-companion/releases) · Supply your own games and BIOS files.

## Platforms

- **Android (11+, 64-bit ARM):** Open the APK (allow sideloading if prompted), pick your ROM/disc folders via **Add games**, and leave files in place.
- **Windows (x64):** Extract to a new, writable folder and run `MDCompanion-0.72.exe` (unsigned; Windows may warn). Needs OpenGL ES 3.0 or OpenGL 4.3 compatibility profile. Put games in `MD Companion data/roms` (created on first run).
- **Anbernic RG DS / RG DS Plus (BananaOS, experimental; untested on hardware):** Close and back up `roms/ports/MDCompanion` before updating. Extract to `roms/ports` and launch **Ports → MD Companion**. Put carts in `roms/megadrive`, discs in `roms/megacd`, and BIOS in `bios` on the app’s card. **Export saves** writes to `roms/ports/MDCompanion` (no sync; keep an off-card copy).
- **Linux x64:** Use [0.71](https://github.com/MDCompanion/md-companion/releases/tag/v0.71) ([instructions](https://github.com/MDCompanion/md-companion/blob/v0.71/docs/INSTALL.md#experimental-linux-builds)). Keep older desktop `Settings` folders private—they can include full local paths.

## Games, Sega CD and saves

- Most cartridge ZIP/7z files work compressed. Unpack multi-ROM archives to choose an edition.
- **Sega CD:** Keep `.cue` and track files together (loose or one ZIP per disc; no CHD or standalone ISO). Use an unzipped 128 KB `.bin` BIOS for the disc’s region. On Android and Windows, put it in your ROM folder or select its folder via **Add games → BIOS folder**.
- Use the same game and BIOS for states. Some need the original app version. Editions can share saves. Back up before switching.

## Updating and backups

- **Android:** Choose **Export saves** under **Menu → Saves** (0.72) or **Export or import saves** (0.70/0.71). Export to a new `.json` file and check it succeeded. Open the APK and tap **Update**. **Stop if asked to uninstall.** Uninstalling deletes app saves. Selecting a backup starts import and can overwrite older saves. From 0.72, **Menu → Check for updates** contacts GitHub on request. GitHub sees your IP. You choose whether to download. Android asks before installing.
- **Android caveats:** From 0.70, let migration finish. Open your preferred edition first. If progress looks wrong, stop before saving. On 0.71, keep *Monster World IV* to one edition (sync can overwrite the Japanese save). Update all devices and finish syncing before switching. Offline play can favour an older autosave.
- **Windows:** Close the old app and back up its folder. On first launch, 0.72 offers to copy nearby saves. Otherwise, use **Saves → Copy saves from the older app**. Keep the original until you’ve checked your progress.
