import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { WB_STYLE } from "../gamestyle.ts";
import { WB_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Wonder Boy in Monster World",
  facts: WB_STYLE,
  text: WB_PANEL_TEXT,
  // Two Starts on the title, then A through the opening talk (as test/module.test.ts): the status bar is up from there.
  presses: [
    [600, ""],
    [40, "Start"],
    [260, ""],
    [40, "Start"],
    [1060, ""],
    ...Array.from({ length: 20 }, (_, n): [number, string] => (n % 2 ? [74, ""] : [6, "A"])),
    [600, ""],
  ],
  roles: {
    body: { scale: "body", where: "Status, Gear, Pack, Shop and Map rows", sample: [["Armour "], ["Leather Armor"]] },
    small: { scale: "body", where: "notes (no small print: nothing is under Size 4)", sample: [["Rooms entered so far"]] },
    heading: { scale: "head", where: "next move, shop item and equipment name", sample: [["Take the left door"]] },
    figures: { scale: "large", where: "the hearts and gold line, and a price in a shop", sample: [["3 of 3 "], ["87 gold", "gold"]] },
    tab: { scale: "body", where: "the tab name", sample: [["Status"]] },
    button: { scale: "body", where: "panel links and gear choices", sample: [["Save"]] },
    map: { scale: "body", where: "the map's caption and key", sample: [["White ring = you"]] },
  },
  meanings: {
    text: "labels and rows",
    back: "behind everything: the status bar's black",
    heart: "heart accent from the status bar",
    gold: "gold, the yellow of the bar's word GOLD",
  },
};
