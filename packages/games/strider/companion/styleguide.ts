import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { STRIDER_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

// From power-on with nothing pressed the title gives way to the demo, whose status bar holds the letters.
const presses: [number, string][] = [[1500, ""]];

export const STYLE_GUIDE: StyleGuideData = {
  title: "Strider",
  facts: STRIDER_STYLE,
  text,
  capitalsOnly: true,
  presses,
  roles: {
    body: { scale: "body", where: "Status labels; the map's notes", sample: [["SPARE LIVES "], ["TIME"]] },
    heading: { scale: "head", where: "The stage and its part on the Status panel", sample: [["STAGE 1-2"]] },
    figures: { scale: "large", where: "Health, spare lives, time and score", sample: [["3 / 5  2:59"]] },
    tab: { scale: "body", where: "Panel names", sample: [["STATUS"]] },
  },
  meanings: {
    text: "The status bar's orange letters",
    back: "The bar's dark grey behind them",
    shadow: "The letters' drop shadow: behind the chosen tab",
  },
};
