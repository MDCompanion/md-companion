import type { PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import { drawWeapons, harmText, WEAPON_STYLE, type Arms } from "../shared/weaponcards.ts";

/**
 * Each view's six weapon slots, in the order the switch buttons cycle them. Slots 0 and 1 are always
 * held, and their flag means the upgrade that replaces them; slots 2-5 are held when their flag is set.
 */
const WEAPONS = [
  ["Twin Shot", "Back Fire", "Laser", "Wide Shot", "Five Wave", "Destroy", "Clash", "Hunter"],
  ["Twin Shot", "Back Fire", "Laser", "Mega Flash", "Wave Shot", "Side Blaster", "Nova", "Hunter"],
];

/** The name of a slot of the top view (0) or side view (1), given that view's six flag bytes. */
export function weaponName(view: number, slot: number, flags: ArrayLike<number>): string {
  const names = WEAPONS[view];
  if (slot < 2) return flags[slot] ? names[slot + 2] : names[slot];
  return names[slot + 2] ?? "";
}

export function status(ram: Uint8Array) {
  const stage = u16(ram, 0x981a);
  const view = u16(ram, 0x9a38);
  if (stage < 1 || stage > 5 || view > 1) return null;
  const flags = ram.subarray(view ? 0x99f6 : 0x99ea, (view ? 0x99f6 : 0x99ea) + 6);
  const held: string[] = [];
  for (let slot = 0; slot < 6; slot++) if (slot < 2 || flags[slot]) held.push(weaponName(view, slot, flags));
  return {
    place: `Stage ${stage}, ${view ? "side view" : "top view"}`,
    lives: u16(ram, 0x981c),
    score: u32(ram, 0x9808) * 10,
    next: u32(ram, 0x981e) * 10,
    claws: u16(ram, view ? 0x9a04 : 0x9a00),
    weapon: weaponName(view, u16(ram, view ? 0x99f4 : 0x99e8), flags),
    held,
  };
}

/**
 * What each weapon of the two views does (empty where it was not seen clearly), and the kinds of shot it fires ($02 of a shot's record; the
 * forward shot, kind 1, goes with most). A kind's harm is the word the game takes off the target ($4BD2),
 * from the table it names itself.
 */
const FIRES: Record<string, { does: string; kinds: number[] }>[] = [
  {
    "Twin Shot": { does: "Two shots ahead", kinds: [1, 2] },
    "Back Fire": { does: "Ahead and behind", kinds: [1, 2] },
    Laser: { does: "Strong laser ahead", kinds: [1, 3] },
    "Wide Shot": { does: "Ahead, angled and behind", kinds: [1, 2] },
    "Five Wave": { does: "Five ways at once", kinds: [1, 4] },
    Destroy: { does: "", kinds: [1, 2] },
    Clash: { does: "", kinds: [1, 6] },
    Hunter: { does: "Seeks targets", kinds: [5] },
  },
  {
    "Twin Shot": { does: "Shots ahead", kinds: [1] },
    "Back Fire": { does: "Ahead and behind", kinds: [1, 2] },
    Laser: { does: "", kinds: [6] },
    "Mega Flash": { does: "Ahead and four angles", kinds: [4] },
    "Wave Shot": { does: "Ahead, with angled waves", kinds: [1, 9, 10] },
    "Side Blaster": { does: "", kinds: [1, 11, 12] },
    Nova: { does: "Ahead, with shots behind", kinds: [1, 3] },
    Hunter: { does: "Seeks targets", kinds: [5] },
  },
];

function harm(rom: Uint8Array | null, kinds: number[]): string | null {
  if (!rom || rom.length < 0x80000) return null;
  // `movea.l #table,a2` before the hit: the US release, then the Japanese one.
  const at = [0x4c02, 0x4bfc].find((a) => u16(rom, a) === 0x247c);
  if (at === undefined) return null;
  const table = u32(rom, at + 2);
  return table < 0x10000 ? harmText(kinds.map((kind) => u16(rom, table + kind * 2))) : null;
}

export function arms(ram: Uint8Array, rom: Uint8Array | null): Arms | null {
  if (!status(ram)) return null;
  const view = u16(ram, 0x9a38);
  const flags = ram.subarray(view ? 0x99f6 : 0x99ea, (view ? 0x99f6 : 0x99ea) + 6);
  const using = u16(ram, view ? 0x99f4 : 0x99e8);
  const cards = [0, 1, 2, 3, 4, 5].map((slot) => {
    if (slot > 1 && !flags[slot]) return { name: null, using: false, does: "", harm: null };
    const name = weaponName(view, slot, flags);
    return { name, using: slot === using, does: FIRES[view][name].does, harm: harm(rom, FIRES[view][name].kinds) };
  });
  // A death clears this view's weapon flags, its choice and its Claws.
  const lost = [flags.some(Boolean) ? "every weapon picked up here" : "", u16(ram, view ? 0x9a04 : 0x9a00) ? "the Claws" : ""]
    .filter(Boolean)
    .join(" and ");
  return {
    cards,
    lost: lost ? `A lost ship takes: ${lost}. With the Weapons after a death Tweak, they stay.` : "A lost ship takes no weapon.",
  };
}

type View = (NonNullable<ReturnType<typeof status>> & { arms: Arms }) | null;

export const pagePanels: PagePanels<View> = {
  oneScreenTabs: { top: true },
  open: ({ rom }) => ({
    observe(ram) {
      const now = status(ram);
      return now && { ...now, arms: arms(ram, rom)! };
    },
  }),
  panels: [
    {
      id: "status",
      title: "Status",
      draw(root, view, size) {
        let box = root.querySelector<HTMLElement>(".tf2-status");
        if (!box) {
          box = el("div", "tf2-status");
          root.replaceChildren(box);
        }
        if (drewAlready(box, view, size)) return;
        if (!view) {
          box.replaceChildren(el("div", "", "Enter a stage."));
          return;
        }
        function row(label: string, value: string) {
          const line = el("div", "", label);
          line.append(el("b", "", value));
          return line;
        }
        const weapons = el("ul");
        for (const name of view.held)
          weapons.append(el("li", name === view.weapon ? "on" : "", name === view.weapon ? name + " (in use)" : name));
        box.replaceChildren(
          el("b", "", view.place),
          row("Lives", String(view.lives)),
          row("Score", view.score.toLocaleString("en-US")),
          row("Next life at", view.next.toLocaleString("en-US")),
          row("Claws", String(view.claws)),
          el("div", "", "Weapons"),
          weapons,
        );
      },
    },
    { id: "weapons", title: "Weapons", draw: (root, view, size) => drawWeapons(root, view && view.arms, size) },
  ],
  style: `${WEAPON_STYLE}
    .tf2-status {overflow:auto;height:100%;font-size:calc(4.5 * var(--mm));line-height:1.6;font-variant-numeric:tabular-nums}
    .tf2-status div {display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 1em}
    .tf2-status b {white-space:nowrap}
    .tf2-status ul {margin:0;padding-left:1em;list-style:none}
    .tf2-status li.on {font-weight:bold}`,
};
