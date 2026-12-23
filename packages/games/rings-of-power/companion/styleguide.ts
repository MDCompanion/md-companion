import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { ROP_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Rings of Power",
  facts: ROP_STYLE,
  text,
  // Power-on to a new game in play (the same presses as bot/mind.ts), then a second for the look.
  presses: [
    [2200, ""],
    [6, "Start"],
    [94, ""],
    [6, "Down"],
    [30, ""],
    [6, "Start"],
    [1400, ""],
  ],
  roles: {
    body: { scale: "body", where: "Supplies, the members' figures and the checklist", sample: [["Food 2400   Water 2380"]] },
    small: { scale: "small", where: "Notes, the map's line and where each ring is sought", sample: [["Look for a tower out east."]] },
    heading: { scale: "head", where: "The Goals panel's headings", sample: [["Rings held 1 / 11"]] },
    figures: { scale: "body", where: "Gold, health, food and water", sample: [["Gold 1000"]] },
    tab: { scale: "body", where: "Panel names", sample: [["Goals"]] },
    button: { scale: "body", where: "The map's buttons and the checklist", sample: [["Pin here"]] },
    map: { scale: "small", where: "The line over the map", sample: [["X 117   Y 113"]] },
  },
  meanings: {
    text: "The black small capitals of the side menu",
    back: "The menu's dusty rose stone",
    red: "The upper of the two bars beside a member in the side menu (our Health bars)",
    blue: "The lower of those two bars (our Power bars)",
  },
};
