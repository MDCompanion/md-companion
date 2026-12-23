import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { SHADOWRUN_STYLE } from "../gamestyle.ts";
import { SHADOWRUN_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Shadowrun",
  facts: SHADOWRUN_STYLE,
  text: SHADOWRUN_PANEL_TEXT,
  // Title screen -> Start -> New Game (A) -> Samurai (A) -> Start skips intro -> A/A/A/B finishes Stoker's opening -> Start opens character screen (read at frame 2640).
  presses: [
    [1300, ""],
    [6, "Start"],
    [120, ""],
    [6, "A"],
    [120, ""],
    [6, "A"],
    [120, ""],
    [6, "Start"],
    [120, ""],
    [6, "A"],
    [120, ""],
    [6, "A"],
    [120, ""],
    [6, "A"],
    [120, ""],
    [6, "B"],
    [120, ""],
    [6, "B"],
    [120, ""],
    [6, "A"],
    [120, ""],
    [6, "Start"],
    [180, ""],
  ],
  roles: {
    body: {
      scale: "body",
      where: "goals text, shop items, status rows, contacts, log entries and run card",
      sample: [["Meet the fixer in the bar"]],
    },
    small: {
      scale: "small",
      where: "map legend, goal tags, chart key and item notes",
      sample: [["Main goal · 3 of 29 done"]],
    },
    heading: {
      scale: "head",
      where: "runner names, shop titles, district headings and goal titles",
      sample: [["Redmond Barrens", "white"]],
    },
    figures: {
      scale: "body",
      where: "health bars, ammunition, nuyen prices and attributes",
      sample: [
        ["Physical 100%  ", "white"],
        ["¥1,250", "amber"],
      ],
    },
    tab: {
      scale: "body",
      where: "the panel name and tab buttons at the bottom",
      sample: [["Shops"]],
    },
    button: {
      scale: "body",
      where: "map zoom, shop and taxi arrows, goal hints and reset controls",
      sample: [["Show hint"]],
    },
    map: {
      scale: "small",
      where: "building and shop names drawn beside markers on the area map",
      sample: [["¥ Weapon Shop", "amber"]],
    },
  },
  meanings: {
    text: "terminal phosphor green text",
    back: "black CRT panel background",
    white: "names, headings and status values",
    steel: "panel dividers and card outlines",
    ice: "metallic frame highlight",
    screen: "dark terminal green card fill",
    dim: "secondary terminal green",
    amber: "goals, shop titles, roles and nuyen highlights",
    red: "low-health warning and danger state",
  },
};
