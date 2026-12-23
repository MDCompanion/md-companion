import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { SONIC_1_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Sonic the Hedgehog",
  facts: SONIC_1_STYLE,
  text,
  capitalsOnly: true,
  // The look is read from the ROM, so it is sent about a second after power-on with no buttons.
  presses: [[120, ""]],
  roles: {
    body: { scale: "body", where: "Status labels", sample: [["RINGS"], ["LIVES"]] },
    small: { scale: "small", where: "The map's key", sample: [["GOLD - SONIC  WHITE - CONSOLE"]] },
    heading: { scale: "head", where: "The act's name", sample: [["GREEN HILL 1"]] },
    figures: { scale: "large", where: "Status figures", sample: [["2:45"], ["12340"]] },
    tab: { scale: "body", where: "Panel names", sample: [["STATUS"], ["MAP"]] },
    button: { scale: "body", where: "Saves buttons", sample: [["QUICK SAVE"]] },
  },
  meanings: {
    text: "The font's white, also the status display's figures",
    back: "See-through behind the letters",
    yellow: "Labels and the act's name (the status display's labels)",
    blue: "The panels' background (the darkest of Sonic's blues)",
    sky: "Tab outlines and row lines (a lighter blue of Sonic's)",
  },
};
