import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import { counterWatch } from "./gamestyle.ts";
import { gameStyleFromEvent, type GameStyleView } from "../shared/gamestyle.ts";
import { sites, single } from "./sites.ts";
import { ACT_WIDTH, ACT_HEIGHT, CAMERA_X, CAMERA_Y, inPlay } from "./wideview.ts";

const ACT = 0xe012;
const actKey = (ram: Uint8Array) => "act-" + u16(ram, ACT);

// Plane B already holds the entire act. Read the actual displayed entries,
// including the last cell where the RAM staging buffer can differ.
export function watch(machine: Genesis, sink: WatchFeed) {
  const style = counterWatch(machine, sink);
  const map = artMapWatch(
    {
      // Colours 51, 54 and 55 cycle on both opening acts even at rest.
      // Let the first three palette lines tell us when the fade has ended.
      settleSum: (cram) => cram.subarray(0, 48).reduce((sum, c) => sum + c, 0),
      areaSize: () => [ACT_WIDTH, ACT_HEIGHT],
      areaKey: (_, r) => actKey(r),
      inPlay: (m) => inPlay(m) && single(m.ram),
      cell: (_rom, _ram, _layer, x, y) => u16(machine.vdp.vram, 0xc000 + 2 * (64 * y + x)),
    },
    { rowsPerFrame: 32 },
  )(machine, sink);
  return {
    afterFrame() {
      map.afterFrame();
      style.afterFrame();
    },
    reset() {
      map.reset();
      style.reset();
    },
  };
}

// The exit test at $D34E checks up to two rectangles from the act table.
// Only show the rectangles once the act's own remaining count reaches zero.
function exits(rom: Uint8Array, act: number) {
  const out: { x: number; y: number; w: number; h: number }[] = [];
  if (act >= 16) return out;
  const a = u32(rom, 0xd470 + act * 4);
  if (!a || a + 8 > rom.length) return out;
  for (const p of [a, a + 4]) {
    if (rom[p] === 255) break;
    const x = rom[p] * 8,
      y = rom[p + 1] * 8,
      right = rom[p + 2] * 8,
      bottom = rom[p + 3] * 8;
    if (right < x || bottom < y || right >= ACT_WIDTH || bottom >= ACT_HEIGHT) continue;
    out.push({ x, y, w: right - x + 16, h: bottom - y + 16 });
  }
  return out;
}

export function readStatus(r: Uint8Array, rom: Uint8Array) {
  const act = u16(r, ACT),
    seconds = u16(r, 0xe01a),
    remaining = u16(r, 0xe1c2);
  const x = u16(r, 0x3006),
    y = u16(r, 0x3008);
  if (!single(r) || x >= ACT_WIDTH || y >= ACT_HEIGHT || remaining > 32 || !seconds) return null;
  const marks = sites(r).filter((s) => s.state === 0);
  return {
    act: act + 1,
    remaining,
    marks,
    exits: remaining === 0 ? exits(rom, act) : [],
    x: x + 8,
    y: y + 8,
    cameraX: u16(r, CAMERA_X),
    cameraY: u16(r, CAMERA_Y),
    time: Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0"),
    lives: u16(r, 0xe050),
    credits: u16(r, 0xe160),
    ammo: u16(r, 0xe056),
    reserve: u16(r, 0xe058),
    special: u16(r, 0xe05a),
  };
}
export type Status = NonNullable<ReturnType<typeof readStatus>>;
export interface View {
  status: Status | null;
  key: string;
  stored: boolean;
  gameStyle: GameStyleView | null;
}

export function observer(rom: Uint8Array, store: PanelStore): PageObserver<View> {
  let gameStyle: GameStyleView | null = null;
  let scene = "",
    area = "",
    key = "",
    stored = "",
    status: Status | null = null;
  return {
    take(_frame, ram, events) {
      for (const e of events) {
        gameStyle = gameStyleFromEvent(e) ?? gameStyle;
        if (e.kind === ART_SCENE_EVENT) {
          scene = e.fields.on === "1" ? e.fields.key : "";
          status = null;
        }
        const pic = artPictureFromEvent(e);
        if (!pic) continue;
        area = e.fields.areaKey;
        key = pic.key;
        rememberArtPicture(pic.key, pic.bytes);
        void store
          .set(ART_STORE_KEY, pic.bytes)
          .then(() => {
            stored = pic.key;
          })
          .catch(() => {});
      }
      if (ram) status = scene === actKey(ram) ? readStatus(ram, rom) : null;
    },
    views() {
      return { status, gameStyle, key: status && area === scene ? key : "", stored: !!key && stored === key };
    },
  };
}
