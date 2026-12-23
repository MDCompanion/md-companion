import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { PS2_STYLE } from "../gamestyle.ts";
import { PS2_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Phantasy Star II",
  facts: PS2_STYLE,
  text: PS2_PANEL_TEXT,
  // Start twice from power-on: the look is read from about frame 720, in the first message box
  // after the title.
  presses: [
    [300, ""],
    [10, "Start"],
    [300, ""],
    [10, "Start"],
    [600, ""],
  ],
  roles: {
    body: { scale: "body", where: "levels, notes, the Saves and Tweaks notes and most text", sample: [["Slot 2 · 17:48"]] },
    small: { scale: "small", where: "hit points in a narrow column", sample: [["HP 36 / 49"]] },
    heading: { scale: "head", where: "names on the party cards", sample: [["Rolf  Lv 5"]] },
    figures: { scale: "body", where: "hit points and technique points on the party cards", sample: [["HP 36 / 49"]] },
    tab: { scale: "body", where: "the tab names", sample: [["Party"]] },
    button: {
      scale: "large",
      where: "the map's top row and buttons, the Saves and Tweaks pages' buttons and names",
      sample: [["Track"]],
    },
  },
  meanings: {
    text: "all text",
    back: "inside the windows",
  },
};
