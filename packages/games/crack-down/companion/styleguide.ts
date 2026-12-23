import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { CRACK_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";
export const STYLE_GUIDE: StyleGuideData = {
  title: "Crack Down",
  facts: CRACK_STYLE,
  text,
  presses: [
    [600, ""],
    [6, "Start"],
    [200, ""],
    [6, "Start"],
    [200, ""],
    [6, "Start"],
    [200, ""],
    [6, "Start"],
    [1100, ""],
    [6, "Start"],
    [200, ""],
    [6, "Start"],
    [200, ""],
    [6, "Start"],
    [600, ""],
  ],
  roles: {
    body: { scale: "body", where: "Status labels", sample: [["Lives"]] },
    small: { scale: "small", where: "Key beneath the map", sample: [["Supplies"]] },
    heading: { scale: "head", where: "Act, clock and goal", sample: [["Act 1 · 2:33 · 3 marks left"]] },
    figures: { scale: "head", where: "Status totals", sample: [["20"]] },
    tab: { scale: "body", where: "Panel name", sample: [["Status"]] },
    button: { scale: "large", where: "Saves and Tweaks", sample: [["Save"]] },
    map: { scale: "small", where: "Key", sample: [["View"]] },
  },
  meanings: { back: "Inside the counter box", text: "Labels and figures" },
};
