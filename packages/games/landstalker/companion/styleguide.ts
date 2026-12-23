import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { LS_STYLE } from "../gamestyle.ts";
import { LS_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Landstalker",
  facts: LS_STYLE,
  text: LS_PANEL_TEXT,
  sound: true,
  // Through the title and the opening's talk (the same presses as bot/opening.ts) until Nigel is in play.
  presses: [
    [1500, ""],
    [8, "Start"],
    [300, ""],
    [8, "Down"],
    [80, ""],
    [8, "Start"],
    [400, ""],
    [8, "C"],
    [400, ""],
    [8, "Start"],
    [500, ""],
    ...Array.from({ length: 128 }, (): [number, string][] => [
      [15, "C"],
      [105, ""],
    ]).flat(),
  ],
  roles: {
    body: {
      scale: "body",
      where: "the Status panel's figures",
      sample: [["Health 4 / 4   Gold 120"]],
    },
    small: {
      scale: "small",
      where: "the way onward and the map's key",
      sample: [["Lighter ground is higher."]],
    },
    heading: {
      scale: "head",
      where: "the panel heading: the hero's name or the room",
      sample: [["Room 148"]],
    },
    figures: {
      scale: "body",
      where: "health, gold, room and position",
      sample: [["Position 32, 38"]],
    },
    tab: {
      scale: "body",
      where: "the panel name and tab buttons at the bottom",
      sample: [["Status"]],
    },
  },
  meanings: {
    text: "white talk box lettering",
    back: "the talk box's deep violet",
    grey: "the frame's bevel; the line under a heading",
  },
};
