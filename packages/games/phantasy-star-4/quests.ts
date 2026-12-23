// The Hunters' Guild's eight jobs: which are open, taken, done and paid, and what to do next in
// each. The flags that open, close and end a job and the rewards are the cartridge's own table
// (HuntersGuildData in the public disassembly, ps4disasm: eight bytes a job at $71D74, the rewards in
// thousands of meseta at $71DB4); the steps between are story flags named there, in our own words here.

import { storyFlag } from "./goals.ts";
import { BAG, BAG_SIZE } from "./sheets.ts";

const JOBS = 0x71d74;
const REWARDS = 0x71db4;

/** later: not offered yet; open: at the guild; taken: under way; paid: all done; gone: no longer offered. */
export type QuestState = "later" | "open" | "taken" | "paid" | "gone";
export interface QuestView {
  name: string;
  state: QuestState;
  /** What to do next, or when it opens. */
  next: string;
  /** In meseta; 0 for a job that pays nothing. */
  reward: number;
}

interface Job {
  name: string;
  opens: string;
  /** Each step with the flag that ends it; `item`: only while this is not in the bag yet. */
  steps: { flag: number; text: string; item?: number }[];
}
const SHORTCAKE = 0x91;
const PEROLYMATE = 0x93;
const ALIS_SWORD = 0x8a;

const HYDROFOIL = "Opens once you have the Hydrofoil.";
const JOB: readonly Job[] = [
  {
    name: "The Ranch Owner",
    opens: "Opens once Alys is with you.",
    steps: [
      { flag: 0x1a, text: "Talk to the ranch owner in Mile." },
      { flag: 0x1b, text: "Beat the giant sand worm at the ranch in Mile. It is very strong: come back later if it is too much." },
    ],
  },
  {
    name: "Tinkerbell's Dog",
    opens: "Opens once you have the Land Rover.",
    steps: [
      { flag: 0x1f, text: "Talk to Rocky's owner at their house in Aiedo." },
      { flag: 0x24, text: "Buy a Shortcake at the bakery in Aiedo.", item: SHORTCAKE },
      { flag: 0x24, text: "Find Rocky the dog with the Shortcake: look in Termi, Krup and Monsen." },
    ],
  },
  {
    name: "Missing Student",
    opens: "Opens after the fight with Zio in Nurvus.",
    steps: [
      { flag: 0x27, text: "Talk to the dorm owner in Piata." },
      { flag: 0x28, text: "Find the student in the church in Kadary." },
      { flag: 0x29, text: "She is sick: buy a Perolymate in Termi.", item: PEROLYMATE },
      { flag: 0x29, text: "Take the Perolymate to the old man in the inn in Kadary." },
      { flag: 0x2a, text: "Talk to the student in the inn in Kadary." },
    ],
  },
  {
    name: "Fissure of Fear",
    opens: "Opens after the fight with Zio in Nurvus.",
    steps: [
      { flag: 0x2d, text: "Talk to Tallas' mother in Monsen." },
      { flag: 0x2e, text: "Go down the crevice in Monsen." },
      { flag: 0x2f, text: "Beat the Fract Ooze at the bottom of the crevice and save Tallas." },
    ],
  },
  {
    name: "Stain in Life",
    opens: HYDROFOIL,
    steps: [
      { flag: 0x79, text: "Talk to the girls' mother in Uzo." },
      { flag: 0x7a, text: "Find the two girls in the prison in Aiedo." },
      { flag: 0x7b, text: "Ask the prison guard in Aiedo about their bail." },
      { flag: 0x7c, text: "Pay the girls' bail to the guard in Aiedo." },
      { flag: 0x7d, text: "Fetch the girls from their cell in Aiedo." },
    ],
  },
  {
    name: "The Dying Boy",
    opens: HYDROFOIL,
    steps: [
      { flag: 0xa9, text: "Talk to Culvers in Torinco." },
      { flag: 0xaa, text: "Buy the copy of Alis' Sword in Termi.", item: ALIS_SWORD },
      { flag: 0xaa, text: "Take Alis' Sword to the sick boy in Torinco." },
      { flag: 0xab, text: "Talk to Culvers in Torinco again." },
    ],
  },
  {
    name: "Man with a Twist",
    opens: HYDROFOIL,
    steps: [
      { flag: 0xae, text: "Talk to Sekreas in Torinco." },
      { flag: 0xaf, text: "Beat King Rappy in the Rappy Cave." },
    ],
  },
  {
    name: "Silver Soldier",
    opens: HYDROFOIL,
    steps: [
      { flag: 0xb2, text: "Go to Zema and fight the machines there." },
      { flag: 0xb3, text: "Talk to the old man in Zema." },
      { flag: 0xb4, text: "Go to Vahal Fort." },
      { flag: 0xb6, text: "Go through Vahal Fort and beat the Dominators." },
    ],
  },
];

export interface JournalEntry {
  name: string;
  status: "In progress" | "Ready to report" | "Finished";
}

/** A job being offered is not evidence that the player knows about it. Rebuild from this save alone. */
export function journalOf(rom: Uint8Array, ram: Uint8Array): JournalEntry[] {
  const entries: JournalEntry[] = [];
  for (const [i, job] of JOB.entries()) {
    const flag = (offset: number) => storyFlag(ram, rom[JOBS + i * 8 + offset]!);
    if (flag(2)) entries.push({ name: job.name, status: "Finished" });
    else if (flag(1)) entries.push({ name: job.name, status: "Ready to report" });
    else if (flag(0) && !flag(7)) entries.push({ name: job.name, status: "In progress" });
  }
  return entries.sort((a, b) => Number(a.status === "Finished") - Number(b.status === "Finished"));
}

/** The eight jobs in the guild's own order. */
export function questsOf(rom: Uint8Array, ram: Uint8Array): QuestView[] {
  const bag = ram.subarray(BAG, BAG + BAG_SIZE);
  return JOB.map((job, i): QuestView => {
    const [taken, done, paid, , , , opens, closes] = rom.subarray(JOBS + i * 8, JOBS + i * 8 + 8) as unknown as number[];
    const has = (flag: number | undefined) => storyFlag(ram, flag!);
    const about = { name: job.name, reward: rom[REWARDS + i]! * 1000 };
    if (has(paid)) return { ...about, state: "paid", next: "Done." };
    if (has(done)) return { ...about, state: "taken", next: "Go back to the Hunters' Guild in Aiedo to finish the job." };
    if (has(closes)) return { ...about, state: "gone", next: "No longer offered." };
    if (!has(taken))
      return has(opens)
        ? { ...about, state: "open", next: "Take it at the Hunters' Guild in Aiedo." }
        : { ...about, state: "later", next: job.opens };
    const step = job.steps.find((s) => !has(s.flag) && !(s.item && bag.includes(s.item)));
    return { ...about, state: "taken", next: step?.text ?? "Go back to the Hunters' Guild in Aiedo to finish the job." };
  });
}
