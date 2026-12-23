import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { PS3_STYLE } from "../gamestyle.ts";
import { PS3_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Phantasy Star III",
  facts: PS3_STYLE,
  text: PS3_PANEL_TEXT,
  // The boot script's presses (scripts/boot.script.json), then C at free control opens the field menu.
  presses: [
    [600, ""],
    [4, "Start"],
    [121, ""],
    [3, "C"],
    [121, ""],
    [3, "C"],
    [91, ""],
    [3, "C"],
    [91, ""],
    [3, "C"],
    [91, ""],
    [3, "C"],
    [3741, ""],
    [3, "C"],
    [300, ""],
  ],
  roles: {
    body: { scale: "body", where: "levels, notes, the Saves and Tweaks notes and most text", sample: [["Slot 2 · 17:48"]] },
    small: { scale: "small", where: "hit points in a narrow column", sample: [["HP 30 / 30"]] },
    heading: { scale: "head", where: "names on the party cards", sample: [["Rhys  Lv 1"]] },
    figures: { scale: "body", where: "hit points and technique points on the party cards", sample: [["HP 30 / 30"]] },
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
