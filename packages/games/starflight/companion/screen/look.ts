// The look of the second-screen panels (engine.ts draws them in an element of class `sfx`). Sizes are
// in the surface's layout unit (--mm, 8.13 device pixels on the Duo's bottom screen): taps 12 units
// tall, gaps of 2. Three sizes of letters: text (--t), headings (--th) and figures (--tf); with the
// Game theme they are whole Sizes of the game's own letters (themeCss, from panelstyle.ts), without it
// units. Colour only where it means something: cyan places, amber leads and prices, green good, red
// bad, the game's blue for the one main button.

export const SCREEN_STYLE = `
.sfx { --u: var(--mm, 3.6px); --up: 1; --t: calc(var(--u) * 3.9 * var(--up)); --th: calc(var(--u) * 5 * var(--up)); --tf: calc(var(--u) * 6.4 * var(--up));
  --ink: #dfe4ec; --dimink: #9aa6bd; --place: #7fdcff; --lead: #ffc857; --ok: #6fe08a; --bad: #ff8b82; --edge: #2c3550; --card: #141b30; --blue: #2449c8;
  box-sizing: border-box; display: flex; flex-direction: column; gap: calc(var(--u) * 2); overflow: hidden; padding-bottom: calc(var(--u) * 0.8); background: #000; color: var(--ink);
  font: var(--t) / 1.15 system-ui, sans-serif; -webkit-tap-highlight-color: transparent; user-select: none; }
.sfx.ts-medium { --up: 1.25; }
.sfx.ts-large { --up: 1.5; }
/* columns of figures widen with the letters, a whole Size a step */
.sfx { --wide: 1; }
.sfx.ts-medium { --wide: 1.3; }
.sfx.ts-large { --wide: 1.6; }
.sfx *, .sfx *::before, .sfx *::after { box-sizing: border-box; }
.sfx p { margin: 0; }
.sfx .h { font-size: var(--th); }
.sfx .f { font-size: var(--tf); line-height: 1; }
.sfx b { font-weight: 600; }
.sfx .dim { color: var(--dimink); }
.sfx .place { color: var(--place); }
.sfx .lead { color: var(--lead); }
.sfx .ok { color: var(--ok); }
.sfx .bad { color: var(--bad); }
.sfx .faint { opacity: 0.42; }
.sfx .grow { flex: 1 1 auto; min-width: 0; }
.sfx .cut { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sfx .row { display: flex; align-items: center; gap: calc(var(--u) * 2); min-width: 0; }
.sfx .row.wrap { flex-wrap: wrap; }
.sfx .label { color: var(--dimink); }
.sfx .label.row { padding: 0 calc(var(--u) * 3); }

/* the line over every panel: the steel strip of the game's own console, with its blue readouts and a lamp */
.sfx .head { flex: none; display: flex; align-items: center; gap: calc(var(--u) * 1.5); min-height: calc(var(--u) * 10); padding: calc(var(--u) * 1) calc(var(--u) * 1.5); white-space: nowrap;
  background: linear-gradient(#8a8a8a 0 calc(var(--u) * 0.5), #6d6d6d 0 calc(100% - var(--u) * 0.6), #444 0); }
.sfx .lcd { min-width: 0; padding: calc(var(--u) * 0.9) calc(var(--u) * 2); background: var(--blue); color: #fff; border: calc(var(--u) * 0.35) solid; border-color: #3a3a3a #a8a8a8 #a8a8a8 #3a3a3a; }
.sfx .lcd.say { background: #000; color: var(--lead); white-space: normal; }
.sfx .lcd.warn { background: #a01414; }
.sfx .plate { color: #000; padding: 0 calc(var(--u) * 0.5); }
.sfx .lamp { flex: none; width: calc(var(--u) * 3); height: calc(var(--u) * 3); margin-left: calc(var(--u) * 1.5); border-radius: 50%; background: var(--ok); border: calc(var(--u) * 0.4) solid #2b2b2b; box-shadow: 0 0 calc(var(--u) * 1.6) var(--ok); }
.sfx .lamp.lead { background: var(--lead); box-shadow: 0 0 calc(var(--u) * 1.6) var(--lead); }
.sfx .lamp.bad { background: #ff3b30; box-shadow: 0 0 calc(var(--u) * 2) #ff3b30; }
.sfx .head .b { min-height: calc(var(--u) * 10); }

/* buttons and cards */
.sfx .b, .sfx button.card { font: inherit; color: inherit; text-align: inherit; text-transform: inherit; letter-spacing: inherit; cursor: pointer; }
.sfx .b { display: inline-flex; align-items: center; justify-content: center; gap: calc(var(--u) * 1.5); min-height: calc(var(--u) * 12); min-width: calc(var(--u) * 12);
  padding: 0 calc(var(--u) * 3); border: 2px solid var(--edge); border-radius: calc(var(--u) * 1.2); background: var(--card); white-space: nowrap; }
.sfx .b.go, .sfx .tabs .b, .sfx .b.big { font-size: var(--th); }
.sfx .b.go { background: var(--blue); border-color: #6d8cff; color: #fff; }
.sfx .b.on { border-color: var(--place); color: var(--place); }
.sfx .b.off { opacity: 0.45; }
.sfx .acts { flex: none; gap: calc(var(--u) * 2); }
.sfx .acts > .b { flex: 1 1 0; min-width: 0; padding: 0 calc(var(--u) * 1.5); }
.sfx .acts.fit > .b { flex: 1 1 auto; }
.sfx .side > .b, .sfx .scroll > .b { flex: none; width: 100%; }
.sfx .card { display: flex; flex-direction: column; gap: calc(var(--u) * 1); width: 100%; min-width: 0; padding: calc(var(--u) * 2) calc(var(--u) * 3);
  border: 0 solid; border-radius: calc(var(--u) * 0.6); background: var(--card); }
.sfx button.card { min-height: calc(var(--u) * 12); }
.sfx .card.row { flex-direction: row; align-items: center; }
.sfx .card.on { box-shadow: inset 0 0 0 2px var(--place); }
.sfx .card > span.grow { display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); }
.sfx .num { flex: none; width: calc(var(--u) * 13 * var(--wide)); text-align: right; }

/* the map's views, the one on show marked */
.sfx .seg .b.on { border-color: var(--place); }

/* a system's planets as tiles */
.sfx .tiles::-webkit-scrollbar, .sfx .scroll::-webkit-scrollbar, .sfx .stations::-webkit-scrollbar { display: none; }
.sfx .tiles { flex: 1 1 0; min-height: 0; overflow-y: auto; display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: max-content; gap: calc(var(--u) * 1.4); align-content: start; }
.sfx .tile.port { grid-column: span 2; }
.sfx .tile { flex-direction: row; align-items: center; gap: calc(var(--u) * 2.5); padding: calc(var(--u) * 1.2) calc(var(--u) * 2); }

.sfx .ores { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--u) * 2); }
.sfx .ore { justify-content: center; gap: calc(var(--u) * 0.3); padding: calc(var(--u) * 0.8) calc(var(--u) * 1.5) calc(var(--u) * 0.8) calc(var(--u) * 2); border-left-width: calc(var(--u) * 1.2); }
.sfx.tall .ores { grid-template-columns: repeat(auto-fill, minmax(calc(var(--u) * 34), 1fr)); }

.sfx .card.mid { align-items: center; justify-content: center; text-align: center; padding: calc(var(--u) * 2) calc(var(--u) * 1); }
.sfx .chip { flex: none; display: inline-block; width: calc(var(--u) * 3.4); height: calc(var(--u) * 3.4); border-radius: 50%; }
.sfx .pic { flex: none; display: block; image-rendering: pixelated; }
.sfx .bar { display: block; width: 100%; height: calc(var(--u) * 1.6); background: rgba(160, 176, 255, 0.16); overflow: hidden; }
.sfx .bar > i { display: block; height: 100%; background: var(--ok); }
.sfx .bar.fair > i { background: var(--lead); }
.sfx .bar.bad > i { background: var(--bad); }
.sfx .bar.plain > i { background: var(--place); }
.sfx .bar.foe > i { background: var(--bad); }
.sfx .crates { display: grid; grid-template-columns: repeat(20, 1fr); gap: calc(var(--u) * 0.4); }
.sfx .crates > i { aspect-ratio: 1; background: rgba(160, 176, 255, 0.16); }
.sfx .date { white-space: nowrap; }
.sfx .dot { flex: none; width: calc(var(--u) * 2.4); height: calc(var(--u) * 2.4); }
.sfx .fuelbar { position: relative; padding: calc(var(--u) * 0.6) 0; }
.sfx .fuelbar .bar { height: calc(var(--u) * 2.4); }
.sfx .fuelbar > i { position: absolute; top: 0; bottom: 0; width: calc(var(--u) * 0.6); background: #fff; }
.sfx .needle { flex: none; display: inline-block; width: calc(var(--u) * 6.5); height: calc(var(--u) * 6.5); background: var(--place);
  clip-path: polygon(50% 0, 95% 48%, 64% 48%, 64% 100%, 36% 100%, 36% 48%, 5% 48%); }

/* lists that do not fit scroll inside their part; the rest keeps its place */
.sfx .scroll { flex: 1 1 0; min-height: 0; overflow-y: auto; overflow-x: hidden; display: flex; flex-direction: column; scrollbar-width: none; }
.sfx .scroll.gap { gap: calc(var(--u) * 2); }
.sfx .scroll.gap.tight { gap: calc(var(--u) * 1.5); }
.sfx .scroll > * { flex: none; }

/* a picture beside the decision it is for */
.sfx .split { flex: 1 1 0; min-height: 0; display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: calc(var(--u) * 2.5); }
.sfx .split.even { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.sfx.tall .split { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1.5fr) minmax(0, 1fr); }
.sfx .stage { position: relative; min-width: 0; min-height: 0; overflow: hidden; border: calc(var(--u) * 0.8) solid #7a7a7a; border-radius: calc(var(--u) * 2); outline: calc(var(--u) * 0.35) solid #3434d8; outline-offset: calc(var(--u) * -0.1); background: #000; }
.sfx .stage > canvas.own, .sfx .stage > canvas.art { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; }
.sfx .side { display: flex; flex-direction: column; gap: calc(var(--u) * 2); min-width: 0; min-height: 0; }
.sfx .spot { position: absolute; left: calc(var(--u) * 1.5); top: calc(var(--u) * 1.5); padding: calc(var(--u) * 0.8) calc(var(--u) * 1.6); background: rgba(0, 0, 0, 0.72); }
.sfx .hangar .spot { background: none; }
.sfx .spot.low { top: auto; bottom: calc(var(--u) * 1.5); }

/* figures and facts */
.sfx .two-up, .sfx .three { display: grid; gap: calc(var(--u) * 2); }
.sfx .card.two-up, .sfx .card.three { align-items: end; }
.sfx .fig { display: flex; flex-direction: column; align-items: center; gap: calc(var(--u) * 1.2); min-width: 0; }
.sfx .gauge { display: flex; flex-direction: column; gap: calc(var(--u) * 1); }
.sfx .stack { display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); min-width: 0; }
.sfx .two-up { grid-template-columns: 1fr 1fr; }
.sfx .three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.sfx .facts { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: calc(var(--u) * 1) calc(var(--u) * 3); align-items: baseline; }
.sfx .two { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

/* Bridge: the window and a row a station, or the starport's doors */
.sfx .window { flex: 1 1 0; min-height: calc(var(--u) * 12); }
.sfx.tall .window { flex: none; height: calc(var(--u) * 34); }
.sfx .stations { flex: none; display: flex; flex-direction: column; gap: calc(var(--u) * 0.7); max-height: 86%; overflow-y: auto; }
.sfx .station { flex: none; display: grid; grid-template-columns: minmax(0, 31%) minmax(0, 1fr); align-items: center; gap: calc(var(--u) * 2.5); min-width: 0; padding: calc(var(--u) * 0.4) calc(var(--u) * 0.6) calc(var(--u) * 0.4) calc(var(--u) * 2); background: var(--card); }
.sfx.tall .station { grid-template-columns: minmax(0, 1fr); gap: calc(var(--u) * 1); padding: calc(var(--u) * 1.2) calc(var(--u) * 1.5); }
.sfx .who { display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); min-width: 0; }
.sfx .orders { display: flex; flex-wrap: wrap; gap: calc(var(--u) * 1); }
.sfx .orders .b { flex: 1 1 0; min-width: max-content; padding: 0 calc(var(--u) * 1); }
.sfx .orders.faint { opacity: 1; }
.sfx .orders.faint .b { opacity: 0.45; }
.sfx .foot { flex: none; }
.sfx .doors { flex: 1 1 0; min-height: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-auto-rows: minmax(0, 1fr); gap: calc(var(--u) * 2); }
.sfx .doors .dock { grid-column: span 2; }
.sfx.tall .doors { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.sfx button.door { align-items: center; justify-content: space-evenly; text-align: center; gap: calc(var(--u) * 1.5); padding: calc(var(--u) * 1.5) calc(var(--u) * 1); }
.sfx .sign { display: flex; flex-direction: column; gap: calc(var(--u) * 1); }

/* Mission, Planets and Log */
.sfx .goal p, .sfx .msg p { line-height: 1.35; }
.sfx .b.inline { display: inline; min-height: 0; min-width: 0; padding: 0 calc(var(--u) * 0.6); border: 0; background: rgba(127, 220, 255, 0.14); color: var(--place); font: inherit; }
.sfx .card .acts { margin-top: calc(var(--u) * 1); }
.sfx .globes.roomy { gap: calc(var(--u) * 3); align-items: end; }
.sfx .elements { display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(var(--u) * 48 * var(--wide)), 1fr)); gap: calc(var(--u) * 0.8) calc(var(--u) * 5); }
/* larger letters start with the small ones: what is already large grows only with Large */
.sfx.ts-medium .card.three, .sfx.ts-large .card.three, .sfx.ts-medium .card .three, .sfx.ts-large .card .three { grid-template-columns: 1fr; gap: calc(var(--u) * 0.8); }
.sfx.ts-medium .three .fig, .sfx.ts-large .three .fig { flex-direction: row-reverse; justify-content: space-between; }
.sfx.ts-medium .acts, .sfx.ts-large .acts { flex-wrap: wrap; gap: calc(var(--u) * 1); }
.sfx.ts-medium .acts > .b, .sfx.ts-large .acts > .b { flex: 1 1 auto; min-width: max-content; }
.sfx.ts-medium .sign > .dim, .sfx.ts-large .sign > .dim { display: none; }
.sfx.ts-medium .ores, .sfx.ts-large .ores { grid-template-columns: 1fr; }
.sfx.ts-medium .ore, .sfx.ts-large .ore { flex-direction: row; justify-content: space-between; align-items: center; min-height: calc(var(--u) * 10); }
.sfx.ts-medium .crew > .card, .sfx.ts-large .crew > .card { flex: none; }
/* the crew: skills go under the name and health, each card as tall as it needs */
.sfx.ts-medium .man, .sfx.ts-large .man { grid-template-columns: minmax(0, 1fr) minmax(0, 32%); row-gap: calc(var(--u) * 1); }
.sfx.ts-medium .man .skills, .sfx.ts-large .man .skills { grid-column: 1 / -1; }
.sfx.ts-medium .crew > .card, .sfx.ts-large .crew > .card { max-height: none; padding: calc(var(--u) * 1.5) calc(var(--u) * 3); }
/* the picture gives room to the words, and the ship's systems move beside it */
.sfx.ts-medium .split, .sfx.ts-large .split { grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); }
.sfx.ts-medium .only-small, .sfx.ts-large .only-small { display: none; }
.sfx.ts-compact .only-big { display: none; }
.sfx.ts-medium .hangar .spot .dim, .sfx.ts-large .hangar .spot .dim { display: none; }
.sfx.ts-medium .seg, .sfx.ts-large .seg { flex-wrap: nowrap; }
/* what the hold holds: the name over its amount and worth */
.sfx.ts-medium .goods.label, .sfx.ts-large .goods.label { display: none; }
.sfx.ts-medium .card.goods, .sfx.ts-large .card.goods { grid-template-columns: minmax(0, 1fr) auto; row-gap: calc(var(--u) * 0.6); }
.sfx.ts-medium .card.goods > :first-child, .sfx.ts-large .card.goods > :first-child { grid-column: 1 / -1; }
.sfx.ts-medium .card.goods > :nth-child(2), .sfx.ts-large .card.goods > :nth-child(2) { text-align: left; }
/* the view on show is named on the tab: only the others are offered */
.sfx.ts-medium .seg > .b.on, .sfx.ts-large .seg > .b.on { display: none; }
/* and on the Bridge: the orders go under the station's name, the window gives way, figures stay a Size under the heads */
.sfx.ts-medium .window, .sfx.ts-large .window { display: none; }
.sfx.ts-medium .stations, .sfx.ts-large .stations { flex: 1 1 0; max-height: none; gap: calc(var(--u) * 1.2); }
.sfx.ts-medium .station { flex: 1 0 auto; grid-template-columns: minmax(0, 36%) minmax(0, 1fr); }
.sfx.ts-large .station { grid-template-columns: minmax(0, 1fr); }

/* Ship */
.sfx .hangar, .sfx .radar { flex: 1 1 0; min-height: 40%; }
.sfx .systems { flex: none; display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--u) * 1.5) calc(var(--u) * 3); }
.sfx .systems.one { grid-template-columns: minmax(0, 1fr); }
.sfx .systems > div { display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); }
.sfx .spec { gap: calc(var(--u) * 0.7) calc(var(--u) * 3); }
.sfx .spec > .row { line-height: 1.1; flex-wrap: wrap; row-gap: 0; }
.sfx .spec > .row > .grow { min-width: max-content; }
.sfx .spec > .row > b { margin-left: auto; }
.sfx .spec b { white-space: nowrap; }
.sfx .globes { gap: calc(var(--u) * 0.4); }
.sfx .door.dock > .pic { margin: calc(var(--u) * -4) 0; }
.sfx .goods { display: grid; grid-template-columns: minmax(0, 1fr) calc(var(--u) * 12 * var(--wide)) calc(var(--u) * 18 * var(--wide)); align-items: center; gap: calc(var(--u) * 2); }
.sfx .goods > :nth-child(n + 2) { text-align: right; }
.sfx .goods.label { padding: 0 calc(var(--u) * 3); }
.sfx .ruled > .row { padding: calc(var(--u) * 1.4) calc(var(--u) * 1); border-bottom: 1px solid rgba(140, 156, 255, 0.28); }
.sfx .ruled .num { width: calc(var(--u) * 14 * var(--wide)); }
.sfx .man { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 0.7fr) minmax(0, 2.6fr); align-items: center; gap: calc(var(--u) * 4); padding: calc(var(--u) * 1) calc(var(--u) * 3); }
.sfx .man.label { flex: none; padding-top: 0; padding-bottom: 0; }
.sfx .crew > .card { flex: 1 1 0; min-height: calc(var(--u) * 11.5); max-height: calc(var(--u) * 17); padding-top: 0; padding-bottom: 0; }
.sfx.tall .man { grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); row-gap: calc(var(--u) * 1); }
.sfx.tall .man .skills { grid-column: 1 / -1; }
.sfx .skills { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: calc(var(--u) * 1); text-align: center; }
.sfx .column { display: flex; flex-direction: column; gap: calc(var(--u) * 2); min-height: 0; }
.sfx .stage.column { border: 0; border-radius: 0; outline: 0; background: none; overflow: visible; }

/* A pinned PC map can be nearly square but have room for only one column of words.
   Keep the picture in view and scroll the whole list of readings and controls together. */
.psc-place .sfx { container: sf-column / inline-size; }
@container sf-column (max-width: 35em) {
  .sfx .head, .sfx .split { --u: min(var(--mm), 0.8cqi); --th: var(--t); --tf: var(--t); }
  .sfx .side [data-key="near"] .num { width: 5ch; }
  .sfx .head .lcd.grow { white-space: normal; overflow-wrap: anywhere; }
  .sfx .head .lcd:not(.grow), .sfx .head .b { flex: none; }
  .sfx[data-sfpanel="map"] .split { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) minmax(0, 1fr); }
  .sfx[data-sfpanel="map"] .split[data-key="galaxy"] { grid-template-rows: minmax(0, 2fr) minmax(0, 3fr); }
  .sfx .side { overflow-y: auto; scrollbar-width: thin; }
  .sfx .side > :is(.scroll, .tiles, .card) { flex: none; overflow: visible; }
  .sfx .side .acts { flex-wrap: wrap; }
  .sfx .side .acts > .b { flex: 1 1 auto; min-width: max-content; }
  .sfx .side > .seg { order: -1; }
}
`;

