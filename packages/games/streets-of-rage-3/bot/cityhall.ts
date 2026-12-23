// Spoilers. Route to the City Hall branch of the last stage.
// https://strategywiki.org/wiki/Streets_of_Rage_3/Walkthrough
// https://gamefaqs.gamespot.com/genesis/586496-streets-of-rage-3/faqs/10594
// https://gamefaqs.gamespot.com/genesis/586496-streets-of-rage-3/cheats
// 1. Go left past the three robots to the lift.
// 2. For City Hall, let the rescue timer expire. For the other route,
// go down twice, breaking the switch in the middle room on each floor,
// then return up one floor and go right to rescue the Chief.
// 3. Defeat Jet on the roof to reach the last stage.
import { P1_ACTIVE, P1_STATE_ADDR, P2_STATE_ADDR, P2_INACTIVE } from "../wideview.ts";
import { u16 } from "../../shared/bytes.ts";
import type { Genesis } from "../../../machine/src/genesis.ts";
type Tap = (button: string, delay?: number) => void;
type Run = (count: number, button?: string) => void;

// Stage select via Options. Source: https://gamefaqs.gamespot.com/genesis/586496-streets-of-rage-3/answers/55143-how-to-do-stage-code-it-did-not-work-
export function stageSelect(tap: Tap, run: Run, japan = false) {
  run(360);
  for (let j = 0; j < (japan ? 4 : 5); j++) {
    run(6, "Start");
    run(100);
  }
  for (let j = 0; j < 3; j++) tap("Down");
  run(8, "Up+B");
  run(6, "Up+B+C");
  run(150);
  for (let j = 0; j < 6; j++) tap("Down");
}
export function enterStage(g: Genesis, k: number, tap: Tap, run: Run) {
  for (let j = 0; j < k; j++) tap("Right");
  tap("Down");
  tap("C", 190);
  tap("Up");
  tap("Up");
  for (let j = 0; j < 12; j++) {
    if (u16(g.ram, P1_STATE_ADDR) === P1_ACTIVE && u16(g.ram, P2_STATE_ADDR) === P2_INACTIVE) break;
    tap("Start", 75);
  }
  run(400);
}
