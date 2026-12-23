import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { QUACKSHOT_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "QuackShot Starring Donald Duck",
  facts: QUACKSHOT_STYLE,
  text,
  capitalsOnly: true,
  // The game stops without its sound processor.
  sound: true,
  // Past the titles and the opening to the plane's map, where the font is first read.
  presses: [
    [600, ""],
    ...Array.from({ length: 4 }, (): [number, string][] => [
      [5, "Start"],
      [150, ""],
    ]).flat(),
    [250, ""],
  ],
  roles: {
    body: { scale: "body", where: "Status rows and the Map panel's notes", sample: [["POWER  5 / 8"], ["LIVES  3"]] },
    heading: { scale: "head", where: "The place on the Status panel", sample: [["DUCKBURG", "gold"]] },
    tab: { scale: "body", where: "Panel names", sample: [["STATUS"], ["MAP"]] },
    button: { scale: "body", where: "Saves and Tweaks buttons", sample: [["LOAD"], ["SAVE"]] },
  },
  meanings: {
    text: "The letters' white bottom band",
    back: "The dark grey inside the place name's box",
    green: "The letters' top band",
    gold: "The letters' middle band: the place's name",
    shadow: "The letters' drop shadow (not drawn on the panels)",
  },
};
