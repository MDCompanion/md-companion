// Keep the game's thin message frame around the panel. Reserve a warm gold
// highlight for the current choice, and let bars and signed figures carry meaning.
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { WB_STYLE } from "../gamestyle.ts";

export const WB_PANEL_TEXT: PanelStyleText = {
  bodyMm: 5,
  headMm: 6.2,
  heads: [".wb h3", ".wb .prominent", ".wb .key", ".wb .vitals .gold"],
  muted: [],
  buttons: [".wb button"],
  extraCss: (on, surface) => `
 ${on} .wb .gold, ${on} .wb button[aria-pressed=true] {color:var(--gs-gold);}
 ${on} .wb button[aria-pressed=true] {background:#4c3117; border-image:none; border-color:var(--gs-gold);}
 ${surface} .pp-tabs button, ${surface} .pp-nav button {font-size:var(--gs-body);}`,
};
export const WB_PANEL_STYLE = panelStyle("wonder-boy-in-monster-world", WB_STYLE, WB_PANEL_TEXT);

export const STYLE = `
.wb { --gap:calc(1.7 * var(--mm)); --pad:calc(2.2 * var(--mm)); --warm:#ffde77; --tile:#1c1d27;
 display:flex; flex-direction:column; gap:var(--gap); height:100%; overflow:auto; line-height:1.16; font-size:calc(4.9 * var(--mm)); overflow-wrap:anywhere; }
.wb, .wb * {box-sizing:border-box;}
.wb > *, .wb .choice > * {flex:none; min-width:0;}
.wb h3, .wb .prominent,.wb .key {margin:0;font-size:calc(6.2 * var(--mm)); line-height:1.14;}
.wb .quiet {color:#c5c9d5;}
.wb .gold {color:var(--warm);}
.wb .good {color:#92eab0;}
.wb .bad {color:#ff9c92;}
.wb .line,.wb .actions,.wb .item,.wb .selected,.wb .notes,.wb .record,.wb .value {display:flex; align-items:center;gap:var(--gap);}
.wb .line,.wb .record {justify-content:space-between;flex-wrap:wrap;}
.wb .item, .wb .caption, .wb .item span, .wb .score {min-width:0;}
.wb .actions {margin-top:auto; justify-content:center;}
.wb button {background:#252c3a;border:2px solid #7988a3;color:inherit;font:inherit; min-width:calc(12 * var(--mm));min-height:calc(12.2 * var(--mm)); padding:calc(1.5 * var(--mm)) var(--pad);cursor:pointer;}
.wb button[aria-pressed=true] {border-color:var(--warm);color:var(--warm);background:#423522;}
.wb button:focus-visible {outline:calc(.45 * var(--mm)) solid #fff;outline-offset:calc(-1 * var(--mm));}
.wb .actions button {flex:1;}
.wb .tabs {margin-top:0;}
.wb .pair,.wb .scores {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--gap);}
.wb .scores {grid-template-columns:repeat(3,minmax(0,1fr));}
.wb .score,.wb .quick,.wb .enemy,.wb .inventory .item,.wb .stock .item,.wb .record {background:var(--tile);padding:var(--pad);}
.wb .score {text-align:center;}
.wb .value {justify-content:center;flex-wrap:wrap;gap:calc(.9 * var(--mm));}
.wb .selected {background:var(--tile);padding:calc(3 * var(--mm));gap:calc(4 * var(--mm));}
.wb .choice,.wb .stock,.wb .pages,.wb .caption,.wb .empty,.wb .also {display:flex;flex-direction:column;gap:var(--gap);}
.wb .empty {margin:auto; max-width:30em;text-align:center;}
.wb .empty .quiet {line-height:1.5;}
.wb .hearts {display:grid; grid-template-columns:repeat(8,auto);gap:calc(.65 * var(--mm));}
.wb .hearts i {width:calc(6.8 * var(--mm));height:calc(6.8 * var(--mm));background:linear-gradient(to right, color-mix(in srgb, var(--gs-heart, #cc0000) 70%, white) var(--fill), #593039 var(--fill));clip-path:polygon(0 15%,15% 15%,15% 0,40% 0,40% 15%,60% 15%,60% 0,85% 0,85% 15%,100% 15%,100% 52%,85% 52%,85% 67%,70% 67%,70% 82%,56% 82%,56% 97%,44% 97%,44% 82%,30% 82%,30% 67%,15% 67%,15% 52%,0 52%);}
.wb .warning {color:#ffd9c9;background:#661d20;text-align:center;padding:calc(.8 * var(--mm));}
.wb .quest {background:#302314;border-left:calc(.9 * var(--mm)) solid var(--warm);padding:var(--pad);display:flex;flex-direction:column;gap:calc(1.2 * var(--mm));}
.wb .notes {gap:calc(2 * var(--mm));}
.wb .key {background:#6e4936;color:white;width:calc(10 * var(--mm));line-height:1.38;text-align:center;}
.wb .key.A {background:#994038;}
.wb .key.B {background:#1f624d;}
.wb .key.C {background:#324b91;}
.wb .quick .item {margin-top:calc(.55 * var(--mm));}
.wb .icon {display:inline-grid;place-items:center;flex:none;width:calc(8 * var(--mm)); aspect-ratio:1;}
.wb .icon:empty {display:none;}
.wb .icon.hero {width:calc(18 * var(--mm));}
.wb .icon canvas {display:block;width:100%;height:100%;image-rendering:pixelated;}
.wb .battle .enemy:only-child {grid-column:1/-1;}
.wb meter {display:block;width:100%;height:calc(4.2 * var(--mm));margin-top:calc(1 * var(--mm));appearance:none;}
.wb meter::-webkit-meter-bar {background:#442f35;border:0;border-radius:0;}
.wb meter::-webkit-meter-optimum-value {background:#ed6959;}
.wb .geargrid .item {justify-content:flex-start;text-align:left;}
.wb .geargrid.many {grid-template-columns:repeat(4,minmax(0,1fr));}
.wb .geargrid.many .item {justify-content:center;}
.wb .value .delta {margin-left:calc(.8 * var(--mm));}
.wb.narrow .geargrid.many {grid-template-columns:repeat(2,minmax(0,1fr));}
.wb .inventory .item {min-height:calc(13 * var(--mm));}
.wb .answer {text-align:center;padding:var(--gap);background:#242630;}
.wb .stock .item {text-align:left; width:100%;}
.wb .stock .item .caption:last-child {margin-left:auto;text-align:right;}
.wb .stock .caption {gap:calc(.4 * var(--mm));}
.wb.shop .selected {padding:var(--pad);}
.wb.shop .item .caption {gap:calc(.55 * var(--mm));}
.wb .stock button.item {padding:var(--pad);}
.wb .pager:empty {display:none;}
.wb .pager button {flex:0 1 34%;}
.wb .record {justify-content:space-between;}
.wb .maprow {display:flex;align-items:center;flex-wrap:wrap;gap:var(--gap);}
.wb .maprow h3 {flex:1;}
.wb .mapbox {flex:1;min-height:calc(20 * var(--mm));display:flex;align-items:center;justify-content:center;overflow:hidden;}
.wb .mapbox canvas {display:block; image-rendering:pixelated;}
.wb .mapbox.log {display:block;overflow:auto;}
.wb .legend {display:flex;flex-wrap:wrap;gap:var(--gap);justify-content:space-between;}
.wb .legend .gold:before {content:"";display:inline-block;margin-right:var(--gap);background:currentColor;width:.62em;height:.62em;transform:rotate(45deg);}
.wb.narrow .pair,.wb.narrow .scores {grid-template-columns:minmax(0,1fr);}
.wb.narrow .score {display:flex;justify-content:space-between;align-items:center;gap:var(--gap);}
.wb.narrow .actions,.wb.narrow .stock .item {flex-wrap:wrap;}
.wb.narrow .actions button {flex:1 0 36%;}
.wb.narrow .maprow h3 {flex-basis:100%;}
.wb.narrow .hearts i {width:calc(5.5 * var(--mm));height:calc(5.5 * var(--mm));}
.wb.narrow .worn {grid-template-columns:minmax(0,1fr);}
.wb.narrow .stock .item .caption:last-child {text-align:left; margin-left:0;}
/* The column can keep Status in its own pinned place. Panel links there
   cannot switch the adjacent set of tabs, which is already in view. */
.psc-place .wb.status > .actions {display:none;}
.wb.tight {--gap:calc(1.2 * var(--mm));--pad:calc(1.4 * var(--mm));}
.wb.tight .scores {grid-template-columns:repeat(3,minmax(0,1fr));}
.wb.tight .score {display:block;}
.wb.tight .life {flex-direction:column;align-items:flex-start;}
.wb.tight .hearts i {width:calc(4.5 * var(--mm));height:calc(4.5 * var(--mm));}
.wb.tight .worn {display:flex;justify-content:space-between;align-items:center;}
.wb.tight .worn .icon:not(:empty) + .label {display:none;}
.wb.tight .worn .quiet .icon {opacity:.4;}
.wb.tight.gear > .line {display:none;}
.wb.tight .icon.hero {width:calc(9 * var(--mm));}
.wb.tight .selected {gap:var(--gap);padding:var(--pad);}
.wb.tight .geargrid.many {grid-template-columns:repeat(4,minmax(0,1fr));}
.wb.tight .shortcuts {grid-template-columns:repeat(2,minmax(0,1fr));}
.wb.tight .inventory .item {min-height:calc(10 * var(--mm));padding-block:calc(.6 * var(--mm));}
.wb.tight .inventory .caption {flex:1;flex-direction:row;align-items:center;justify-content:space-between;}
.wb.tight .inventory .gold {white-space:nowrap;}
.wb.tight .battle {grid-template-columns:repeat(2,minmax(0,1fr));}
`;
