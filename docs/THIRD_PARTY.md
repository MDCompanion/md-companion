# Third-party code

You supply your own ROMs, disc images and Sega CD BIOS. MD Companion reads the games’ own code and tables, for example to find where Starflight checks whether a sprite is on screen or to show what a character learns at each level in Phantasy Star IV.

## Android, Windows and BananaOS (0.72)

From the game list, open **Menu → About → Licences** to read the notices and licence texts in the app. They’re also in [NOTICES.txt](../native/NOTICES.txt) and the [licences folder](../native/licences/).

- **ZIP and 7z.** MD Companion reads the ZIP directory itself. It uses `miniz_oxide` to unpack Deflate data, `sevenz-rust2` with `lzma-rust2` for 7z archives and `crc32fast` to check the extracted files.
- **Menus and panels.** Taffy lays out the pages. The app draws text with `ab_glyph`.
- **Noto Sans Regular and Bold 1.04.** Copyright 2012 Google Inc. All Rights Reserved. Both fonts are licensed under the Apache License, Version 2.0.
- **`notosans` 0.1.0.** This Rust crate supplies the font files. The [licences folder](../native/licences/) includes a separate entry for the crate and the licence texts distributed with it.
- **Other libraries.** The app uses Serde and `serde_json` for data such as settings, `png` for pictures and `sha1` to identify ROMs. The notices also cover the Rust standard library and, on Android, the Android Open Source Project’s startup code.
- **Windows.** The native app uses OpenGL for graphics, XInput for controllers and WinMM for sound. The ZIP includes `LICENSE.txt`, `NOTICES.txt` and `THIRD-PARTY.txt`. See `DEPENDENCIES.txt` for the Windows libraries the program uses.

### BananaOS

The Linux handheld program includes startup files from the GNU C Library and GCC. The ZIP includes the licence and notices.

## Console core

[Genesis Plus GX](https://github.com/ekeeke/Genesis-Plus-GX), running in BizHawk, served as a reference for MD Companion. Some sound, timing, video and cartridge behaviour follows Genesis Plus GX. Neither program is bundled with MD Companion.

Before the first public release, parts of the TypeScript core were rewritten from hardware documentation. The video ports, write queue, DMA and status, controller ports and pads, and serial EEPROM had followed Genesis Plus GX. So had the timing of 68000 interrupts, startup, memory refresh, Z80 bus requests and status reads. The 68000 divide timing had followed Jorge Cwik’s `div68kCycleAccurate.c`. The rewrite covered those parts only.

The sound code was only partly revised. As noted in the [0.70 credits](https://github.com/MDCompanion/md-companion/blob/6591e094af0ca29cb71194b41bcda33407f8e6f5/docs/THIRD_PARTY.md#L39), the way `sound.ts` calculates how long the 68000 waits when the Z80 uses its bus matches an earlier implementation in Genesis Plus GX. The native core in 0.71 and 0.72 keeps that calculation in [sound.rs](../native/engine/src/sound.rs).

### 68000 BCD instructions

The arithmetic and undocumented flag handling for `NBCD`, `ABCD` and `SBCD` in [m68k.rs](../native/engine/src/m68k.rs) and the earlier TypeScript core follow Karl Stenerud’s [Musashi](https://github.com/kstenerud/Musashi) (`m68k_in.c`), under the MIT licence.

```text
Copyright (c) 1998-2001 Karl Stenerud

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies
of the Software, and to permit persons to whom the Software is furnished to do
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Public references for game addresses

These public projects helped locate addresses and data layouts in the games. Their files are not part
of this repository.

- Aerobiz Supersonic: `matiaszanolli/aerobiz-disasm`
- Beyond Oasis: `tylerphotos/beyondoasis-disasm`
- Crusader of Centy: `OriginalSwayze/crusader-of-centy-recomp` (MIT licence, copyright (c) 2026
  OriginalSwayze). Its `widescreen.c` was consulted for address structure; the wide view here reads the
  map with this project's own renderer.
- Ecco the Dolphin: `JohnnyLdeAlba/ecco-lib`; The Tides of Time:
  `Cokie1/Ecco-The-Dolphin-Tides-Of-Time-Dissasembly-.IDB`
- Gauntlet IV: `ReeseKaine/gauntlet4-decomp`
- Herzog Zwei: `BaNavyBlue/hz-engine`
- Kid Chameleon: `sonicretro/kid-chameleon-disasm`
- Landstalker: `LandstalkerCentral/LSUSDISASM`, `lordmir/landstalker_disasm`, `lordmir/landstalker_editor`
- Might and Magic II: `Vairn/MM2`
- Might and Magic III: `retro-ware/mm3-decomp`, a decompilation of the PC game (no licence given when it was read in December 2026).
- Phantasy Star II, III and IV: `jon13doe/SEGA_ps2_disasm`, `brecert/ps3disasm`, `squidfeatures/ps4disasm`
- QuackShot and Castle of Illusion: `Darhkfox/MickeyAndDonaldCollection`
- Rings of Power: `Dayset/RoPSegaMD16`
- Shadowrun: okcmallrat's `Shadowrealm` notes on maps and sprites
- Shining in the Darkness, Shining Force and Shining Force II: `ShiningForceCentral/SITDDISASM`,
  `SF1DISASM` and `SF2DISASM`
- Sonic the Hedgehog, Sonic 2, Sonic 3 & Knuckles: `sonicretro/s1disasm`, `s2disasm`, `skdisasm`
- Sword of Vermilion: `RAMPKORV/sword-of-vermilion-disassembly`
- ToeJam & Earl: `mooki000/toejam-earl-decomp`
- Wonder Boy in Monster World: `matthewkris/wbmw-decomp`, `RAMPKORV/wonderboy-in-monster-world-disassembly`
- X-Men 2: Clone Wars: `crabsmack/xmen2disasm`
- BattleTech: RetroAchievements' code notes by siouxerskate

## Build tools in the repository

- **Gradle wrapper** (`native/android/gradle/wrapper/gradle-wrapper.jar`, `native/android/gradlew`,
  `native/android/gradlew.bat`): from the Gradle project, under the Apache License, version 2.0. The
  licence text is inside the jar (`META-INF/LICENSE`) and the scripts carry its notice. At build time
  it fetches the Gradle version named in `native/android/gradle/wrapper/gradle-wrapper.properties`.
  Nothing of it goes into the app.

## Windows and desktop Linux (0.71)

The 0.71 desktop apps use Electron (MIT licence). Both downloads include `LICENSE.electron.txt` and `LICENSES.chromium.html`. On Windows these are in the `App` folder. The 0.70 desktop distribution includes Electron’s `LICENSE` and Chromium’s `LICENSES.chromium.html`.

The TypeScript version reads ZIP files using PKWARE’s APPNOTE specification and the platform’s Deflate decoder. Its 7z reader follows the documentation and reference decoder in Igor Pavlov’s [public-domain LZMA SDK](https://www.7-zip.org/sdk.html). The archive tests use small files made with 7-Zip from invented data.

## Music in the 0.72 trailer

“Can’t Go Home Again” by Safety Stoat Studios, from [Free VGMs](https://safetystoatstudios.itch.io/free-vgms) on itch.io.

## Music in the 0.70 trailer

“Auld Jack” by Safety Stoat Studios, from [Free VGMs](https://safetystoatstudios.itch.io/free-vgms) on itch.io.