/** The panels in the game's letters and frame: `on` holds while the Game theme shows (panelstyle.ts). */
export const themeCss = (on: string): string => `
  ${on} .sfx { --t: calc(var(--gs-step) * (var(--gs-kb) + var(--sf-up))); --th: calc(var(--gs-step) * (var(--gs-kh) + var(--sf-up-h)));
    --tf: calc(var(--gs-step) * (var(--gs-kh) + 1 + var(--sf-up-h))); --ink: var(--gs-text); --edge: var(--gs-light); --card: rgba(52, 64, 214, 0.26); --blue: var(--gs-box, #2449c8);
    font-family: var(--gs-font), system-ui, sans-serif; font-size: var(--t); text-transform: uppercase; line-height: 1.25; }
  ${on} .sfx { --sf-up: 0; --sf-up-h: 0; }
  ${on} .sfx.ts-medium { --sf-up: 1; --sf-up-h: 0; }
  ${on} .sfx.ts-large { --sf-up: 2; --sf-up-h: 1; }
  ${on} .sfx * { font-size: inherit; font-weight: normal; }
  ${on} .sfx .h, ${on} .sfx .b.go, ${on} .sfx .tabs .b, ${on} .sfx .b.big { font-size: var(--th); }
  ${on} .sfx .f { font-size: var(--tf); }
  ${on} .sfx .b { background: none; border-color: transparent; border-radius: 0; border-image: var(--gs-button) var(--gs-button-slice) fill / var(--gs-button-fw) round; image-rendering: pixelated; }
  ${on} .sfx .b.go { border-image: var(--gs-button) var(--gs-button-slice) / var(--gs-button-fw) round; background: var(--blue); color: #fff; }
  ${on} .sfx .b.on { color: var(--place); }
  ${on} .sfx .b { border-width: var(--gs-button-fw); }
  ${on} .sfx .b.go { background-clip: padding-box; }
`;
