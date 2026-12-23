import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { alienStyle } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Alien 3",
  facts: alienStyle,
  text,
  sound: true,
  // The title, three screens and the briefing, then into the first level.
  presses: [
    [240, ""],
    [12, "Start"],
    [120, ""],
    [12, "Start"],
    [120, ""],
    [12, "Start"],
    [360, ""],
    [12, "Start"],
    [140, ""],
    [12, "Start"],
    [400, ""],
  ],
  roles: {
    body: { scale: "body", where: "Status labels and tab names", sample: [["PRISONERS LEFT"]] },
    small: { scale: "small", where: "The Key beside the map", sample: [["FIRST AID 2"]] },
    heading: { scale: "head", where: "Level heading", sample: [["LEVEL 12"]] },
    figures: { scale: "large", where: "Status figures", sample: [["3:41"]] },
    tab: { scale: "body", where: "Panel names", sample: [["STATUS"]] },
    button: { scale: "body", where: "Unexplored switch", sample: [["UNEXPLORED: HIDDEN"]] },
    map: { scale: "small", where: "The Key's rows", sample: [["TRACKER BATTERY 1"]] },
  },
  meanings: { text: "Options screen letters", back: "Black behind them" },
};
