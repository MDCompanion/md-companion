import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { SF_STYLE } from "../gamestyle.ts";
import { SF_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Shining Force",
  facts: SF_STYLE,
  text: SF_PANEL_TEXT,
  sound: true,
  presses: [
    [300, ""],
    [6, "Start"],
    [300, ""],
    [6, "Start"],
    [300, ""],
  ],
  roles: {
    body: {
      scale: "body",
      where: "member figures, the shop's changes and the margin's hit points",
      sample: [["AT 12 · DF 9 · AG 8 · MV 6"]],
    },
    small: {
      scale: "small",
      where: "item and spell lists, the board's key and notes",
      sample: [["Short Sword (E), Medical Herb"]],
    },
    heading: {
      scale: "head",
      where: "member names with class and level, the summary line and the shop's item names",
      sample: [["Max · Swordsman L3", "gold"]],
    },
    figures: {
      scale: "body",
      where: "hit points, magic points, experience and coins",
      sample: [
        ["HP 14/14  MP 0/0  ", "text"],
        ["100 coins", "gold"],
      ],
    },
    tab: {
      scale: "body",
      where: "the panel name and tab buttons at the bottom",
      sample: [["Roster"]],
    },
    button: {
      scale: "body",
      where: "the shop's Weapons and Rings choice",
      sample: [["Weapons"]],
    },
  },
  meanings: {
    text: "white window lettering",
    back: "royal blue window background",
    gold: "the frame's rim; names and headings on the panels",
    bronze: "the frame's bevel; lines between members",
    peach: "items too dear for the coins on hand",
    black: "the frame's outer edge",
  },
};
