// Ecco: The Tides of Time's panels: the level map and Status (air and health as bars and the
// level's name, status.ts), shown while the map is (Ecco swimming in a level); both from
// shared/eccostatuspanel.ts, fed by the game module's watcher (map.ts) and work RAM.

import { eccoStatusPanels } from "../../shared/eccostatuspanel.ts";
import { TIDES_MAP } from "../map.ts";
import { statusOf } from "../status.ts";
import { TIDES_PANEL_STYLE } from "./panelstyle.ts";

export const pagePanels = eccoStatusPanels(TIDES_MAP, statusOf, TIDES_PANEL_STYLE);
