import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { SOV_STYLE } from "../gamestyle.ts";
import { SOV_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Sword of Vermilion",
  facts: SOV_STYLE,
  text: SOV_TEXT,
  // Let the title's first framed choice appear.
  presses: [
    [5, "Start"],
    [55, ""],
    [5, "Start"],
    [55, ""],
    [5, "Start"],
    [55, ""],
    [5, "Start"],
    [355, ""],
  ],
  roles: {
    body: { scale: "body", where: "Party rows, equipment and travel hints", sample: [["Check equipment before leaving."]] },
    small: { scale: "small", where: "Key and heading above the map", sample: [["Green entrance / Blue exit"]] },
    heading: { scale: "head", where: "Party title", sample: [["Party"]] },
    figures: { scale: "body", where: "Party health, magic and experience", sample: [["HP 24 / 33"]] },
    tab: { scale: "body", where: "Panel names", sample: [["Overworld"]] },
    button: { scale: "body", where: "Zoom and centre", sample: [["Centre"]] },
    map: { scale: "small", where: "Map position", sample: [["18 squares seen, facing east"]] },
  },
  meanings: { text: "White menu letters", back: "Blue menu background", screen: "Black around windows", window: "Travel hint background" },
};
