import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { styleFacts } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";
export const STYLE_GUIDE: StyleGuideData = {
  title: "Shinobi III",
  facts: styleFacts,
  text,
  presses: [
    [600, ""],
    [5, "Start"],
    [300, ""],
    [5, "Start"],
    [300, ""],
    [5, "Start"],
    [1200, ""],
  ],
  roles: {
    body: { scale: "body", where: "Status rows", sample: [["LIVES LEFT"]] },
    heading: { scale: "head", where: "Status and Trail headings", sample: [["MOVEMENT TRAIL"]] },
    figures: { scale: "head", where: "Status figures", sample: [["15 / 16"]] },
    small: { scale: "body", where: "Notes use the body size", sample: [["THE BOX FOLLOWS THE VIEW"]] },
    tab: { scale: "body", where: "Panel names", sample: [["TRAIL"]] },
    button: { scale: "large", where: "Save slots", sample: [["SAVE"]] },
    map: { scale: "body", where: "Trail key", sample: [["RED / HEALTH LOST"]] },
  },
  meanings: { text: "Status lettering and border", back: "Background of the status strip" },
};
