import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { OASIS_STYLE } from "../gamestyle.ts";
import { OASIS_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Beyond Oasis",
  facts: OASIS_STYLE,
  text: OASIS_PANEL_TEXT,
  // The look comes from the ROM, so it is read on the first frames: no screen has to be reached.
  presses: [[30, ""]],
  roles: {
    body: { scale: "body", where: "every row of Guide, Items and Spirits", sample: [["Out now: "], ["none", "gold"]] },
    small: { scale: "body", where: "notes (no small print: nothing is under Size 4)", sample: [["3 rooms seen"]] },
    heading: { scale: "head", where: "the headings on Items and Spirits", sample: [["Weapons"]] },
    figures: { scale: "large", where: "the figures beside the health and spirit bars", sample: [["Health "], ["280 / 280", "gold"]] },
    tab: { scale: "body", where: "the tab name", sample: [["Room 0-1B"]] },
    button: { scale: "body", where: "the Saves and Tweaks buttons", sample: [["Save"]] },
    map: { scale: "body", where: "the map's caption and key", sample: [["Tan floor, blue water, grey walls"]] },
  },
  meanings: {
    text: "labels and rows",
    back: "behind everything: the black of the game's letter outlines",
    health: "the health bar",
    spirit: "the spirit points bar",
    gold: "figures and the things held: the gold of the bars' frames",
  },
};
