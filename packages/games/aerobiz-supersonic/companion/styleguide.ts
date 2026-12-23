import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { AERO_STYLE } from "../gamestyle.ts";
import { AERO_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Aerobiz Supersonic",
  facts: AERO_STYLE,
  text: AERO_PANEL_TEXT,
  sound: true,
  // Start and C in turn until the scenario list shows in the message window (about 2800 frames).
  presses: Array.from({ length: 120 }, (_, n): [number, string] => (n % 2 ? [50, ""] : [10, n % 4 ? "C" : "Start"])),
  roles: {
    body: { scale: "body", where: "the goal, the region's key and the city sheet", sample: [["Airlines here: 2"]] },
    small: { scale: "small", where: "the tables, notes and route figures", sample: [["2 DC6s, 3 a week, $180"]] },
    heading: { scale: "head", where: "a route's cities and the city sheet's name", sample: [["Rome - Milan"]] },
    figures: { scale: "body", where: "cash and the goal's bars", sample: [["$1040000K"]] },
    tab: { scale: "body", where: "the tab name", sample: [["Airlines"]] },
    button: { scale: "body", where: "the airline and city buttons, Saves and Tweaks", sample: [["Berlin"]] },
    map: { scale: "small", where: "city names on the region map", sample: [["Paris"]] },
  },
  meanings: {
    text: "every label and figure: the message window's light grey",
    back: "behind everything: the message window's black",
  },
};
