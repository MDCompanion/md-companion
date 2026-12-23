import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { TINY_TOON_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Tiny Toon Adventures: Buster's Hidden Treasure",
  facts: TINY_TOON_STYLE,
  text,
  capitalsOnly: true,
  // The font is in video memory from about frame 345 after power-on, on the opening screen.
  presses: [[500, ""]],
  roles: {
    body: { scale: "body", where: "Status rows and the Map panel's notes", sample: [["HEARTS  3 / 3"], ["LIVES  5"]] },
    heading: { scale: "head", where: "The round on the Status panel", sample: [["ROUND INDEX 17", "sky"]] },
    tab: { scale: "body", where: "Panel names", sample: [["STATUS"], ["MAP"]] },
    button: { scale: "body", where: "Saves and Tweaks buttons", sample: [["LOAD"], ["SAVE"]] },
  },
  meanings: {
    text: "The letters' white face",
    back: "The letters' black outline",
    sky: "The opening screen's sky blue behind the letters: the round",
  },
};
