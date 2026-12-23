// Tweaks as patches on the running game (tweaks.ts says what each is): before every frame the one
// patch a setting names goes on and the rule's others come off. A patch that does not fit this
// version of the game is refused once, said, and left off.

import type { HouseRule } from "../machine/src/game.ts";
import type { Genesis } from "../machine/src/genesis.ts";
import type { RomPatch } from "../machine/src/patch.ts";
import type { PlayerState } from "./state.ts";

export interface TweakPatchParts {
  state: PlayerState;
  settings: Record<string, string>;
  houseRules: HouseRule[];
  log: (text: string) => void;
  say: (text: string, ms?: number) => void;
}

export function tweakPatches({ state, settings, houseRules, log, say }: TweakPatchParts) {
  /** House rules whose patch the ROM refused (another version of the game), with the reason; they stay off. */
  const houseRefused = new Map<string, string>();
  /** The patch each rule uses on the ROM as loaded (`HouseRule.patchFor`, else `patch`), chosen once per ROM. */
  const housePatches = new WeakMap<Uint8Array, Map<string, RomPatch>>();
  const housePatch = (rule: HouseRule, loaded: Uint8Array): RomPatch => {
    let chosen = housePatches.get(loaded);
    if (!chosen) housePatches.set(loaded, (chosen = new Map()));
    if (!chosen.has(rule.id)) chosen.set(rule.id, (rule.patchFor ? rule.patchFor(loaded) : null) ?? rule.patch);
    return chosen.get(rule.id)!;
  };
  /** One further choice's patch for this ROM, cached beside the "on" patch. */
  const morePatch = (rule: HouseRule, value: string, loaded: Uint8Array): RomPatch | null => {
    const extra = rule.more?.find((m) => m.value === value);
    if (!extra) return null;
    let chosen = housePatches.get(loaded);
    if (!chosen) housePatches.set(loaded, (chosen = new Map()));
    const key = `${rule.id}:${value}`;
    if (!chosen.has(key)) chosen.set(key, (extra.patchFor ? extra.patchFor(loaded) : null) ?? extra.patch);
    return chosen.get(key)!;
  };
  /**
   * Puts the one patch the setting names on the machine and takes the rule's others off. Called
   * before every frame, so a change in the menu takes effect at once, and a new machine (power
   * cycle) or a loaded state runs as the settings say: patches are not part of saved states.
   * A patch the processor is inside at this moment ("busy") is tried again before the next frame.
   * A rule without further choices is still "off" or "on", so a saved "on" means what it meant.
   */
  const syncHouseRules = (m: Genesis) => {
    for (const rule of houseRules) {
      if (houseRefused.has(rule.id)) continue;
      const value = settings[`house.${rule.id}`];
      const options: { value: string; label: string; patch: RomPatch | null }[] = [
        { value: "off", label: rule.normal, patch: null },
        { value: "on", label: rule.changed, patch: state.rom ? housePatch(rule, state.rom) : rule.patch },
        ...(rule.more ?? []).map((extra) => ({
          value: extra.value,
          label: extra.label,
          patch: state.rom ? morePatch(rule, extra.value, state.rom) : extra.patch,
        })),
      ];
      const selected = options.find((o) => o.value === value) ?? options[0];
      let blocked = false;
      let removed = false;
      const refuse = (result: string) => {
        houseRefused.set(rule.id, result);
        log(`tweak ${rule.id} refused: ${result}`);
        say(`${rule.label}: not available for this version of the game.`, 6000);
      };
      for (const option of options) {
        if (!option.patch || option.patch.id === selected.patch?.id || !m.hasPatch(option.patch.id)) continue;
        const result = m.removePatch(option.patch.id);
        if (result === "busy") blocked = true;
        else if (result === "done") removed = true;
        else if (result !== "already") refuse(result);
      }
      if (blocked || houseRefused.has(rule.id)) continue;
      if (!selected.patch) {
        if (removed) log(`tweak ${rule.id}: ${selected.label}`);
        continue;
      }
      if (m.hasPatch(selected.patch.id)) continue;
      const result = m.applyPatch(selected.patch);
      if (result === "done") log(`tweak ${rule.id}: ${selected.label}`);
      else if (result !== "busy" && result !== "already") refuse(result);
    }
  };
  return { houseRefused, syncHouseRules };
}
