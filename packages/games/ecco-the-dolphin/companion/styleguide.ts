import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { ECCO_STYLE } from "../gamestyle.ts";
import { ECCO_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Ecco the Dolphin",
  facts: ECCO_STYLE,
  text: ECCO_PANEL_TEXT,
  capitalsOnly: true,
  // Power-on loads the font at $5C0 and the ocean-blue palette by frame 420 without any press.
  presses: [[600, ""]],
  roles: {
    body: { scale: "body", where: "Status bar labels and shared Saves/Tweaks rows", sample: [["Air  Health"]] },
    small: { scale: "small", where: "the line under the map", sample: [["Arrow: Ecco; white box: the screen"]] },
    heading: { scale: "head", where: "the level's name on Status", sample: [["The Lagoon"]] },
    figures: { scale: "head", where: "air and health percentages on Status", sample: [["100%  85%"]] },
    tab: { scale: "body", where: "the panel name at the foot", sample: [["Map  Status"]] },
    button: { scale: "body", where: "Saves and Tweaks buttons", sample: [["Air: Never runs out"]] },
    map: { scale: "small", where: "the note under the map", sample: [["Arrow: Ecco; white box: the screen"]] },
  },
  meanings: {
    text: "level name, labels and percentages",
    back: "deep ocean blue behind every panel",
    air: "air meter fill (from Ecco's own air bar)",
    health: "health meter fill",
    border: "meter, button and tab borders",
    deep: "meter track and button fill",
    muted: "secondary notes",
  },
};
