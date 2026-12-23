import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { MM2_STYLE } from "../gamestyle.ts";
import { MM2_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Might and Magic II",
  facts: MM2_STYLE,
  text: MM2_PANEL_TEXT,
  // Start twice past logos, then C into the game menu: font, wooden frame and palette are steady by frame 660.
  presses: [
    [120, ""],
    [6, "Start"],
    [120, ""],
    [6, "Start"],
    [120, ""],
    [6, "C"],
    [120, ""],
    [6, "C"],
    [240, ""],
  ],
  roles: {
    body: {
      scale: "body",
      where: "party details, journal lines, quest steps, foe stats and spells",
      sample: [["Knight Lv 1 · HP 14/14 · SP 0/0"]],
    },
    small: {
      scale: "small",
      where: "secondary notes, map square details, skills summary and pager counts",
      sample: [["Square 5, 6: 4 steps · Pin: shop"]],
    },
    heading: {
      scale: "head",
      where: "area names, member names, foe cards and town service sections",
      sample: [["Middlegate", "gold"]],
    },
    figures: {
      scale: "body",
      where: "hit points, spell points, gold, food, prices and foe armour class",
      sample: [["HP 14/14  SP 8/8  Gold 400"]],
    },
    tab: {
      scale: "body",
      where: "the panel name and tab buttons at the bottom",
      sample: [["Party"]],
    },
    button: {
      scale: "body",
      where: "automap mode, tap to walk, pins, codex and section toggles",
      sample: [["Automap: With Cartographer"]],
    },
  },
  meanings: {
    text: "silver-white window lettering",
    back: "deep royal-blue window background",
    gold: "headings, active toggles and warnings",
    crimson: "critical danger accent",
    wood: "carved wooden borders and row dividers",
    tan: "highlighted frame trim and overlay borders",
    dark: "deep wood shadow",
    dim: "secondary and unseen notes",
    black: "automap and world-map canvas backdrop",
  },
};
