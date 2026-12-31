import type { PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { el } from "../shared/dom.ts";
import { drewAlready } from "../shared/panelfit.ts";
import { drawWeapons, harmText, WEAPON_STYLE, type Arms } from "../shared/weaponcards.ts";

const PLANETS = ["Hydra", "Gorgon", "Seiren", "Haides", "Ellis"];

/**
 * The five weapon slots in the order the C button cycles them. Slots 0 and 1 are always held; their
 * bits in the weapon byte mean the upgrade (Sever, Lancer). Slots 2-4 are held when their bit is set.
 */
export function weaponName(slot: number, bits: number): string {
  if (slot === 0) return bits & 1 ? "Sever" : "Twin Shot";
  if (slot === 1) return bits & 2 ? "Lancer" : "Back Fire";
  return ["Wave", "Fire", "Hunter"][slot - 2] ?? "";
}

export function status(ram: Uint8Array) {
  const next = u32(ram, 0xf2b6);
  if (!next) return null;
  const stage = u16(ram, 0xf2a0);
  const bits = ram[0xf2bd];
  const held: string[] = [];
  for (let slot = 0; slot < 5; slot++) if (slot < 2 || bits & (1 << slot)) held.push(weaponName(slot, bits));
  return {
    place: PLANETS[stage] ?? "Stage " + (stage + 1),
    lives: u16(ram, 0xf2b4),
    score: u32(ram, 0xf2a4) * 10,
    next: next * 10,
    weapon: weaponName(u16(ram, 0xf2ba), bits),
    held,
  };
}

/**
 * The weapons in the game's own firing order (ROM table at $1954): what each does and the kinds of shot it
 * fires. A kind's harm is read from the ROM's shot table ($1FFA, 16 bytes a kind from kind 4, fifth word),
 * which a hit takes off the target's strength ($437A).
 */
const FIRES: Record<string, { does: string; kinds: number[] }> = {
  "Twin Shot": { does: "Two shots ahead", kinds: [4] },
  "Back Fire": { does: "Ahead and behind", kinds: [6, 7] },
  Sever: { does: "Lasers ahead", kinds: [5] },
  Lancer: { does: "Lasers ahead and behind", kinds: [8, 9] },
  Wave: { does: "Waves ahead", kinds: [10, 11] },
  Fire: { does: "Fire ahead, up and down", kinds: [4, 14, 15] },
  Hunter: { does: "Seeks targets", kinds: [18] },
};

function harm(ram: Uint8Array, rom: Uint8Array | null, kinds: number[]): string | null {
  // Only where the code that takes a hit off a target is the one that was read.
  if (!rom || rom.length < 0x80000 || u16(rom, 0x437e) !== 0x936a) return null;
  // The game adds half again in this case when it makes a shot ($1FD6).
  const more = ram[0xf1ed] & 0x80 && !u16(ram, 0xf29e);
  return harmText(
    kinds.map((kind) => {
      const base = u16(rom, 0x1ffa + (kind - 4) * 16 + 8);
      return more ? base + (base >> 1) : base;
    }),
  );
}

export function arms(ram: Uint8Array, rom: Uint8Array | null): Arms | null {
  if (!status(ram)) return null;
  const bits = ram[0xf2bd];
  const using = u16(ram, 0xf2ba);
  const cards = [0, 1, 2, 3, 4].map((slot) => {
    if (slot > 1 && !(bits & (1 << slot))) return { name: null, using: false, does: "", harm: null };
    const name = weaponName(slot, bits);
    return { name, using: slot === using, does: FIRES[name].does, harm: harm(ram, rom, FIRES[name].kinds) };
  });
  // Normal ($F10E zero) takes the weapon in use; Hard and Mania take every one ($41C2-$41E4).
  let gone = "";
  if (u16(ram, 0xf10e)) gone = bits ? "Every weapon you found" : "";
  else if (using > 1) gone = weaponName(using, bits);
  else if (bits & (1 << using)) gone = `${weaponName(using, bits)} (back to ${weaponName(using, 0)})`;
  const claws = u16(ram, 0xa802) === 1;
  const lost = [gone, claws ? "the claws" : ""].filter(Boolean).join(" and ");
  const kept = gone ? " With the Keep weapons Tweak, weapons stay." : "";
  return { cards, lost: lost ? `A lost ship takes: ${lost}.${kept}` : "A lost ship takes no weapon." };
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
        let box = root.querySelector<HTMLElement>(".tf3-status");
        if (!box) {
          box = el("div", "tf3-status");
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
          el("div", "", "Weapons"),
          weapons,
        );
      },
    },
    { id: "weapons", title: "Weapons", draw: (root, view, size) => drawWeapons(root, view && view.arms, size) },
  ],
  style: `${WEAPON_STYLE}
    .tf3-status {overflow:auto;height:100%;font-size:calc(4.5 * var(--mm));line-height:1.6;font-variant-numeric:tabular-nums}
    .tf3-status div {display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 1em}
    .tf3-status b {white-space:nowrap}
    .tf3-status ul {margin:0;padding-left:1em;list-style:none}
    .tf3-status li.on {font-weight:bold}`,
};
