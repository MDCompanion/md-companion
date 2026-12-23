# Third-party code

Players supply their own ROMs. Some modules match short sequences of instruction bytes in the
player's ROM to locate code or tables, such as the sprite bounds check in Starflight and the
level table in Phantasy Star IV.

## Archives (ROMs in .zip and .7z)

- **No third-party code is bundled for archives,** and no package is added for them.
- **ZIP** is read by our own code, `packages/archive/zip.ts`, written for this project from the
  public description of the format (PKWARE's APPNOTE.TXT): the end-of-central-directory record and
  its ZIP64 form, the central directory, the local headers, the Stored and Deflate methods and the
  CRC-32 check.
- **Deflate** (the packing inside nearly every ZIP) is the platform's own: in the browser, the
  Android web view and the PC program, the built-in `DecompressionStream("deflate-raw")`; in the
  Node server, Node's built-in `node:zlib` (`inflateRawSync`).
- **7z:** our own decoder, `packages/archive/sevenzip.ts`, written for this project from the LZMA SDK's documents and reference decoder (`7zFormat.txt`, the LZMA specification, `LzmaDec.c`, `Lzma2Dec.c`, `Bra86.c`, `Delta.c`), which their author has placed in the public domain (7-zip.org/sdk.html). No file of the SDK or of 7-Zip (whose own program is LGPL) is included. The x86 filter follows the reference algorithm step for step, since its output must match exactly; the rest has its own structure.

Test fixtures: `packages/archive/test/fakeroms.ts` holds small .7z archives of invented bytes, made once with the 7-Zip program. They are data that program wrote, not part of it; no code of 7-Zip is included.

## Console core (reference emulator)

[Genesis Plus GX](https://github.com/ekeeke/Genesis-Plus-GX), run inside BizHawk, is the emulator
this project compares its machine with. Neither program is included here. Some sound,
timing, video and cartridge rules follow its behaviour.

Before the first public release, five parts were found to be based on other projects' code and were
rewritten from hardware documents:

- the video chip's ports, write queue, DMA and status (`vdp.ts`), the controller pads and ports (now
  `iochip.ts`) and the serial EEPROM (`eeprom.ts`), which had followed Genesis Plus GX;
- the 68000's interrupt entry, starting point, memory refresh, Z80 bus request and status read timing
  (now `timing.ts`), which had followed Genesis Plus GX;
- the 68000's divide timing (now `divtiming.ts`), which had followed Jorge Cwik's
  `div68kCycleAccurate.c`.

This list covers those parts only. The sound code was not rewritten as a whole.

The sound implementation in `sound.ts` follows some of the timing behaviour of Genesis Plus GX, including the calculation of 68000 wait states during Z80 bus access. This calculation matches an earlier implementation in Genesis Plus GX.

## Console core (68000 BCD instructions)

- **`NBCD`, `ABCD`, and `SBCD` in `packages/machine/src/m68k.ts`** follow the BCD arithmetic and
  undocumented flag handling of Musashi (`github.com/kstenerud/Musashi`, `m68k_in.c`), which is
  licensed under the MIT licence:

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

- **Gradle wrapper** (`apps/android/gradle/wrapper/gradle-wrapper.jar`, `apps/android/gradlew`,
  `apps/android/gradlew.bat`): from the Gradle project, under the Apache License, version 2.0. The
  licence text is inside the jar (`META-INF/LICENSE`) and the scripts carry its notice. At build time
  it fetches the Gradle version named in `apps/android/gradle/wrapper/gradle-wrapper.properties`.
  Nothing of it goes into the app.

## The PC program

- **Electron** (a development dependency, MIT licence) wraps the built page in the desktop program.
  Its distribution holds its own `LICENSE` and Chromium's notices (`LICENSES.chromium.html`); a
  desktop build passes them on with the program.

## Trailer music

“Auld Jack” by Safety Stoat Studios, from [Free VGMs](https://safetystoatstudios.itch.io/free-vgms) on itch.io.
