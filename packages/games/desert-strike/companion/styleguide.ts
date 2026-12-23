import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { DESERT_STYLE } from "../gamestyle.ts";
import { DESERT_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Desert Strike",
  facts: DESERT_STYLE,
  text: DESERT_PANEL_TEXT,
  capitalsOnly: true,
  // Start through the title and briefing to the frigate, where the look is first read.
  presses: [
    [400, ""],
    [10, "Start"],
    [290, ""],
    [10, "Start"],
    [290, ""],
    [10, "Start"],
    [1200, ""],
  ],
  roles: {
    body: { scale: "body", where: "mission rows on Status and missions", sample: [["Radar sites "], ["Active", "alert"]] },
    small: { scale: "small", where: "notes and the buttons under the map", sample: [["Page 1 of 2"]] },
    heading: { scale: "head", where: "the mission's title on Status and missions", sample: [["1. Radar sites"]] },
    figures: {
      scale: "large",
      where: "the figures on Status and missions (over the map they are body size)",
      sample: [["Fuel "], ["100", "value"], ["  Armour "], ["600", "value"], ["  Lives "], ["3", "value"]],
    },
    tab: { scale: "body", where: "the tab name", sample: [["Map: Air superiority"]] },
    button: { scale: "body", where: "buttons on Status and missions", sample: [["Show on map"]] },
    map: { scale: "small", where: "the map's key", sample: [["Radar sites  Rapier  AAA"]] },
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
