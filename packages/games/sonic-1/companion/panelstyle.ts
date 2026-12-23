// Sonic the Hedgehog's panels in the game's own look (gamestyle.ts): its slanted capitals, white
// on the darkest of Sonic's blues, labels and the act's name in the status display's yellow. The
// game draws no boxes, so tabs are outlined in a lighter blue.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { SONIC_1_STYLE } from "../gamestyle.ts";

export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".s1-status b"],
  small: [".s1-key"],
  muted: [],
  buttons: [],
  backAccent: "blue",
  accept: SONIC_1_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .s1-status, ${on} .s1-wait, ${on} .s1-key {color:var(--gs-text);font-family:var(--gs-font),system-ui,sans-serif;line-height:1.4}
 ${on}, ${on} button, ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button, ${on} .kit button {font-size:var(--gs-body);border:2px solid var(--gs-sky,var(--gs-text));border-image:none}
 ${surface} .pp-tabs button[aria-selected="true"] {border-color:var(--gs-yellow,var(--gs-text))}
 ${on} .s1-status b {color:var(--gs-yellow,var(--gs-text));font-weight:normal;line-height:1.4}
 ${on} .s1-status div {border-bottom-color:var(--gs-sky,#344762);align-items:baseline}
 ${on} .s1-status span {color:var(--gs-yellow,var(--gs-text))}
 ${on} .s1-status strong {font-size:var(--gs-large);line-height:1.4;font-weight:normal;color:var(--gs-text)}
 ${on} .s1-status .warning strong {color:#ff956e}
 `,
};

export const look = panelStyle("sonic-1", SONIC_1_STYLE, text);
