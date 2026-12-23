// The overhead world. ROM $BD22 reads a 32 by 32 grid of 24-cell chunks, then
// eight by eight blocks in each chunk, then three by three name words per block.
// The two planes share the tables. Only B gives its top bit to collision ($C2EA).
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { wideRenderer, type WideRenderer, type MapSource } from "../../wideview/render.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { SizeChooser, showSize } from "../shared/widesize.ts";

const SIDE = 32 * 24;
export function overhead(ram: Uint8Array): boolean {
  return (
    u32(ram, 0x8640) === 0x78d18 &&
    u32(ram, 0x8644) === 0x703ea &&
    u32(ram, 0x8660) === 0x6f3ea &&
    u32(ram, 0x874e) === 0x6fbea &&
    u16(ram, 0xc6ca) !== 0xe234 &&
    !ram[0x8f4b]
  );
}

export class Valley implements MapSource, WideViewRules {
  viewWidth = 320;
  viewHeight = 224;
  panelsAtEdges = false;
  forceConsole = false;
  scene = "console";
  panelAtRight = true;
  readonly panelAtRightByDefault = true;
  rightPanel = 0;
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(320);
  readonly coverRgb = new Uint8Array(6);
  readonly size = new SizeChooser();
  readonly machine: Genesis;
  constructor(machine: Genesis) {
    this.machine = machine;
  }

  cover(x: number, y: number) {
    return x < 0 || y < 0 || x >= SIDE || y >= SIDE ? 1 : 0;
  }
  tile(layer: number, x: number, y: number) {
    if (this.cover(x, y)) return 0;
    const rom = this.machine.rom;
    const chunk = u16(rom, (layer ? 0x6fbea : 0x6f3ea) + 2 * (Math.floor(y / 24) * 32 + Math.floor(x / 24)));
    const block = u16(rom, 0x78d18 + 128 * chunk + 16 * Math.floor((y % 24) / 3) + 2 * Math.floor((x % 24) / 3));
    return u16(rom, 0x703ea + 18 * block + 6 * (y % 3) + 2 * (x % 3)) & (layer ? 0x7fff : 0xffff);
  }
  private layout() {
    const reg = this.machine.vdp.reg;
    return (
      reg[2] === 0x30 &&
      reg[4] === 7 &&
      reg[11] === 0 &&
      reg[12] === 0x81 &&
      reg[16] === 1 &&
      reg[17] === 0x8e &&
      reg[18] === 0 &&
      overhead(this.machine.ram)
    );
  }
  ready(renderer: WideRenderer) {
    if (!this.layout() || isDark(this.machine) || renderer.mapMismatches(this, 1, 0) || renderer.mapMismatches(this, 0, 0)) return false;
    // The cursor is already in the 96 columns copied from the console. Suppress
    // its duplicate in the map that replaces those columns.
    const { vram, reg } = this.machine.vdp;
    const at = (reg[5] & 0x7e) << 9;
    this.spriteSet[0] = Number(u16(vram, at + 4) === 0x85fc && u16(vram, at + 6) === 128 + 224);
    this.spriteEntry[1] = -512;
    return true;
  }
  beforeFrame() {
    const m = this.machine,
      renderer = wideRenderer(m);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > 320 || this.viewHeight > 224) && this.layout();
    const size = this.size.step(want ? "wide" : "console", isDark(m), this.forceConsole);
    this.rightPanel = this.panelAtRight && size === "wide" ? 96 : 0;
    renderer.map = size === "wide" ? this : null;
    const x = u16(m.ram, 0x8648),
      y = u16(m.ram, 0x864a);
    this.originX.fill(x);
    this.originY.fill(y);
    this.scrollX.fill(-x);
    this.scrollY.fill(y);
    return showSize(this, m, renderer, size);
  }
}
export const wideView = (machine: Genesis) => new Valley(machine);
