// European cartridge. The round layout, camera and first object are shared
// with the wide view.
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { type GameStyleView, gameStyleFromEvent } from "../shared/gamestyle.ts";
import { buildKnown, CAMERA_X, CAMERA_Y, cellEntry, mapShown, ROUND, roundLayout } from "./wideview.ts";

const area = (r: Uint8Array) => "tiny-" + u16(r, ROUND);
export const watch = artMapWatch(
  {
    inPlay: (m) => buildKnown(m.rom) && u16(m.ram, ROUND) !== 40 && u16(m.ram, 0xa000) !== 0 && mapShown(m),
    // Slots 50, 56 and 57 cycle while standing still in rounds 17 and 18.
    settleSum: (cram) => cram.subarray(0, 48).reduce((a, b) => a + b, 0),
    areaKey: (_, r) => area(r),
    areaSize: (rom, r) => {
      const layout = roundLayout(rom, r)!;
      return [layout.width * 256, layout.height * 256];
    },
    cell: (rom, r, _, x, y) => cellEntry(rom, r, x, y),
  },
  { rowsPerFrame: 16 },
);

export function status(r: Uint8Array) {
  return {
    round: u16(r, ROUND),
    lives: u16(r, 0xfb08),
    hearts: u16(r, 0xfb0a),
    max: u16(r, 0xfb0c),
    x: u16(r, CAMERA_X) + 1 + s16(r, 0xa002) - 128,
    y: u16(r, CAMERA_Y) + s16(r, 0xa006) - 128,
  };
}
export interface View {
  status: ReturnType<typeof status> | null;
  key: string;
  stored: boolean;
  /** A fresh scene or a restored position starts a new map view. */
  scene: number;
  /** The game look its watcher sends (gamestyle.ts), for the panels' Game theme. */
  gameStyle: GameStyleView | null;
}
export function observe(store: PanelStore): PageObserver<View> {
  let scene = "",
    room = "",
    key = "",
    stored = "";
  let generation = 0;
  let gameStyle: GameStyleView | null = null;
  let current: View["status"] = null;
  return {
    take(_frame, ram, events) {
      for (const event of events) {
        gameStyle = gameStyleFromEvent(event) ?? gameStyle;
        if (event.kind === "jump") generation++;
        if (event.kind === ART_SCENE_EVENT) {
          generation++;
          scene = event.fields.on === "1" ? event.fields.key : "";
          if (scene && scene !== room) {
            key = "";
            room = "";
          }
        }
        const pic = artPictureFromEvent(event);
        if (!pic || event.fields.areaKey !== scene) continue;
        room = scene;
        key = pic.key;
        rememberArtPicture(key, pic.bytes);
        void store
          .set(ART_STORE_KEY, pic.bytes)
          .then(() => {
            if (key === pic.key) stored = key;
          })
          .catch(() => {});
      }
      if (ram) current = area(ram) === scene ? status(ram) : null;
    },
    views() {
      const show = current && room === scene ? key : "";
      return { status: current, key: show, stored: !!show && show === stored, scene: generation, gameStyle };
    },
  };
}
