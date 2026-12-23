import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { JUNGLE_STYLE } from "../gamestyle.ts";
import { JUNGLE_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Jungle Strike",
  facts: JUNGLE_STYLE,
  text: JUNGLE_PANEL_TEXT,
  capitalsOnly: true,
  // Start through the intro, title and briefing to the first flight, where the hidden console
  // opens the pause screen once to read the look.
  presses: [
    [1500, ""],
    [10, "Start"],
    [600, ""],
    [10, "Start"],
    [600, ""],
    [10, "Start"],
    [600, ""],
    [10, "Start"],
    [1200, ""],
  ],
  roles: {
    body: { scale: "body", where: "mission rows on Status and missions", sample: [["Monuments "], ["Attacked", "alert"]] },
    small: { scale: "small", where: "notes and the buttons under the map", sample: [["Page 1 of 2"]] },
    heading: { scale: "head", where: "the mission's title on Status and missions", sample: [["1. Monuments"]] },
    figures: {
      scale: "large",
      where: "the figures on Status and missions (over the map they are body size)",
      sample: [["Fuel "], ["100", "value"], ["  Armour "], ["1000", "value"], ["  Lives "], ["3", "value"]],
    },
    tab: { scale: "body", where: "the tab name", sample: [["Map"]] },
    button: { scale: "body", where: "buttons on Status and missions", sample: [["Show on map"]] },
    map: { scale: "small", where: "the map's key", sample: [["Monuments  Attack van  AAA"]] },
  },
  meanings: {
    text: "labels and names",
    back: "inside boxes and buttons, behind the key",
    value: "figures and counts, a finished mission, the standing order",
    alert: "a mission not yet done; a figure nearly out",
    caution: "a figure running low",
    story: "the briefing",
    screen: "the black behind lists and figures",
  },
};
