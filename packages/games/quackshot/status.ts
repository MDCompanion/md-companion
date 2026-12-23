// QuackShot revision 00. Addresses from the public notes of a PC port
// (github.com/Darhkfox/MickeyAndDonaldCollection), checked on the running game.
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { type GameStyleView, gameStyleFromEvent } from "../shared/gamestyle.ts";
import { areaSize, cellEntry, HIDDEN_ROWS, MAIN_STATE, PLAY_STATE, recordSane, inPlay, mapShown } from "./wideview.ts";

const places = ["", "Duckburg", "Mexico", "Transylvania", "Viking Ship", "South Pole", "Maharajah’s land", "Egypt", "Hideout", "Island"];
const area = (r: Uint8Array) => "qs-" + r[0x8f35] + "-" + u16(r, 0x8f36);
export const watch = artMapWatch({
  inPlay,
  prepare: mapShown,
  areaKey: (_, r) => area(r),
  areaSize: (_, r) => areaSize(r, 0),
  // The far layer scrolls independently. Keep just the foreground, without the rows at its foot
  // that always lie behind the status bar.
  cell: (_, r, _layer, x, y) => (y < areaSize(r, 0)[1] / 8 - HIDDEN_ROWS ? cellEntry(r, 0, x, y) : 0),
});

export function status(r: Uint8Array) {
  const state = u16(r, MAIN_STATE) & 0x7fff;
  const place = places[r[0x8f35]] || "Place " + r[0x8f35];
  if (state !== PLAY_STATE || !recordSane(r, 0)) return { on: false as const, place: state === 2 ? place : "" };
  return {
    on: true as const,
    place,
    area: area(r),
    x: u16(r, 0xa2d0),
    y: u16(r, 0xa2d4),
    power: u16(r, 0x8f96),
    lives: u16(r, 0x8f98),
    temper: u16(r, 0x8f9a),
    score: u32(r, 0xef34) * 10,
    popcorn: u16(r, 0x8f90),
    gum: u16(r, 0x8f92),
    plunger: ["Basic", "Red", "Green"][r[0xee48]] ?? "—",
  };
}

export interface View {
  status: ReturnType<typeof status>;
  key: string;
  stored: boolean;
  gameStyle: GameStyleView | null;
}
export function observe(store: PanelStore): PageObserver<View> {
  let current = status(new Uint8Array(65536)),
    room = "",
    key = "",
    stored = "",
    gameStyle: GameStyleView | null = null;
  return {
    take(_frame, ram, events) {
      if (ram) current = status(ram);
      for (const event of events) {
        gameStyle = gameStyleFromEvent(event) ?? gameStyle;
        const pic = artPictureFromEvent(event);
        if (!pic) continue;
        room = event.fields.areaKey;
        key = pic.key;
        rememberArtPicture(key, pic.bytes);
        void store
          .set(ART_STORE_KEY, pic.bytes)
          .then(() => {
            if (key === pic.key) stored = key;
          })
          .catch(() => {});
      }
    },
    views() {
      const show = current.on && room === current.area ? key : "";
      return { status: current, key: show, stored: !!show && show === stored, gameStyle };
    },
  };
}
