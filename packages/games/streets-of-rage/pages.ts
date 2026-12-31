// The second screen of Streets of Rage and Streets of Rage 3: Status, Foes, Moves and Fighters. Each game
// gives its sheet of figures and reads its own memory; the pages are drawn here.
import type { PagePanel, PagePanels, PanelLogic, PanelSetup, PanelSize } from "../../companion-kit/src/pagepanels.ts";
import { newKeyMap, newPadMap } from "../../player/controls.ts";
import { handsNow } from "../../player/hands.ts";
import { keyLabel, padButtonLabel, type Slots } from "../../player/keymap.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";

export interface Foe {
  /** Its place in the game's list, and the game's number for its kind. */
  slot: number;
  kind: number;
  name: string;
  left: number;
  /** The full strength, or null where the game keeps none: the most seen stands for it. */
  full: number | null;
  guardian: boolean;
  side: "left" | "right";
}

/** What a game reads from its memory: null outside a one-player street. */
export interface Read {
  fighter: number;
  /** The pad button for each word in braces of a move. */
  pad: Record<string, string>;
  foes: Foe[];
}
export interface Street extends Omit<Read, "foes"> {
  foes: (Foe & { full: number })[];
}
export interface View<S> {
  status: S;
  street: Street | null;
}

export interface Sheet {
  fighters: readonly string[];
  /** Each move, how it is made, and its harm by fighter. */
  moves: readonly { name: string; press: string; harm: readonly (number | string)[] }[];
  /** Rows of the Moves page with no harm figure: name, how, what it does. */
  also: readonly (readonly [string, string, string])[];
  /** Other figures of the Fighters page. */
  figures: readonly (readonly [string, readonly number[]])[];
  note: string;
  /** For the pad's buttons that are named in `press`: the game's own default places. */
  defaults?: { pad?: Slots; keys?: Slots };
  six?: boolean;
}

export function follower(read: (ram: Uint8Array) => Read | null): (ram: Uint8Array) => Street | null {
  const seen: { kind: number; full: number }[] = [];
  return (ram) => {
    const now = read(ram);
    if (!now) {
      seen.length = 0;
      return null;
    }
    for (let slot = 0; slot < seen.length; slot++) if (!now.foes.some((f) => f.slot === slot)) delete seen[slot];
    return {
      ...now,
      foes: now.foes.map((f) => {
        const old = seen[f.slot];
        const full = f.full ?? (old?.kind === f.kind ? Math.max(old.full, f.left) : f.left);
        seen[f.slot] = { kind: f.kind, full };
        return { ...f, full };
      }),
    };
  };
}

/** The player's own names for the pad's buttons; on glass the buttons carry their letters. */
function words(pad: Street["pad"], sheet: Sheet): Record<string, string> {
  const hands = handsNow();
  let label = (b: string): string => b;
  if (hands !== "touch") {
    const map = hands === "keys" ? newKeyMap(sheet.six, sheet.defaults?.keys) : newPadMap(sheet.defaults?.pad);
    try {
      map.load(localStorage.getItem(hands === "keys" ? "sfp.keys" : "sfp.pad"));
    } catch {
      // No storage: the app's own places.
    }
    const name = hands === "keys" ? keyLabel : padButtonLabel;
    label = (b) => name(map.get(b).find((code) => code) ?? "") || b;
  }
  return Object.fromEntries(Object.entries(pad).map(([word, b]) => [word, label(b)]));
}

function box(root: HTMLElement, view: unknown, size: PanelSize): HTMLElement | null {
  let b = root.querySelector<HTMLElement>(".sor-street");
  if (!b) {
    b = el("div", "sor-street");
    root.replaceChildren(b);
  }
  if (drewAlready(b, view, size)) return null;
  b.replaceChildren();
  return b;
}

const line = (tag: "td" | "th", ...cells: (string | number)[]): HTMLElement => {
  const row = el("tr", "");
  row.append(...cells.map((c) => el(tag, "", String(c))));
  return row;
};
const table = (...rows: HTMLElement[]): HTMLElement => {
  const t = el("table", "");
  t.append(...rows);
  return t;
};
const WAIT = "Enter a one-player stage.";

function pages<S>(status: PagePanel<S>, sheet: Sheet): PagePanel<View<S>>[] {
  return [
    { id: "status", title: "Status", draw: (root, v, size) => status.draw(root, v.status, size) },
    {
      id: "foes",
      title: "Foes",
      draw(root, { street }, size) {
        const b = box(root, street?.foes ?? null, size);
        if (!b) return;
        if (!street) return void b.append(el("p", "", WAIT));
        if (!street.foes.length) return void b.append(el("p", "", "No enemies in sight."));
        for (const f of street.foes) {
          const row = el("div", f.guardian ? "foe big" : "foe", "");
          const bar = el("progress", "");
          bar.max = f.full;
          bar.value = f.left;
          row.append(el("b", "", `${f.name}, ${f.side}`), bar, el("span", "", `${f.left} of ${f.full}`));
          b.append(row);
        }
      },
    },
    {
      id: "moves",
      title: "Moves",
      draw(root, { street }, size) {
        const named = street && words(street.pad, sheet);
        const b = box(root, street && [street.fighter, named], size);
        if (!b) return;
        if (!street || !named) return void b.append(el("p", "", WAIT));
        const how = (press: string) => press.replace(/\{(\w+)\}/g, (_, w: string) => named[w]);
        b.append(
          table(
            line("th", sheet.fighters[street.fighter], "Press", "Harm"),
            ...sheet.moves.map((m) => line("td", m.name, how(m.press), m.harm[street.fighter])),
            ...sheet.also.map(([name, press, does]) => line("td", name, how(press), does)),
          ),
        );
      },
    },
    {
      id: "fighters",
      title: "Fighters",
      draw(root, { street }, size) {
        const b = box(root, street?.fighter ?? -1, size);
        if (!b) return;
        const rows = [
          line("th", "", ...sheet.fighters),
          ...sheet.figures.map(([name, figures]) => line("td", name, ...figures)),
          ...sheet.moves.map((m) => line("td", m.name, ...m.harm)),
        ];
        if (street) for (const r of rows) r.children[street.fighter + 1].classList.add("mine");
        b.append(table(...rows), el("p", "", sheet.note));
      },
    },
  ];
}

/** The pages for one game. `opened` gives its reader, or null for a copy whose figures were not looked at. */
export function companion<S>(
  old: PagePanels<S>,
  status: (ram: Uint8Array) => S,
  sheet: Sheet,
  opened: (setup: PanelSetup) => ((ram: Uint8Array) => Read | null) | null,
): PagePanels<View<S>> {
  return {
    oneScreenTabs: { top: true },
    open(setup): PanelLogic<View<S>> {
      const read = opened(setup);
      const street = read ? follower(read) : () => null;
      return { observe: (ram) => ({ status: status(ram), street: street(ram) }), act() {} };
    },
    panels: pages(old.panels[0], sheet),
    first: "foes",
    style: `${old.style}.sor-street{overflow:auto;height:100%;font-size:calc(4.2 * var(--mm));font-variant-numeric:tabular-nums}.sor-street table{width:100%;border-collapse:collapse}.sor-street td,.sor-street th{text-align:left;padding:0 .3em;border-bottom:1px solid #4d6480}.sor-street .mine{color:#ffd21e}.sor-street .foe{display:flex;align-items:center;gap:.6em;margin:.2em 0}.sor-street .foe progress{flex:1;height:.8em;accent-color:#ff5a4a}.sor-street .big{font-size:1.8em;color:#ffd21e}`,
  };
}
