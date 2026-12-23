// Tweaks as the menu shows them: which are on, the rows, and the prompt asking to restart the game
// when one is changed while it plays. Pure functions, tested on their own.

import type { HouseRule, WideViewRules } from "../machine/src/game.ts";
import { oneOf } from "./menu.ts";

/** Settings that belong to one game (the wide view's and the house rules'); the rest are shared. */
export const PER_GAME_SETTINGS = new Set([
  "view",
  "zoom",
  "unexplored",
  "panelright",
  "worldZoom",
  "worldZoomLevel",
  "sprites",
  "slot",
  "skipOpening",
  "menuinput",
  "fastButton",
  "slowdown",
]);

/** What an answer to a file read means: "none" is nothing saved there (204), or no ROM (404); "failed" is not "none" and must never lead to writing over the file. */
export function readOutcome(status: number): "bytes" | "none" | "failed" {
  if (status === 204 || status === 404) return "none";
  return status >= 200 && status < 300 ? "bytes" : "failed";
}

/** Whether a saved choice has this tweak on. The stored key is `house.<id>`, and only "on" counts. */
export function houseSettingOn(settings: Record<string, string>, id: string): boolean {
  return settings[`house.${id}`] === "on";
}

/** One Tweaks row: the game's house rules, then its picture aid when it has one. */
export function tweakRows(
  rules: readonly HouseRule[],
  aid?: WideViewRules["aid"],
): { id: string; label: string; normal: string; changed: string; hint: string; choices: { value: string; label: string }[] }[] {
  const row = (
    id: string,
    label: string,
    normal: string,
    changed: string,
    hint: string,
    more: readonly { value: string; label: string }[] = [],
  ) => ({
    id,
    label,
    normal,
    changed,
    hint,
    choices: [{ value: "off", label: normal }, { value: "on", label: changed }, ...more.map((m) => ({ value: m.value, label: m.label }))],
  });
  const rows = rules.map((rule) => row(`house.${rule.id}`, rule.label, rule.normal, rule.changed, rule.hint, rule.more ?? []));
  if (aid) rows.push(row(`house.${aid.id}`, aid.label, aid.normal, aid.changed, aid.hint));
  return rows;
}

/**
 * A house setting as the page first shows it: the address, else the saved value, else off.
 * This is not a choice the player just made, so it never asks to set another tweak.
 */
export function loadedHouseValue(address: string | null, saved: string | null, allowed: readonly string[]): string {
  return oneOf(address ?? saved, allowed, "off");
}

/**
 * The prompt for a Tweaks choice, or null when that choice asks nothing or the other tweak
 * already holds the recommended value. The page asks it when the player leaves the row, not on
 * each step. The words are "Also set Battle rewards to x2? (recommended)" for Half.
 */
export function tweakPrompt(
  rules: readonly HouseRule[],
  settings: Record<string, string>,
  key: string,
  value: string,
): { title: string; key: string; value: string } | null {
  const rule = rules.find((r) => `house.${r.id}` === key);
  if (!rule) return null;
  const suggest = value === "on" ? rule.suggest : rule.more?.find((m) => m.value === value)?.suggest;
  if (!suggest) return null;
  const other = rules.find((r) => r.id === suggest.rule);
  if (!other) return null;
  if (settings[`house.${other.id}`] === suggest.value) return null;
  const label = suggest.value === "on" ? other.changed : (other.more?.find((m) => m.value === suggest.value)?.label ?? suggest.value);
  return { title: `Also set ${other.label} to ${label}? (recommended)`, key: `house.${other.id}`, value: suggest.value };
}

/**
 * The prompt owed when the player leaves a Tweaks row: the value the row holds then, if it
 * differs from the value focus arrived with and that value recommends another tweak. Null while
 * the player is still on the row (pass no arrival), when the value is unchanged, and when the
 * other tweak already holds the recommendation.
 */
export function settledPrompt(
  rules: readonly HouseRule[],
  settings: Record<string, string>,
  arrived: { key: string; value: string } | null,
): { title: string; key: string; value: string } | null {
  if (!arrived) return null;
  const value = settings[arrived.key] ?? "off";
  if (value === arrived.value) return null;
  return tweakPrompt(rules, settings, arrived.key, value);
}
