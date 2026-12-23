import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { PS4_STYLE } from "../gamestyle.ts";
import { PS4_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Phantasy Star IV",
  facts: PS4_STYLE,
  text: PS4_PANEL_TEXT,
  // Start twice from power-on.
  presses: [
    [300, ""],
    [10, "Start"],
    [300, ""],
    [10, "Start"],
    [600, ""],
  ],
  roles: {
    body: {
      scale: "body",
      where:
        "a note that can be passed over, a command in the narrow column, the line under the Saves and Tweaks pages: the smallest Size on any panel",
      sample: [["uses left"]],
    },
    heading: {
      scale: "head",
      where:
        "headings, a job's name, a forecast's figures, gains and losses in the shop; the command, the item and the member shown one Size over",
      sample: [["Weak points"]],
    },
    figures: {
      scale: "large",
      where: "all that is read at a glance: names, HP and TP on their bars, what a thing does, the goal",
      sample: [["Alys 46/53"]],
    },
    map: { scale: "large", where: "the names of the ways out and the count of chests", sample: [["Academy"]] },
    tab: { scale: "large", where: "the shown panel's name in the row at the bottom", sample: [["Party"]] },
    button: {
      scale: "large",
      where: "the panels' own tabs, the map's options, the Saves and Tweaks pages' buttons and names, the save slots' words",
      sample: [["Map style: Game art"]],
    },
  },
  meanings: {
    text: "all text",
    back: "inside the windows",
  },
};
