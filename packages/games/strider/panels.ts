// The foreground is one landscape. The background moves independently.
// Build overlapping pages around the camera so zooming never needs a full
// 8192 by 4096 canvas or a new picture for every step.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import {
  cramBrightnessSum,
  ART_STORE_KEY,
  ART_SCENE_EVENT,
  artMapWatch,
  artPictureFromEvent,
  rememberArtPicture,
} from "../shared/artmap.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { gameStyleFromEvent, type GameStyleView } from "../shared/gamestyle.ts";
import { CAMERA_X, CAMERA_Y, BLOCK_TABLE, playLayout, inPlay, mapEntry } from "./wideview.ts";

export const WIDTH = 2048,
  HEIGHT = 1024;
const COUNTERS = "strider_counters";
export function region(r: Uint8Array) {
  const x = u16(r, CAMERA_X[0]),
    y = u16(r, CAMERA_Y[0]);
  const left = Math.min(8192 - WIDTH, Math.max(0, Math.floor((x + 160) / 1024) * 1024 - 512));
  const top = Math.min(4096 - HEIGHT, Math.max(0, Math.floor((y + 112) / 512) * 512 - 256));
  const stage = r[0xfc0a] + 1,
    phase = r[0xfc26];
  return { stage, phase, left, top, key: [stage, phase, u32(r, BLOCK_TABLE), left, top].join(":") };
}

// Read the actual counters. The timer in RAM counts frames and can cross
// a second boundary before the displayed number changes.
export function counters(m: Genesis) {
  const { reg, vram } = m.vdp;
  const row = ((reg[3] & 0x3c) << 10) + 128;
  const tile = (x: number) => u16(vram, row + x * 2) & 0x7ff;
  if (tile(24) !== 0x68b || tile(14) !== 0x698) return null;
  function digits(from: number, to: number) {
    let text = "";
    for (let x = from; x <= to; x++) {
      const t = tile(x);
      if (t === 0x6ff && !text) continue;
      if (t < 0x680 || t > 0x689) return "";
      text += String(t - 0x680);
    }
    return text;
  }
  const score = digits(7, 12),
    minutes = digits(23, 23),
    seconds = digits(25, 26),
    spare = digits(16, 16);
  return score && minutes && seconds.length === 2 && spare ? { score, time: minutes + ":" + seconds, spare } : null;
}
export function watch(m: Genesis, sink: WatchFeed): GameWatch {
  let page = region(m.ram);
  const map = artMapWatch({
    areaSize: () => [WIDTH, HEIGHT],
    areaKey: (_rom, r) => {
      page = region(r);
      return page.key;
    },
    inPlay: (machine) => playLayout(machine) && machine.ram[0xfc26] !== 0,
    // On the first roof, colours 60–62 pulse even while standing still.
    // The first three lines follow fades without that flicker.
    settleSum: (cram) => cramBrightnessSum(cram) - cramBrightnessSum(cram, 48),
    prepare: inPlay,
    cell: (_rom, _ram, _layer, x, y) => mapEntry(m, 0, x + (page.left >> 3), y + (page.top >> 3)),
  })(m, sink);
  let previous = "";
  return {
    reset() {
      previous = "";
      map.reset();
    },
    afterFrame() {
      map.afterFrame();
      const values = playLayout(m) ? counters(m) : null;
      const stamp = values ? values.score + "/" + values.time + "/" + values.spare : "";
      if (stamp !== previous) {
        previous = stamp;
        sink.push(COUNTERS, values ?? {});
      }
    },
  };
}
export function player(r: Uint8Array) {
  const { left, top, key, stage, phase } = region(r);
  const max = r[0xfc27];
  const health = r.subarray(0xfc3e, 0xfc3e + max).filter((n) => n === 0x81).length;
  return {
    key,
    stage,
    phase,
    max,
    health,
    x: u16(r, 0xa008) - left,
    y: u16(r, 0xa00c) - top,
    screenX: u16(r, CAMERA_X[0]) - left,
    screenY: u16(r, CAMERA_Y[0]) - top,
  };
}
type Status = ReturnType<typeof player> & NonNullable<ReturnType<typeof counters>>;
export type StriderView = { status: Status | null; art: string; stored: boolean; gameStyle: GameStyleView | null };

export function observer(store: PanelStore): PageObserver<StriderView> {
  let scene = "",
    built = "",
    art = "",
    stored = "";
  let stats: ReturnType<typeof counters> = null;
  let pos: ReturnType<typeof player> | null = null;
  let gameStyle: GameStyleView | null = null;
  return {
    take(_frame: number, ram: Uint8Array | null, events: HookEvent[]) {
      if (ram) pos = player(ram);
      for (const e of events) {
        gameStyle = gameStyleFromEvent(e) ?? gameStyle;
        if (e.kind === ART_SCENE_EVENT) scene = e.fields.on === "1" ? e.fields.key : "";
        if (e.kind === COUNTERS) {
          const { score, time, spare } = e.fields;
          stats = time ? { score, time, spare } : null;
        }
        const picture = artPictureFromEvent(e);
        if (!picture) continue;
        built = e.fields.areaKey;
        art = picture.key;
        rememberArtPicture(art, picture.bytes);
        void store
          .set(ART_STORE_KEY, picture.bytes)
          .then(() => {
            if (art === picture.key) stored = picture.key;
          })
          .catch(() => {});
      }
    },
    views() {
      const status = pos && stats && pos.key === scene && pos.max >= 1 && pos.max <= 5 ? { ...pos, ...stats } : null;
      const key = status && scene === built ? art : "";
      return { status, art: key, stored: !!key && stored === key, gameStyle };
    },
  };
}
