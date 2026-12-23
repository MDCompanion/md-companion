// Sonic the Hedgehog 2's panels in the game's own look (gamestyle.ts): its title screen's capitals,
// white on the darkest of Sonic's blues, labels and the act's name in the status display's yellow.
// The game draws no boxes, so tabs are outlined in a lighter blue.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { SONIC_2_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".s2-run h3"],
  small: [".s2-run .key"],
  muted: [],
  buttons: [],
  backAccent: "blue",
  accept: SONIC_2_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .s2-run {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;line-height:1.4}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button, ${on} .kit button {font-size:var(--gs-body);border:2px solid var(--gs-sky,var(--gs-text));border-image:none}
 ${surface} .pp-tabs button[aria-selected="true"] {border-color:var(--gs-yellow,var(--gs-text))}
 ${on} .s2-run h3 {color:var(--gs-yellow,var(--gs-text));font-weight:normal;line-height:1.4}
 ${on} .s2-run .scores {font-size:var(--gs-body);align-items:baseline}
 ${on} .s2-run .scores span {color:var(--gs-yellow,var(--gs-text))}
 ${on} .s2-run .scores b {font-size:var(--gs-large);line-height:1.4;font-weight:normal;color:var(--gs-text)}
 ${on} .s2-run .scores .empty {color:#ff956e}
 ${on} .s2-run .air {font-size:var(--gs-body)}
 ${on} .s2-run .air.low {font-weight:normal}
 `,
};

export const look = panelStyle("sonic-2", SONIC_2_STYLE, text);
