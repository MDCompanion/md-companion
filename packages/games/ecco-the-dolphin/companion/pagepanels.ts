// Ecco the Dolphin's panels: the level map and Status (air and health as bars and the level's name,
// status.ts), shown while the map is (Ecco swimming in a level); both from
// shared/eccostatuspanel.ts, fed by the game module's watcher (map.ts) and work RAM.

import { eccoStatusPanels } from "../../shared/eccostatuspanel.ts";
import { swimMap, SWIM_STYLE } from "./swimmap.ts";
import { ECCO_MAP } from "../map.ts";
import { statusOf } from "../status.ts";
import { ECCO_PANEL_STYLE } from "./panelstyle.ts";

const base = eccoStatusPanels(ECCO_MAP, statusOf, ECCO_PANEL_STYLE);
export const pagePanels = {
  ...base,
  style: base.style + SWIM_STYLE,
  panels: [ECCO_PANEL_STYLE.wrap(swimMap), base.panels[1]],
};
