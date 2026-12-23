import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { SONIC_2_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Sonic the Hedgehog 2",
  facts: SONIC_2_STYLE,
  text,
  capitalsOnly: true,
  // The look is read from the ROM, so it is sent about a second after power-on with no buttons.
  presses: [[120, ""]],
  roles: {
    body: { scale: "body", where: "Status labels", sample: [["RINGS"], ["LIVES"]] },
    small: { scale: "small", where: "The map's key", sample: [["WHITE: PLAYER  GOLD: RINGS"]] },
    heading: { scale: "head", where: "The act's name", sample: [["CHEMICAL PLANT 2"]] },
    figures: { scale: "large", where: "Status figures", sample: [["1:07"], ["48200"]] },
    tab: { scale: "body", where: "Panel names", sample: [["STATUS"], ["MAP"]] },
    button: { scale: "body", where: "Saves buttons", sample: [["QUICK SAVE"]] },
  },
  meanings: {
    text: "The font's white, also the status display's figures",
    back: "See-through behind the letters",
    yellow: "Labels and the act's name (the status display's labels)",
    blue: "The panels' background (the darkest of Sonic's blues)",
    sky: "Tab outlines (a lighter blue of Sonic's)",
  },
};
