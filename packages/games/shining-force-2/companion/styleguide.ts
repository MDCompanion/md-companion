import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { SF2_STYLE } from "../gamestyle.ts";
import { SF2_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Shining Force II",
  facts: SF2_STYLE,
  text: SF2_PANEL_TEXT,
  // Power-on loads the font, golden frame and palette line 2 by frame 498 with Start/C past logos.
  presses: [
    [120, ""],
    [6, "Start"],
    [120, ""],
    [6, "C"],
    [120, ""],
    [6, "Start"],
    [360, ""],
  ],
  roles: {
    body: {
      scale: "body",
      where: "what a hit does, the log's text, names in lists and past battles",
      sample: [["Hits for 3-4"]],
    },
    small: {
      scale: "small",
      where: "class and level, chances, what an item does, win and lose lines and captions",
      sample: [["Swordsman 5, HP 14/14"]],
    },
    heading: {
      scale: "head",
      where: "place or battle name, member names, the name of the unit to act or aimed at",
      sample: [["Granseal Town", "gold"]],
    },
    figures: {
      scale: "body",
      where: "hit points left after a hit (two Sizes larger), gold and combat figures",
      sample: [
        ["HP 14/14  MP 8/8  ", "text"],
        ["240 gold", "gold"],
      ],
    },
    tab: {
      scale: "body",
      where: "the panel name and tab buttons at the bottom",
      sample: [["Battle"]],
    },
    button: {
      scale: "body",
      where: "map and field controls, Carried, Caravan and Shops, Fighting and Waiting, Back, Previous and Next",
      sample: [["All members"]],
    },
  },
  meanings: {
    text: "crisp white window lettering",
    back: "royal sapphire window background",
    gold: "headings, active turn, money and golden frame rim",
    bronze: "frame bevels and row dividers",
    orange: "enemy names and combat highlights",
    peach: "secondary status and class labels",
    green: "ally HP bar fill",
    sky: "MP bar fill",
    crimson: "low-health and defeated warnings",
    black: "frame outer trim and map/grid backdrop",
  },
};
