// When "Last time" is on show, shared by the PC page and the panel surface: offered by itself once
// after a break, closed by the player or by turning to another panel; and what is forgotten when
// another playthrough comes on show.

import type { Recap } from "../core/session/recap.ts";
import type { SessionView } from "../session.ts";
import { RECAP_AFTER_MS } from "./html/recap.ts";
import { keep, read, ui } from "./panelstate.ts";
import { forgetOpened } from "./screen/state.ts";

let shownCampaign: string | null | undefined;
let recapOpen: { key: string | null; recap: Recap | null } | null = null;
/** The "Last time" card on show, or null. */
export function recapShown(): { recap: Recap | null } | null {
  return recapOpen;
}
export function openRecap(views: SessionView): void {
  const r = views.campaign.recap;
  recapOpen = { key: r ? views.campaign.campaign + "@" + r.end : null, recap: r };
}
export function closeRecap(): void {
  if (recapOpen?.key) keep("sfc.recapSeen", recapOpen.key); // dismissed: not offered again for this session
  recapOpen = null;
}
const drawnHere = new WeakMap<object, string>();
/** A surface draws every tab into one root: when it now draws another panel there, the player moved on, so the card closes as Close does. */
export function recapTabChange(root: object, id: string): void {
  const before = drawnHere.get(root);
  drawnHere.set(root, id);
  if (before !== undefined && before !== id) closeRecap();
}
/** True when another playthrough (or none) has come on show since the last call: the page forgets what was open. */
export function noteCampaign(views: SessionView): boolean {
  const c = views.campaign;
  if (c.campaign === shownCampaign) return false;
  shownCampaign = c.campaign;
  ui.objOpen.clear();
  ui.objConfirm = null;
  ui.selLead = null;
  ui.editingNote = null;
  ui.openMessages.clear();
  ui.openSystems.clear();
  ui.openPlanets.clear();
  ui.tip = null;
  ui.picked = null;
  forgetOpened();
  recapOpen = null;
  // Offered by itself once per return: after a break of an hour or more, unless told not to, or already closed here.
  const r = c.recap;
  if (c.campaign && r && ui.recapAuto && r.awayMs >= RECAP_AFTER_MS && read("sfc.recapSeen") !== c.campaign + "@" + r.end) openRecap(views);
  return true;
}
