import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { SONIC_3K_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Sonic 3 & Knuckles",
  facts: SONIC_3K_STYLE,
  text,
  capitalsOnly: true,
  // The look is read from the ROM, so it is sent about a second after power-on with no buttons.
  presses: [[120, ""]],
  roles: {
    body: { scale: "body", where: "Counter labels", sample: [["RINGS"], ["LIVES"]] },
    small: { scale: "small", where: "The map's key", sample: [["WHITE: YOU  GOLD: RINGS"]] },
    heading: { scale: "head", where: "The act's name", sample: [["ANGEL ISLAND ACT 1"]] },
    figures: { scale: "large", where: "Counter figures", sample: [["1:05"], ["42"]] },
    tab: { scale: "body", where: "Panel names", sample: [["STATUS"]] },
    button: { scale: "body", where: "Saves buttons", sample: [["QUICK SAVE"]] },
  },
  meanings: {
    text: "The font's white, with its grey edge",
    back: "The sound test's blue backdrop, the panels' back",
    gold: "Counter labels (the line's gold)",
    sky: "Tab and counter outlines (a lighter blue of the line)",
    orange: "A counter at zero",
  },
};
