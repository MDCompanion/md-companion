import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { LC_STYLE } from "../gamestyle.ts";
import { LC_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Light Crusader",
  facts: LC_STYLE,
  text: LC_PANEL_TEXT,
  capitalsOnly: true,
  // Start and C in turn from power-on past the titles and the opening into play (about 5,500 frames).
  presses: Array.from({ length: 120 }, (): [number, string][] => [
    [6, "Start"],
    [30, ""],
    [6, "C"],
    [30, ""],
  ]).flat(),
  roles: {
    body: {
      scale: "body",
      where: "the status lines, gear, magic, items and the margin",
      sample: [["Attack 12  Defence 8"]],
    },
    small: {
      scale: "small",
      where: "the jump figures' names, element names, the map's key and notes",
      sample: [["Height above floor"]],
    },
    heading: {
      scale: "head",
      where: "the floor and room line, on the Status panel and in the margin",
      sample: [["Floor B1  Room 3", "gold"]],
    },
    figures: {
      scale: "body",
      where: "height, landing time and floor heights on the Jump panel",
      sample: [
        ["24 px  ", "gold"],
        ["Landing in 9", "sky"],
      ],
    },
    tab: {
      scale: "body",
      where: "the panel names and tab buttons at the bottom",
      sample: [["Jump"]],
    },
    button: {
      scale: "body",
      where: "Show whole room on the Jump panel",
      sample: [["Show whole room"]],
    },
  },
  meanings: {
    text: "white menu lettering",
    back: "the status strip's dark blue",
    gold: "the strip's bevel; figures and headings on the panels",
    orange: "the bevel's middle; a lower floor to drop to",
    red: "the strip's bottom edge; lines under each figure",
    sky: "the life orbs; the life bar and a jump in the air",
  },
};
