import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { STARFLIGHT_STYLE } from "../gamestyle.ts";
import { STARFLIGHT_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Starflight",
  facts: STARFLIGHT_STYLE,
  text: STARFLIGHT_PANEL_TEXT,
  capitalsOnly: true,
  // A at the title opens its menu box, where the look is first read (the player's Start is A there).
  presses: [
    [900, ""],
    [3, "A"],
    [300, ""],
  ],
  roles: {
    body: {
      scale: "body",
      where: "quiet labels, ordinary buttons, a goal's and a message's words in Mission and Log, the Saves and Tweaks notes",
      sample: [["Heard at 125,100  Scan  Analyse"]],
    },
    small: { scale: "small", where: "notes, a lead's details, the map's range", sample: [["Range at this fuel 12.5"]] },
    heading: {
      scale: "head",
      where: "whatever is read to decide: the line over every panel, places, distances, goals, element names and prices, the main button",
      sample: [["123,101  8 away"]],
    },
    figures: {
      scale: "large",
      up: 1,
      where: "the main figures: fuel and range, minerals and life, a trip's distance and fuel",
      sample: [["20.0  35"]],
    },
    tab: { scale: "body", where: "the tab name", sample: [["Map: hyperspace"]] },
    button: { scale: "body", where: "buttons in every panel (the Saves and Tweaks pages' one Size over)", sample: [["Show on map"]] },
    map: { scale: "small", where: "names beside stars and planets on the map", sample: [["Arth  125,100"]] },
  },
  meanings: {
    text: "every word and figure: the game writes all its flight text in this one colour",
    back: "inside its message and coordinates boxes; the panels leave it out",
    screen: "the black around its boxes: behind every panel, its boxes and its buttons",
  },
};
