// Spoilers for Alien 3. Follows DelFuegoStyle's walkthrough, section 4.1
// (gamefaqs.gamespot.com/genesis/586019-alien-3/faqs/72419). It has two captives below the second
// ladder; this cartridge has one prisoner in that passage, so the bot stops after that rescue.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { encodeState } from "../../../machine/src/state.ts";
import { alien3 } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { status } from "../level.ts";

export function cartridge() {
  const file = process.env.ALIEN3_ROM ?? findGames().find((g) => g.known.game.id === alien3.id && g.identity.support === "supported")?.path;
  if (!file) return null;
  const rom = cartridgeImage(new Uint8Array(readFileSync(file)));
  if (alien3.identify(rom).support !== "supported") throw new Error("Expected the verified Alien 3 revision 01 cartridge");
  return rom;
}

export function press(m: Genesis, sequence: string, frame: () => void = () => m.runFrame()) {
  for (const part of sequence.split(" ")) {
    const [duration, one = "", two = ""] = part.split(":");
    m.setButtons(0, buttonMask(one));
    m.setButtons(1, buttonMask(two));
    for (let i = 0; i < Number(duration); i++) frame();
  }
}

const title = "240 12:Start 120 12:Start 120 12:Start 360";
export const rescue = [
  ["01-start", title + " 12:Start 140 12:Start 110", 80, 80, 8],
  ["02-first-ladder", "42:Left 168:Right+B 14:Down", 312, 88, 8],
  ["03-second-ladder", "20:Up+Left 20:Left 394:Right+B", 852, 80, 8],
  ["04-below", "116:Down", 856, 288, 8],
  ["05-rescue", "365:Left+B 80", 516, 272, 7],
] as const;

export function play(m: Genesis, save?: (name: string) => void, frame?: () => void) {
  for (const [name, buttons, x, y, left] of rescue) {
    press(m, buttons, frame);
    const s = status(m.ram);
    if (!s || s.level !== 1 || s.x !== x + 16 || s.y !== y + 32 || s.left !== left)
      throw new Error("Route step " + name + " failed at " + JSON.stringify(s));
    save?.(name);
  }
}

// For level-start comparisons only. Revision 01 checks eight inputs at $FDD6.
export function starts(m: Genesis, check: (level: number) => void) {
  press(
    m,
    title +
      " 10:Down 12 12:Start 100 6::C 6 6::Up 6 6::Right 6 6::Down 6 6::Left 6 6::A 6 6::Right 6 6::Down 6 10:Start 150 10:Start 130 10:Start 194",
  );
  for (let i = 1; i <= 20; i++) {
    if (status(m.ram)?.level !== i) throw new Error("Did not reach level " + i);
    check(i);
    if (i < 20) press(m, "10:Start 12 8:C 8 8:A 8 8:B 8 10:Start 180 10:Start 200");
  }
}

if (import.meta.main) {
  const rom = cartridge();
  if (!rom) throw new Error("Set ALIEN3_ROM to the cartridge file");
  const m = new Genesis(rom, { sound: true });
  const out = process.argv[2];
  if (out) mkdirSync(out, { recursive: true });
  play(m, (name) => {
    console.log(name, status(m.ram));
    if (out) writeFileSync(join(out, name + ".state"), encodeState(m.snapshot()), { flag: "wx" });
  });
  console.log("Stopped at step 3 after the first rescue. The guide's second prisoner is absent.");
}
