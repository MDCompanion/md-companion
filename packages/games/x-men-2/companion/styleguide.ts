import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { XMEN2_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

// From power-on with nothing pressed the opening stage ends by itself and the credits page shows the letters.
const presses: [number, string][] = [[2600, ""]];

export const STYLE_GUIDE: StyleGuideData = {
  title: "X-Men 2: Clone Wars",
  facts: XMEN2_STYLE,
  text,
  capitalsOnly: true,
  presses,
  roles: {
    body: { scale: "body", where: "Status labels and the X-Man's name; the map's caption", sample: [["LIVES "], ["WOLVERINE", "gold"]] },
    small: { scale: "small", where: "The note when no stage is played", sample: [["THE STATUS SHOWS IN A STAGE"]] },
    heading: { scale: "head", where: "The stage's name on the Status panel", sample: [["SENTINEL FACTORY"]] },
    figures: { scale: "large", where: "Health, lives and power", sample: [["7 OF 9"]] },
    tab: { scale: "body", where: "Panel names", sample: [["STATUS"]] },
  },
  meanings: {
    text: "The credits page's yellow letters",
    back: "Black behind them",
    gold: "The letters' darker edge: the X-Man's name and the outlines of tabs",
  },
};
