import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { GameModule } from "../../machine/src/game.ts";
import { buttonMask, type Genesis } from "../../machine/src/genesis.ts";
import {
  ART_SCENE_EVENT,
  ART_STORE_KEY,
  artMapWatch,
  artPictureFromEvent,
  bytesToBase64,
  composeCell,
  cramPaletteRgb,
  rememberArtPicture,
} from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { area, areaKey, cell, markers, party, playing } from "./level.ts";

const mapWatch = artMapWatch({
  areaSize: (_rom, r) => area(r),
  areaKey,
  cell,
  inPlay: playing,
  // Animated colours on the ship need not settle. The inventory palette fades with the level.
  settleSum: (c) => c[17] + c[18] + c[19],
});

const ITEMS = "vikings_items";
const itemKey = (r: Uint8Array) => r.subarray(0x83ce, 0x83e6).join(",");

// The window already has the right art for each slot. Copy only occupied icons,
// after the game's tile upload, with no game graphics in the module.
function icons(m: Genesis) {
  const { vram, cram } = m.vdp,
    rgb = cramPaletteRgb(cram);
  const tile = new Uint8Array(64);
  return party(m.ram).flatMap(({ items }, i) =>
    items.map((id, j) => {
      if (!id) return "";
      const pixels = new Uint8Array(16 * 16 * 3);
      const origin = 0xd114 + i * 18 + (j & 1) * 4 + (j >> 1) * 256;
      for (let k = 0; k < 4; k++) {
        const word = u16(vram, origin + (k & 1) * 2 + (k >> 1) * 128);
        composeCell(vram, word, 0, 0, false, tile, 0);
        for (let p = 0; p < 64; p++) {
          const x = (k & 1) * 8 + (p & 7),
            y = (k >> 1) * 8 + (p >> 3);
          pixels.set(rgb.subarray(tile[p] * 3, tile[p] * 3 + 3), 3 * (y * 16 + x));
        }
      }
      return bytesToBase64(pixels);
    }),
  );
}

export const watch: NonNullable<GameModule["watch"]> = (m, feed) => {
  const map = mapWatch(m, feed);
  let previous = "",
    age = 0;
  return {
    reset() {
      map.reset();
      previous = "";
      age = 0;
    },
    afterFrame() {
      map.afterFrame();
      if (!playing(m) || feed.holding) {
        previous = "";
        return;
      }
      const key = itemKey(m.ram);
      const stamp = key + "|" + m.vdp.cram[21];
      if (stamp !== previous) {
        previous = stamp;
        age = 0;
      }
      if (age < 4 && ++age === 4) feed.push(ITEMS, { key, icons: icons(m).join(",") });
    },
  };
};

export type Views = {
  party: ReturnType<typeof party>;
  markers: ReturnType<typeof markers>;
  icons: string[];
  key: string;
  stored: boolean;
};

export function observer(store: PanelStore): PageObserver<Views> {
  let scene = "",
    built = "",
    key = "",
    stored = "",
    slots = "",
    pictures: string[] = [];
  let ram: Uint8Array | null = null;
  let target = -1,
    left = 0;
  return {
    take(_frame, now, events) {
      if (now) ram = now;
      for (const e of events) {
        if (e.kind === ART_SCENE_EVENT) {
          scene = e.fields.on === "1" ? e.fields.key : "";
          if (!scene) slots = "";
          target = -1;
          left = 0;
        }
        if (e.kind === ITEMS) {
          slots = e.fields.key;
          pictures = e.fields.icons.split(",");
        }
        const pic = artPictureFromEvent(e);
        if (!pic) continue;
        built = e.fields.areaKey;
        key = pic.key;
        rememberArtPicture(key, pic.bytes);
        void store
          .set(ART_STORE_KEY, pic.bytes)
          .then(() => {
            stored = pic.key;
          })
          .catch(() => {});
      }
    },
    views() {
      const live = ram && scene && area(ram) ? ram : null;
      return {
        party: live ? party(live) : [],
        markers: live ? markers(live) : [],
        icons: live && slots === itemKey(live) ? pictures : [],
        key: live && scene === built ? key : "",
        stored: !!key && key === stored,
      };
    },
    act(action) {
      if (typeof action === "number" && [0, 1, 2].includes(action) && scene) {
        target = action;
        left = 8;
      }
    },
    pad(r, held) {
      if (target < 0) return 0;
      // Some frames pass without a game input poll. Release as soon as the
      // selection changes and never carry an unanswered tap through a dialog.
      const current = u16(r, 0x839e) / 2;
      if (
        !left ||
        held.any ||
        held.buttons ||
        !scene ||
        !area(r) ||
        !Number.isInteger(current) ||
        current > 2 ||
        current === target ||
        !u16(r, 0x908e + 2 * target)
      ) {
        target = -1;
        return 0;
      }
      left--;
      return buttonMask((current + 1) % 3 === target ? "Z" : "X");
    },
  };
}
