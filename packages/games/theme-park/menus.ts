// Targets measured with the pad in the first UK park. Coordinates on the
// other screens are half the two words at $CDAE. Keep each hit box local
// to its screen. An unavailable entry must never select its neighbour.
import type { Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";
import { inParkRecord } from "./park.ts";
import { layout } from "./wideview.ts";
import type { Point } from "./objects.ts";
import { type Key, toward } from "./pad.ts";

const purchasers = [0x36, 0x3a, 0x3c, 0x3e];
const choices = [4, 6, 7, 8, 9];
export function screen(m: Genesis) {
  const r = m.ram,
    v = m.vdp.vram,
    id = u16(r, 0x26);
  if (id) {
    if (!r[0xcda5] || u16(v, 0xf004) !== 0xa6ec || !inParkRecord(r)) return "";
    if (purchasers.includes(id)) return "buy" + id;
    if (id === 0x4a) return "question";
    if (id === 0x56 && u16(r, 0xcdb6) === 0x100) return "offer";
    if (id === 0x42 && u16(r, 0xcdb4) === 18) return "guest";
    if (id === 0x38) return "bank";
    if (id === 0x50 && u16(r, 0xcdb4) === 10) return "main";
    return "";
  }
  if (!layout(m) || r[0xcda5] || (u16(v, 0xf004) & 0x9fff) !== 0x86ec) return "";
  if (r[0xcda4] === 1) {
    if (u16(v, 0xc318) === 0xc680) return u16(r, 0xcdb4) === 18 ? "tune" : "icons";
    const icon = u16(r, 0xcdb4);
    if (choices.includes(icon) && r[0xcdb6] === 3) return "quick" + icon;
  } else if (!r[0xcda4] && u16(v, 0xf006) === 280 && u16(v, 0xf000) === 232) return "park";
  return "";
}
export function pointer(r: Uint8Array): Point {
  return { x: u16(r, 0xcdae) / 2, y: u16(r, 0xcdb0) / 2 };
}
export function entry(name: string, x: number, y: number): Point | null {
  const hit = (cx: number, cy: number, dx = 12, dy = 12) =>
    x >= cx - dx && x < cx + dx && y >= cy - dy && y < cy + dy ? { x: cx, y: cy } : null;
  if (name === "icons") {
    for (const cy of [69, 93]) for (const cx of [120, 144, 168, 192]) if (hit(cx, cy)) return { x: cx, y: cy };
    return x >= 156 && x < 200 && y >= 105 && y < 129 ? { x: 168, y: 117 } : null;
  }
  if (name.startsWith("quick")) {
    const feature = name === "quick8";
    for (const cx of [124, 148, 172, 196]) {
      if (cx === 196 && name === "quick4") break;
      const p = hit(cx, feature ? 124 : 132);
      if (p) return p;
    }
    return feature ? hit(124, 148) : null;
  }
  if (name === "tune") return hit(148, 141);
  if (name === "guest") return hit(296, 204, 14, 12);
  if (name === "question" || name === "offer") return hit(84, 135, 16, 14) ?? hit(240, 135, 16, 14);
  if (name.startsWith("buy")) {
    for (const cx of [28, 84, 156, 228, 284]) if (hit(cx, 92, 19, 17)) return { x: cx, y: 92 };
    return hit(244, 116, 14, 7) ?? hit(274, 116, 14, 7) ?? hit(300, 188, 12, 8) ?? hit(300, 204, 12, 8);
  }
  if (name === "main") {
    for (let cy = 84; cy <= 164; cy += 16) if (hit(166, cy, 52, 8)) return { x: 166, y: cy };
  }
  if (name === "bank") {
    if (hit(296, 200, 14, 14)) return { x: 296, y: 200 };
    for (const cy of [172, 188, 204]) for (const cx of [240, 264]) if (hit(cx, cy, 12, 8)) return { x: cx, y: cy };
  }
  return null;
}
export function steer(name: string, p: Point, t: Point): Key | null {
  if (name === "icons" && p.y === 117 && t.y !== 117) return "Up";
  if (name.startsWith("buy") && p.y !== t.y) return p.y < t.y ? "Down" : "Up";
  if (name === "quick8" && p.y !== t.y) return p.y < t.y ? "Down" : "Up";
  return toward(p, t);
}
