# Install and update MD Companion

Download MD Companion from [Releases](https://github.com/MDCompanion/md-companion/releases). Bring your own Mega Drive or Genesis ROMs or Sega CD disc images. No games or BIOS files are included.

**Already on 0.70 or 0.71?** See [Android updates](#update-or-move-to-another-device) or [BananaOS](#bananaos). On Windows, see [Desktop saves](#desktop-saves).

## First install

- **Android 11 or later, 64-bit ARM** — Open the APK on your device. Allow installs from your browser or file manager if asked.
- **Windows x64** — Extract the whole ZIP into a permanent folder you can write to, then open `MDCompanion-0.72.exe`. The app is unsigned, so Windows may warn you. Your graphics driver needs OpenGL ES 3.0 or OpenGL 4.3 with the compatibility profile.
- **Anbernic RG DS or RG DS Plus** — Follow the [BananaOS instructions](#bananaos).

## Add your games

**Android** — Open **Add games → Choose a ROM folder** and allow access. Choose **Add games**, tick the files you want and select **Add selected**. After the first import, choose **Go to game list**. Leave the files in place.

For games elsewhere, use **Add games → Add another ROM folder**. After adding them, choose **Back**. **All** shows cartridges and discs together. Choose **Sega CD** to see just your discs.

**Windows** — Open the app once to create `MD Companion data` beside the program. Put your games in the `roms` folder inside it. Reopen the app to read them.

Most cartridge ZIP and 7z files can stay compressed. Android chooses automatically if an archive holds several ROMs. To use a particular edition, unpack just that ROM and add it instead of the archive.

**Changing editions?** Different copies can share in-game saves and slots. Back up first. Load save states with the same ROM. A different region or revision can freeze the game. Some states need the app version that created them.

**Flashing warning.** Use **Original** in Stage 1 of *Golden Axe II* and *Golden Axe III*. A player also reported flashing in Emerald Hill 1 of *Sonic the Hedgehog 2* with **Fill** in 0.71. **Original** helped.

### BananaOS

This build is experimental. I haven’t tested 0.72 on an RG DS or RG DS Plus.

If you’re updating, close MD Companion and copy the entire `roms/ports/MDCompanion` folder somewhere safe first. Extract the BananaOS ZIP into `roms/ports`. On the handheld, open **Ports → MD Companion**.

Put cartridges in `roms/megadrive` and discs in `roms/megacd` on either card. Put the matching BIOS in `bios` on the card with MD Companion. Open **Add games** to add each disc once or choose other folders. Use the D-pad and A to open a folder, B to go back, or tap the lower screen.

**Export saves** writes a backup to `roms/ports/MDCompanion`. Keep a second copy off the card. Folder sync is unavailable on BananaOS.

### Sega CD

Keep the `.cue` and all its tracks together, loose or in one ZIP per disc. Restore any missing track using the filename in the `.cue`. CHD and standalone ISO files won’t open.

Use your own unzipped 128 KB BIOS (`.bin`) for the disc’s region. On Android and Windows, put it in your ROM folder or select **Choose BIOS folder** when prompted. To choose again, open **Add games → BIOS folder**. On BananaOS, use the [card folders above](#bananaos).

Keep using the same disc and BIOS. If your newest state needs a missing BIOS, restore it before playing on. New autosaves can replace older ones. After a disc read error, autosaves and the Exit state stop until you reopen or reset the game. You can still save to a slot.

## Update or move to another device

**Android** — Save your game and [back up your saves](#export-your-saves). From 0.70 or 0.71, download the 0.72 APK yourself, open it and choose **Update**.

**If Android asks you to uninstall, stop.** Uninstalling or clearing app storage deletes the saves stored in the app. A normal update from 0.71 uses your files where they are. No manual import is needed.

**Coming straight from 0.70?** Allow time for the first launch to copy your saves, game list and settings. Check custom options for games 0.70 didn’t recognise. If you played two editions separately, open the one you want to keep playing first. If both now count as one game, they can share an in-game save without asking. Older progress may no longer appear, even though the original files remain. Autosaves stored under the ROM’s checksum can stay separate. If progress looks wrong, stop before saving again.

**Monster World IV on Android 0.71** — Stick to the same edition on every device. Sync can replace the Japanese in-game save with the English one without asking. If switching editions gives a damaged-save warning, return to the game list. **Start a new game** can put the earlier save out of reach.

**Shared saves on Android** — Update both devices and let sync finish before switching. If you play on both while offline, an older autosave can take priority when they sync. Keep a separate backup outside the synced folder.

### Later Android updates

From 0.72 onwards you can still download the APK yourself or choose **Menu → Check for updates** from the game list. If a newer version is offered, choose **Download** or **Not now**.

If you see **Allow app installs**, choose **Open Android settings**, allow installs from MD Companion and return to download. If the app closes, reopen it and check again. Android asks separately whether to install the update.

Internet access (`INTERNET`) lets the app contact GitHub when you check or download. GitHub sees your IP address. Permission to request installation (`REQUEST_INSTALL_PACKAGES`) lets the app open Android’s installer. There are no automatic checks or installs.

### Desktop saves

Back up your `MD Companion data` folder first. On first launch, the Windows app looks for an older installation nearby and asks whether to copy its saves. Close the older app before you copy. To choose the folder yourself, open **Saves** and choose **Copy saves from the older app**. The older folder stays as it is. Keep it until you’ve checked your progress.

### Export your saves

**Android** — Save your game first. From the game list’s **Menu**, choose **Saves → Export saves**. In 0.71, **Saves** is called **Export or import saves**. In 0.70, scroll below **Add games** to **Export or import saves**. Use a new filename each time. Keep the app open until you see the result.

If the export fails or the backup is incomplete, don’t rely on it, even if you see a save count. If asked to replace a file with an incomplete backup, choose **Keep existing file** (**Keep the file there** on 0.71).

The `.json` file includes saves, save states, settings and explored maps. Keep it outside the app. If you’re moving devices, copy it across and bring your game files separately.

### Restore a backup

**Android 0.72** — Open **Saves** from the game list’s **Menu**, or **Import saves** on **Add games**. Choose **Import saves** on the next screen.

**Selecting the file starts the import.** Older saves can be replaced without asking. **Replace newer saves?** appears only if a local save may be newer. **Keep newer saves** still imports the other saves and settings.

[Add your games](#add-your-games) if needed. Check that you can resume before giving up the original copy.

## Experimental Linux builds

The earlier Linux x64 desktop build is available with [0.71](https://github.com/MDCompanion/md-companion/releases/tag/v0.71). Follow the [0.71 installation instructions](https://github.com/MDCompanion/md-companion/blob/v0.71/docs/INSTALL.md#experimental-linux-builds). Keep the older desktop app’s `Settings` folder private. It can contain the full path to the app on your computer.
