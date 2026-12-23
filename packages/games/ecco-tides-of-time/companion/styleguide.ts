import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { TIDES_BOOT_PRESSES, TIDES_STYLE } from "../gamestyle.ts";
import { TIDES_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Ecco: The Tides of Time",
  facts: TIDES_STYLE,
  text: TIDES_PANEL_TEXT,
  capitalsOnly: true,
  presses: TIDES_BOOT_PRESSES,
  roles: {
    body: { scale: "body", where: "Status bar labels and shared Saves/Tweaks rows", sample: [["Air  Health"]] },
    small: { scale: "small", where: "the line under the map", sample: [["Arrow: Ecco; white box: the screen"]] },
    heading: { scale: "head", where: "the level's name on Status", sample: [["Home Bay"]] },
    figures: { scale: "head", where: "air and health percentages on Status", sample: [["100%  85%"]] },
    tab: { scale: "body", where: "the panel name at the foot", sample: [["Map  Status"]] },
    button: { scale: "body", where: "Saves and Tweaks buttons", sample: [["Swimming: Faster"]] },
    map: { scale: "small", where: "the note under the map", sample: [["Arrow: Ecco; white box: the screen"]] },
  },
  meanings: {
    text: "level name, labels and percentages",
    back: "deep ocean blue behind every panel",
    air: "air meter fill (from the ocean gradient)",
    health: "health meter fill",
    border: "meter, button and tab borders",
    deep: "meter track and button fill",
    muted: "secondary notes",
  },
};
