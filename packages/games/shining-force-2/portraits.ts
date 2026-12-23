// Who a dialogue portrait shows, by its index. Source: the public disassembly SF2DISASM,
// `sf2enums.asm` ("enum Portraits"): portraits 0-29 are the force's members by member index,
// 47-51 the promoted looks of members 0, 7, 9, 5 and 6, 52 member 0 as a painting; the rest are
// the people below. Index 35 and 53-55 have no name there, so they stay "Portrait n".

import type { PanelView } from "./panels.ts";

const PROMOTED: Record<number, number> = { 47: 0, 48: 7, 49: 9, 50: 5, 51: 6, 52: 0 };

const PEOPLE: Record<number, string> = {
  30: "Elis",
  31: "Astral",
  32: "King of Granseal",
  33: "Merchant",
  34: "Priest",
  36: "Mitula",
  37: "Creed",
  38: "King Galam",
  39: "Galam",
  40: "Oddler",
  41: "Odd Eye",
  42: "Taros",
  43: "Zalbard",
  44: "Cameela",
  45: "Geshp",
  46: "Zeon",
};

/** The classes whose member has a portrait of their own once promoted. */
const PROMOTED_PORTRAIT: Record<number, number> = { 12: 47, 26: 48, 24: 49, 27: 50, 28: 51 };

/** The portrait of a member of a class, as the game picks it. */
export const memberPortrait = (member: number, classIndex: number): number => PROMOTED_PORTRAIT[classIndex] ?? member;

/** The force member a portrait shows, or null when it is not a member's. */
export function portraitMember(portrait: number): number | null {
  if (Number.isInteger(portrait) && portrait >= 0 && portrait < 30) return portrait;
  return PROMOTED[portrait] ?? null;
}

/** The name to show for a speaker: the player's own label, the member's name (as the game holds
 *  it, then the game's name table), the person's name, or "Portrait n". */
export function speakerName(view: Pick<PanelView, "labels" | "roster" | "names">, portrait: number | null): string {
  if (portrait === null) return "";
  const own = view.labels?.speaker?.[portrait];
  if (own) return own;
  const m = portraitMember(portrait);
  if (m !== null) {
    const name = view.roster?.find((r) => r.index === m)?.name || view.names?.ally?.[m];
    if (name) return name;
  }
  return PEOPLE[portrait] ?? `Portrait ${portrait}`;
}
