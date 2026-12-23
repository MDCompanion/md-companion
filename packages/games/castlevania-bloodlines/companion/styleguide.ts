import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";
import { opening } from "../opening.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Castlevania: Bloodlines",
  facts: STYLE,
  text,
  presses: opening(1),
  roles: {
    body: { scale: "body", where: "Status labels", sample: [["Health"]] },
    small: { scale: "body", where: "No smaller notes", sample: [["Special"]] },
    heading: { scale: "head", where: "The hunter", sample: [["John Morris", "metal"]] },
    figures: { scale: "head", where: "Status values", sample: [["68 / 80"]] },
    tab: { scale: "body", where: "Tab names", sample: [["Status"]] },
    button: { scale: "large", where: "Saves and Tweaks", sample: [["Load"]] },
    map: { scale: "body", where: "No map", sample: [["Stage 2-1"]] },
  },
  meanings: { text: "Rows", back: "Window ground", life: "Full segments", metal: "Frame highlight and heading" },
};
