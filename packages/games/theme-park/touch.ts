// Convert picture pixels to the game's own choices, one pad edge at a time.
import type { MenuInput, MenuInputSession, MenuPicture } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { letters, NameEntry } from "../shared/nameentry.ts";
import { themePark } from "../catalogue/games.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { camera, cell } from "./park.ts";
import type { Point } from "./objects.ts";
import { entry, pointer, screen, steer } from "./menus.ts";
import { type Key, Press, toward, valid } from "./pad.ts";

function square(p: Point, origin: Point): Point {
  return { x: origin.x + Math.floor((p.x + 104 - Math.ceil(p.y / 2)) / 24) - 8, y: origin.y + Math.floor(p.y / 16) - 6 };
}
const ground = (p: Point) => p.y >= 0 && p.y < 192;
// Fill gaps between pointer samples with connected, single-axis steps.
function extend(route: Point[], end: Point) {
  const a = route.at(-1);
  if (!a) {
    route.push(end);
    return;
  }
  const dx = end.x - a.x,
    dy = end.y - a.y;
  const n = Math.max(Math.abs(dx), Math.abs(dy));
  for (let i = 1; i <= n; i++) {
    const x = a.x + Math.round((dx * i) / n),
      y = a.y + Math.round((dy * i) / n);
    const last = route.at(-1)!;
    if (x !== last.x) route.push({ x, y: last.y });
    if (y !== last.y) route.push({ x, y });
  }
}
type Order = { name: string; tool: number; route: Point[]; action: Key | null; check?: number };
export class Scroll implements MenuInputSession {
  // Start also accepts the park settings. Leave that choice to the player.
  private name = new NameEntry({
    rows: ["ABCDEF", "GHIJKL", "MNOPQR", "STUVWX", "YZ "],
    limit: 16,
    accept: "A",
    erase: "B",
    end: null,
    read({ cpu, ram }) {
      if ((cpu.r[15] & 0xffff) !== 0xff04 || u32(ram, 0xff30) !== 0x554f8 || u32(ram, 0xff04) !== 0x27ce || ram[0xff1b] > 16) return null;
      return { x: ram[0x2bb6], y: ram[0x2bbc], text: letters(ram, 0x20dc, ram[0xff1b]) };
    },
  });
  typingPrompt(m: Genesis) {
    return this.name.typingPrompt(m);
  }
  typeText(m: Genesis, text: string) {
    this.cancel();
    return this.name.typeText(m, text);
  }
  private order: Order | null = null;
  private press: Press | null = null;
  private notes: string[] = [];
  private left = 0;
  private ready = 0;
  // The machine frame of the last pad call; any other next frame means a loaded state or a rewind.
  private seen = -1;
  private select: boolean;
  // The movement-only pilot can also be used to inspect the available choices.
  constructor(select = false) {
    this.select = select;
  }
  tap(m: Genesis, x: number, y: number, picture: MenuPicture | null) {
    this.cancel();
    const p = { x: x - (picture?.left ?? 0), y: y - (picture?.top ?? 0) };
    return this.choose(m, p, false);
  }
  private choose(m: Genesis, p: Point, hold: boolean) {
    const name = screen(m),
      tool = u16(m.ram, 0x2046);
    if (!name) return false;
    const direct = (action: Key) => this.start(name, tool, [], action);
    if (name === "park") {
      if (hold || (!ground(p) && p.y >= 192 && p.y < 224 && p.x >= 0 && p.x < 320)) return this.select && direct("Start");
      const t = square(p, camera(m.ram));
      if (!ground(p) || !valid(t)) return false;
      const place = this.select && [1, 2, 3, 5, 6, 7, 8, 9, 11, 12, 15, 17].includes(tool);
      return this.start(name, tool, [t], place ? "A" : null);
    }
    if (!this.select && name !== "icons") return false;
    if (hold && name !== "icons") return name !== "question" && name !== "offer" && direct("Start");
    const target = entry(name, p.x, p.y);
    if (!target) return false;
    if (hold && !((target.y === 69 && target.x !== 144) || (target.y === 93 && target.x <= 144))) return false;
    return this.start(name, tool, [target], this.select ? (hold ? "B" : "A") : null);
  }
  gesture(m: Genesis, points: readonly Point[], picture: MenuPicture, hold: boolean) {
    this.cancel();
    if (!this.select || !points.length) return false;
    const path = points.map((p) => ({ x: p.x - picture.left, y: p.y - picture.top }));
    if (hold) return this.choose(m, path[0], true);
    if (screen(m) !== "park" || !path.every(ground)) return false;
    const origin = camera(m.ram),
      tool = u16(m.ram, 0x2046);
    const cells = path.map((p) => square(p, origin));
    if (!tool) {
      const a = cells[0],
        b = cells.at(-1)!;
      const x = Math.max(1, Math.min(46, origin.x + a.x - b.x));
      const y = Math.max(1, Math.min(43, origin.y + a.y - b.y));
      return this.start("park", tool, [{ x, y }], null);
    }
    if ((tool !== 2 && tool !== 3) || !cells.every(valid)) return false;
    const route: Point[] = [];
    for (const p of cells) {
      extend(route, p);
      if (route.length > 128) return false;
    }
    return this.start("park", tool, route, "A");
  }
  private start(name: string, tool: number, route: Point[], action: Key | null) {
    this.left = 300 + route.length * 50;
    this.seen = -1;
    this.order = { name, tool, route, action };
    return true;
  }
  pad(m: Genesis, held: { buttons: number; any: boolean }) {
    const r = m.ram,
      o = this.order;
    const jumped = this.seen >= 0 && m.frame !== this.seen + 1;
    this.seen = m.frame;
    if (jumped || held.any || held.buttons) {
      this.cancel();
      return 0;
    }
    if (!o) return this.name.pad(m, held);
    if (--this.left <= 0) {
      this.cancel();
      this.notes.push("Pointer stopped before reaching the target.");
      return 0;
    }
    if (this.press) {
      const next = this.press.next(r);
      if (next !== null) return next;
      if (this.press.key) {
        this.cancel();
        this.notes.push("The game did not read the button.");
        return 0;
      }
      this.press = null;
      if (!o.route.length) {
        this.cancel();
        return 0;
      }
    }
    if (screen(m) !== o.name || u16(r, 0x2046) !== o.tool) {
      this.cancel();
      return 0;
    }
    const t = o.route[0];
    if (o.check !== undefined) {
      if (r[cell(t.x, t.y) + 2] === o.check) {
        this.notes.push(`Stopped at ${t.x}, ${t.y}. The park did not accept that square.`);
        this.cancel();
        return 0;
      }
      o.check = undefined;
      o.route.shift();
      if (!o.route.length) this.cancel();
      return 0;
    }
    const park = o.name === "park";
    const p = park ? camera(r) : pointer(r);
    const move = t ? (park ? toward(p, t) : steer(o.name, p, t)) : null;
    if (!move && t && !park) {
      // The arrow glides after the selection changes. Wait for it to settle.
      const v = m.vdp.vram;
      if (Math.abs(u16(v, 0xf006) - 128 - t.x) > 2 || Math.abs(u16(v, 0xf000) - 128 - t.y) > 2) return 0;
    }
    if (!move && !o.action) {
      this.cancel();
      return 0;
    }
    if (r[0xcda2] || ++this.ready < 3) return 0;
    this.ready = 0;
    if (!move) {
      if (park && o.action === "A" && (o.tool === 2 || o.tool === 3)) o.check = r[cell(t.x, t.y) + 2];
      else o.route = [];
    }
    this.press = new Press(move ?? o.action!, move ? (park ? 6 : 13) : 12);
    return this.press.next(r) ?? 0;
  }
  key() {
    return false;
  }
  cancel() {
    this.name.cancel();
    this.order = null;
    this.press = null;
    this.ready = 0;
    this.seen = -1;
  }
  takeNotes() {
    const notes = this.name.takeNotes();
    return this.notes.length ? this.notes.splice(0).concat(notes) : notes;
  }
}
export const menuInput: MenuInput = {
  label: "Tap to scroll and build",
  hint: "Tap the bottom strip for icons. Tap to choose or place. Hold a build icon for quick choices.",
  controls:
    "Tap the park to scroll or use the selected tool. Drag to pan or lay paths and queues. Hold the park for icons. Press a control to stop.",
  onWithTouch: true,
  open: (rom) => (themePark.identify(rom).sha1 === "03C6504B5D797F10C7C361735D801902E4B00981" ? new Scroll(true) : null),
};
