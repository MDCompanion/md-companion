// Streets of Rage 2 on the second screen: Status, and what the Foes, Moves and Fighters pages show. Reads work RAM only.
import type { PagePanel, PagePanels, PanelLogic, PanelSetup, PanelSize, PanelTools } from "../../companion-kit/src/pagepanels.ts";
import { newKeyMap, newPadMap } from "../../player/controls.ts";
import { handsNow } from "../../player/hands.ts";
import { keyLabel, padButtonLabel } from "../../player/keymap.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import { type Box, Sheet } from "../shared/sheet.ts";
import { panel } from "../streets-of-rage/panel.ts";
import { CHOICE, fighterOf, foesOf, inHand, onGround, PLAYERS, sceneNow, STREET, toNextLife } from "./facts.ts";
import { type Buttons, drawFighters, drawFoes, drawMoves, type FoesView, type Side } from "./pages.ts";
import { TWO_PLAYER_ADDR, P2_LIVES_ADDR } from "./wideview.ts";

export function status(ram: Uint8Array) {
  const lives = u16(ram, 0xef82);
  if (u16(ram, TWO_PLAYER_ADDR) || u16(ram, P2_LIVES_ADDR) !== 65535 || lives === 65535 || !u16(ram, 0xef80)) return null;
  const missing = toNextLife(ram, PLAYERS[0]);
  return {
    lives: lives + 1,
    health: u16(ram, 0xef80),
    score: Number((u32(ram, 0xef96) >>> 8).toString(16)),
    next: missing === null ? "No more" : `${missing} points`,
    special: "8 HP normally",
  };
}

export interface View {
  status: ReturnType<typeof status>;
  /** The fighters under the players' marks while they choose, or null. */
  choosing: number[] | null;
  street: FoesView | null;
}

/** The player's answer to "How to beat it", kept between sessions. */
const KEPT = "help.json";
const GONE = 0xffff;

function sidesOf(ram: Uint8Array): Side[] {
  return PLAYERS.flatMap((base, player) =>
    u16(ram, base) && u16(ram, base + 0x82) !== GONE ? [{ player, fighter: fighterOf(ram, base), weapon: inHand(ram, base) }] : [],
  );
}

export function openStatus({ kept, keep }: PanelSetup): PanelLogic<View> {
  let help = kept[KEPT] === true;
  /** Who stood in each place of the game's list, and the most strength seen there: the game keeps no full figure. */
  const seen: { who: string; full: number }[] = [];
  return {
    observe(ram) {
      const scene = sceneNow(ram);
      const sides = scene === STREET ? sidesOf(ram) : [];
      const foes = scene === STREET ? foesOf(ram) : [];
      for (let slot = 0; slot < 6; slot++) if (!foes.some((f) => f.slot === slot)) delete seen[slot];
      const full = foes.map((f) => {
        const old = seen[f.slot];
        const most = old?.who === f.who ? Math.max(old.full, f.left) : f.left;
        seen[f.slot] = { who: f.who, full: most };
        return { ...f, full: most };
      });
      return {
        status: status(ram),
        choosing: scene === CHOICE ? PLAYERS.slice(0, u16(ram, TWO_PLAYER_ADDR) ? 2 : 1).map((base) => fighterOf(ram, base)) : null,
        street: sides.length ? { foes: full, sides, ground: onGround(ram), help } : null,
      };
    },
    act(action) {
      const a = action as { help?: unknown } | null;
      if (typeof a?.help !== "boolean") return;
      help = a.help;
      keep(KEPT, help);
    },
  };
}

/** The player's own buttons in words. */
export function buttonWords(): Buttons {
  const hands = handsNow();
  if (hands === "touch") return { A: "Special", B: "Attack", C: "Jump", X: "Behind", Y: "" };
  const map = hands === "keys" ? newKeyMap() : newPadMap();
  try {
    map.load(localStorage.getItem(hands === "keys" ? "sfp.keys" : "sfp.pad"));
  } catch {
    // No storage: the app's own places.
  }
  const label = hands === "keys" ? keyLabel : padButtonLabel;
  const word = (b: string) => label(map.get(b).find((code) => code) ?? "");
  return { A: word("A") || "A", B: word("B") || "B", C: word("C") || "C", X: word("X"), Y: word("Y") };
}

const taps = new WeakMap<HTMLElement, (x: number, y: number) => void>();
/** A page that is one picture of plain pixels. `draw` gives its button, if it has one. */
function picture(root: HTMLElement, view: unknown, size: PanelSize, draw: (s: Sheet, unit: number) => Box | null, tap?: () => void): void {
  const dpr = globalThis.devicePixelRatio || 1;
  const [w, h] = [Math.floor(size.width * dpr), Math.floor(size.height * dpr)];
  if (w < 1 || h < 1) return;
  let canvas = root.querySelector<HTMLCanvasElement>("canvas.sor-page");
  if (!canvas) {
    const made = (canvas = el("canvas", "sor-page"));
    made.addEventListener("click", (e) => {
      const at = made.getBoundingClientRect();
      const now = globalThis.devicePixelRatio || 1;
      taps.get(made)?.((e.clientX - at.left) * now, (e.clientY - at.top) * now);
    });
    root.replaceChildren(made);
  }
  if (drewAlready(canvas, [view, dpr], size)) return;
  const sheet = new Sheet(w, h);
  const b = draw(sheet, size.mm * dpr);
  taps.set(canvas, (x, y) => {
    if (b && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) tap?.();
  });
  canvas.width = w;
  canvas.height = h;
  canvas.style.width = `${w / dpr}px`;
  canvas.style.height = `${h / dpr}px`;
  canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(sheet.px.buffer), w, h), 0, 0);
}
const note = (root: HTMLElement): void => {
  root.replaceChildren(el("div", "street-status", "Enter a stage."));
};

const old = panel(status);
const pages: PagePanel<View>[] = [
  {
    id: "status",
    title: "Status",
    draw: (root, view, size) => old.panels[0].draw(root, view.status, size),
  },
  {
    id: "foes",
    title: "Foes",
    draw(root, { street }, size, tools?: PanelTools) {
      if (!street) return note(root);
      picture(
        root,
        street,
        size,
        (s, unit) => drawFoes(s, street, unit),
        () => tools?.act({ help: !street.help }),
      );
    },
  },
  {
    id: "moves",
    title: "Moves",
    draw(root, { street }, size) {
      if (!street) return note(root);
      const buttons = buttonWords();
      picture(root, [street.sides, buttons], size, (s, unit) => {
        drawMoves(s, street.sides, buttons, unit);
        return null;
      });
    },
  },
  {
    id: "fighters",
    title: "Fighters",
    draw(root, { street, choosing }, size) {
      const chosen = choosing ?? street?.sides.map((p) => p.fighter) ?? [];
      picture(root, chosen, size, (s, unit) => {
        drawFighters(s, chosen, unit);
        return null;
      });
    },
  },
];

export const pagePanels: PagePanels<View> = {
  oneScreenTabs: { top: true },
  open: openStatus,
  panels: pages,
  first: "foes",
  follow: ({ choosing, street }) => (choosing ? "fighters" : street?.foes.length ? "foes" : null),
  style: `${old.style}.sor-page{display:block}`,
};
