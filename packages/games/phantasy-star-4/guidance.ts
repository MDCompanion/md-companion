// The player remembers these choices under this game's keys and applies them on startup.
import type { PanelDisplaySetting } from "../../companion-kit/src/pagepanels.ts";

export interface Guidance {
  quests: "journal" | "off" | "full";
  guidance: "off" | "next" | "full";
  abilities: "learned" | "ready" | "all";
}

export const choices: Guidance = { quests: "journal", guidance: "off", abilities: "learned" };
export const displayGuidance: PanelDisplaySetting[] = [
  {
    key: "phantasy-star-4.quests",
    label: "Quests",
    normal: "journal",
    choices: [
      { value: "journal", label: "Journal" },
      { value: "off", label: "Off" },
      { value: "full", label: "Full list (spoilers)" },
    ],
    hint: () => "Journal: the jobs you have accepted. Full list shows every job, its solution and reward.",
    changed: (v) => {
      choices.quests = v === "off" || v === "full" ? v : "journal";
    },
  },
  {
    key: "phantasy-star-4.guidance",
    label: "Guidance",
    normal: "off",
    choices: [
      { value: "off", label: "Off" },
      { value: "next", label: "Next goal" },
      { value: "full", label: "Full guide" },
    ],
    hint: () => "Next goal: a hint above the map. Full guide: destinations, route, chest totals and item solutions.",
    changed: (v) => {
      choices.guidance = v === "next" || v === "full" ? v : "off";
    },
  },
  {
    key: "phantasy-star-4.abilities",
    label: "Abilities",
    normal: "learned",
    choices: [
      { value: "learned", label: "Learned" },
      { value: "ready", label: "Ready combos" },
      { value: "all", label: "All" },
    ],
    hint: () => "Choose Ready combos for attacks you can combine now. All reveals future abilities, levels and every combination.",
    changed: (v) => {
      choices.abilities = v === "ready" || v === "all" ? v : "learned";
    },
  },
];
