// The pause box and permanent status strip use the same font and border.
// The strip's icons interrupt the top and right sides. Read the plain
// stretches and mirror the left side, as the pause box does.
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { layoutFrame, GAME_STYLE_EVENT, readGameStyle, contrast, type GameStyleFacts } from "../shared/gamestyle.ts";
import { u16 } from "../shared/bytes.ts";

const nine = [0x8057, 0x8058, 0x8857, 0x8059, 0x802e, 0x8859, 0x9057, 0x9058, 0x9857];
const marks: Record<number, string> = { 37: "?", 38: "!", 39: "→", 40: "©", 42: ".", 43: ":", 44: ",", 45: "'" };
export const styleFacts: GameStyleFacts = {
  fontTile: 0,
  lastCode: 45,
  charOf(code) {
    if (code > 0 && code <= 26) return String.fromCharCode(64 + code);
    if (code >= 27 && code <= 36) return String(code - 27);
    return marks[code] ?? "";
  },
  textColour: 11,
  backColour: 9,
  frameTiles: nine,
};

export function stripStyle(vdp: Pick<Genesis["vdp"], "vram" | "cram" | "reg">) {
  const { reg: r, vram: v, cram } = vdp;
  if ((r[12] & 129) !== 129 || (r[18] !== 3 && r[18] !== 12)) return null;
  const base = (r[3] & 60) << 10;
  const cells = [0, 3, 39, 64, 81, 64, 128, 131, 167];
  if (!cells.every((cell, i) => u16(v, base + 2 * cell) === (i === 5 ? nine[3] : nine[i]))) return null;
  // A tiny separate name table lets the shared reader see a complete box.
  // Copy only the font and frame tiles. Leave out animated palette entries.
  const reg = new Uint8Array(24),
    vram = new Uint8Array(0x2800),
    palette = new Uint16Array(16);
  reg[2] = 8;
  vram.set(v.subarray(0, 0x5a * 32));
  for (const i of [9, 11]) palette[i] = cram[i];
  layoutFrame(vram, nine, 0, 0x2000);
  return readGameStyle(styleFacts, { vram, reg, cram: palette });
}

export function stripWatch(m: Genesis, feed: WatchFeed): GameWatch {
  let frames = 0,
    last = "",
    sent = false;
  return {
    afterFrame() {
      if (sent || ++frames % 30 || feed.holding) return;
      const style = stripStyle(m.vdp);
      if (!style || contrast(style.text, style.back) < 4.5) {
        last = "";
        return;
      }
      const key = JSON.stringify(style);
      if (last === key) {
        feed.push(GAME_STYLE_EVENT, { ...style });
        sent = true;
      }
      last = key;
    },
    reset() {
      frames = 0;
      sent = false;
      last = "";
    },
  };
}
