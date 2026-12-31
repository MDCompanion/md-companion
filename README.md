# MD Companion

**A free, open-source Mega Drive/Genesis emulator for Android, Windows and the Anbernic RG DS and RG DS Plus running BananaOS. Version 0.72 adds Sega CD and a redesigned menu.**

[Downloads](https://github.com/MDCompanion/md-companion/releases) · [Install and update](docs/INSTALL.md)

You’ll need your own games and a matching BIOS for each Sega CD region. The BananaOS build is experimental.

Back up your saves before updating. If Android asks you to uninstall, stop. Uninstalling deletes saves held in the app.

**Flashing warning.** Use **Original** in Stage 1 of *Golden Axe II* and *Golden Axe III*. A player also reported flashing in Emerald Hill 1 of *Sonic the Hedgehog 2* with **Fill** in 0.71. **Original** helped.

**Release Select before changing speed.** Select + R1 can overwrite the current save slot. Select + L1 loads it.

GitHub issues are public. If you attach a test report, read it first. It can include your ROM’s filename.

I’m a full-time, professional game developer. I am all for AI-assisted development, coding and bug fixing with human oversight and steering. I used AI tools extensively throughout the development and testing of MD Companion.

<details>
<summary>Building MD Companion and contributing</summary>

All three builds use the Rust code in `native`. See [`native/BUILD.txt`](native/BUILD.txt) for prerequisites and commands.

- **Windows** — In `native`, run `cargo build --release -p mddesktop --no-default-features`.
- **BananaOS** — In `native`, with the ARM64 Linux toolchain set up, run `cargo build --release -p mdlinux --no-default-features --target aarch64-unknown-linux-gnu`.
- **Android** — After setting up the Android toolchain, run `gradlew assemblePlayerRelease` in `native/android`. Sign the APK with your own key. It won’t update the official app.
- **Earlier TypeScript version** — Use Node.js 24.24.0 or later. Run `npm ci` from the project folder, then `npm start` to open the player in your browser.
- **Tests** — Run `cargo test --release` in `native`, and `npm test` for the TypeScript parts. Game tests are skipped if the ROM they need is missing.

If you’re planning a big change, open an issue first. Tell me what you changed, how you tested it and where you used AI tools. Please review the code yourself. Only submit work you can share under GPL-3.0-only. Keep third-party credits intact and leave out ROMs, game assets, saves and personal information.

</details>

Copyright © 2026 The MD Companion authors · [GNU GPL version 3 only](LICENSE) · [Third-party credits](docs/THIRD_PARTY.md)
