// Starflight's panels on a panel surface (packages/standalone/panelpage.ts: the second screen, the
// Companion column beside the game, the layer over it): one panel at a time, drawn by screen/. The
// panels of deskpanels.ts are for the PC page beside the game (page.ts).

import type { PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { openPageCompanion } from "../pagecompanion.ts";
import type { SessionView } from "../session.ts";
import { STYLE, deskPanels, followPanel } from "./deskpanels.ts";
import { STARFLIGHT_PANEL_STYLE as LOOK } from "./panelstyle.ts";
import { DISPLAY_SETTINGS } from "./paneltext.ts";
import { bridgeScreen } from "./screen/bridge.ts";
import { SCREEN_STYLE } from "./screen/look.ts";
import { logScreen } from "./screen/log.ts";
import { mapLabel, mapScreen } from "./screen/map.ts";
import { missionScreen } from "./screen/mission.ts";
import { planetsScreen } from "./screen/planets.ts";
import { fightScreen, shipScreen } from "./screen/ship.ts";

export { closeRecap, noteCampaign, openRecap, recapShown, recapTabChange } from "./recapcard.ts";
export { STYLE, deskPanels, followPanel };

const bridge = LOOK.wrap(bridgeScreen);
// Distinct scenes share the same orders. A manual choice lasts until the next kind of flight.
const system = { ...bridge, id: "flight" };
const orbit = { ...bridge, id: "orbit" };
const doors = { ...bridge, id: "doors", title: "Doors" };
const mission = LOOK.wrap(missionScreen);
const ship = LOOK.wrap(shipScreen);
const fight = LOOK.wrap(fightScreen);

export const pagePanels: PagePanels<SessionView> = {
  observe: (context) => openPageCompanion(context),
  style: STYLE + SCREEN_STYLE + LOOK.css,
  // Keep the original ids for links and saved layouts. Map stays available beside the changing station.
  panels: [
    LOOK.wrap({ ...mapScreen, tabLabel: mapLabel }),
    bridge,
    { ...mission, menuOnly: "reference" },
    { ...LOOK.wrap(planetsScreen), menuOnly: "reference" },
    { ...LOOK.wrap(logScreen), menuOnly: "reference" },
    { ...ship, menuOnly: "reference" },
  ],
  context: {
    slot: bridge.id,
    current(v) {
      const panel = followPanel(v);
      if (panel === "bridge") return doors;
      if (panel === "goals") return mission;
      if (panel === "ship") return v.state?.combat ? fight : ship;
      const loc = v.state?.location;
      if (loc?.class === "surface") return ship;
      if (loc?.class === "system") return loc.inOrbit ? orbit : system;
      return bridge;
    },
    focus(v) {
      const panel = followPanel(v);
      return !panel || panel === "map" ? mapScreen.id : bridge.id;
    },
  },
  follow: followPanel,
  displaySettings: [LOOK.display, ...DISPLAY_SETTINGS],
  dress: (p) => LOOK.wrap(p),
  // On a planet's surface the wide view puts the game's gauge 10 to 16 game pixels from the right
  // edge (the renderer keeps a moved panel's distance from its nearest edge): the squares that open
  // the panels over the game keep clear of it, in every scene, so they never jump.
  oneScreenTabs: { inset: 18 },
};
