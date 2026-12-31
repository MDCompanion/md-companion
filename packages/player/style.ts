// The player's look: its style sheet and the stage it draws into (mountPlayer puts both on the page).

import { HAND_SCREEN } from "./touch.ts";

/**
 * The menu on a screen in the hands: read at arm's length, so every word of a page is at least 2.0 mm (a capital)
 * and light, and rows and buttons grow with the letters. `on`: the card it is for; `size`: its letters.
 */
const inHand = (on: string, size: string) => `
  ${on}.sfp-card { font-size: ${size}; }
  ${on} .sfp-item { min-height: 1.9em; padding: 2px 12px; }
  ${on} .sfp-tab, ${on} .sfp-leavebtn { min-height: 1.9em; }
  /* One box for the four tabs and every page of theirs, so the tabs, the foot and the leaving buttons never move. */
  ${on}.sfp-paged { width: min(45em, 100%); height: 100%; }
  ${on} .sfp-back { font-size: 1.25em; width: 1.7em; height: 1.5em; }
  ${on} .sfp-arrow { height: 38px; }
  ${on} kbd { font-size: 1em; line-height: 1; }
  ${on} .sfp-cell { font-size: 1em; line-height: 1.15; }
  ${on} .sfp-hintline { font-size: 1em; line-height: 1.2; min-height: 2.6em; }
  /* Full-height lists can give unused hint space back to the rows without moving the tabs. */
  ${on} .sfp-hintline.sfp-compact { min-height: 0; }
  ${on} .sfp-hintline.sfp-compact:empty { display: none; }
  ${on} .sfp-legend, ${on} .sfp-detail, ${on} .sfp-tag, ${on} .sfp-group { font-size: 1em; }
  ${on} .sfp-body, ${on} .sfp-body th, ${on} .sfp-body .sfp-small { font-size: 1em; }
  ${on} .sfp-tab, ${on} .sfp-detail, ${on} .sfp-group, ${on} .sfp-cell, ${on} .sfp-body, ${on} .sfp-body th, ${on} .sfp-body .sfp-small { color: #d5d9e2; }
  ${on} .sfp-tab.sfp-on, ${on} .sfp-cell.sfp-cellfocus { color: #fff; }
  ${on} .sfp-cell.sfp-waiting { color: #e8c170; }
  ${on} .sfp-tab.sfp-off, ${on} .sfp-disabled, ${on} .sfp-disabled .sfp-detail, ${on} .sfp-disabled .sfp-choice { color: #8f97a8; }
  ${on} .sfp-group { padding: 0.2em 12px 0; }
  /* Always drawn while a page goes on below: rows out of sight are not to be missed. */
  ${on} .sfp-scroll::-webkit-scrollbar { width: 5px; }
  ${on} .sfp-scroll::-webkit-scrollbar-thumb { background: #7f8799; border-radius: 3px; }
`;

/** A short screen of a handheld with its own controller, and its letters (see the note at the end of the style sheet). */
export const HELD_SCREEN = "(max-height: 520px)";
export const HELD_LETTERS = "max(15px, 4.16vh)";
/** The letters on HAND_SCREEN. */
export const HAND_LETTERS = "24px";

export const STYLE = `
.sfp, .sfp * { box-sizing: border-box; }
.sfp { position: relative; display: flex; flex-direction: column; min-height: 0; min-width: 0; flex: 1; font: 15px/1.4 system-ui, "Segoe UI", Roboto, sans-serif; color: #d5d9e2; }
.sfp [hidden] { display: none !important; }
.sfp kbd { display: inline-block; min-width: 1.7em; text-align: center; background: #1b1f2a; border: 1px solid #3a4154; border-bottom-width: 2px; border-radius: 5px; padding: 0 6px; font: 600 0.86em/1.55 system-ui, "Segoe UI", Roboto, sans-serif; color: #e6e9f0; }
/* The picture, and the few things that may lie over it. */
.sfp-stage { position: relative; flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; background: #000; }
.sfp-stage > canvas { all: revert; image-rendering: pixelated; image-rendering: crisp-edges; background: #000; outline: none; flex: none; }
/* The aid's arrows sit over the picture and scale with it. The bitmap is transparent, so the game shows through. */
.sfp-stage > canvas[data-id="aid"], .sfp-stage > canvas[data-id="ownsize"] { position: absolute; z-index: 1; pointer-events: none; background: transparent; }
.sfp-idle .sfp-stage { cursor: none; }
.sfp-menubtn { all: unset; box-sizing: border-box; position: absolute; top: 10px; right: 10px; width: 44px; height: 44px; border-radius: 10px; background: #0b0d12cc; border: 1px solid #ffffff33; color: #fff; display: grid; place-items: center; cursor: pointer; opacity: 0.65; transition: opacity 0.3s; z-index: 2; }
.sfp-menubtn:hover { opacity: 1; }
.sfp-idle .sfp-menubtn { opacity: 0; pointer-events: none; }
/* A game's map over the picture (PlayerHandle.setQuickView): its button sits beside the menu's and fades with it. */
.sfp-quickbtn { all: unset; box-sizing: border-box; position: absolute; top: 10px; right: 62px; width: 44px; height: 44px; border-radius: 10px; background: #0b0d12cc; border: 1px solid #ffffff33; color: #fff; display: grid; place-items: center; cursor: pointer; opacity: 0.65; transition: opacity 0.3s; z-index: 2; }
.sfp-quickbtn:hover { opacity: 1; }
.sfp-idle .sfp-quickbtn { opacity: 0; pointer-events: none; }
.sfp-touchon .sfp-quickbtn { visibility: hidden; }
.sfp-quick { position: absolute; inset: 0; z-index: 5; background: #05070ceb; display: flex; flex-direction: column; padding: 10px; touch-action: none; }
.sfp-quickhead { flex: none; display: flex; align-items: center; gap: 10px; min-height: 44px; padding-right: 52px; margin-bottom: 6px; }
.sfp-quickhead b { color: #fff; font-weight: 650; }
.sfp-quickhead span { flex: 1; min-width: 0; color: #9aa3b5; font-size: 13px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.sfp-quickclose { all: unset; box-sizing: border-box; flex: none; width: 44px; height: 44px; border-radius: 10px; background: #e8c17033; border: 1px solid #e8c170aa; color: #fff; display: grid; place-items: center; cursor: pointer; }
.sfp-quickroot { flex: 1; min-height: 0; min-width: 0; overflow: hidden; color: #dfe4ec; }
/* On-screen pad: the overlay ignores touches, the buttons take them. Shown on a touch screen. */
.sfp-touch { position: absolute; inset: 0; z-index: 3; pointer-events: none; }
.sfp-touchon .sfp-menubtn { visibility: hidden; }
.sfp-touchon .sfp-stage { touch-action: none; }
.sfp-dpad, .sfp-tbtn, .sfp-tmenu, .sfp-tquick, .sfp-tmark, .sfp-tstart { pointer-events: auto; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
.sfp-dpad { position: absolute; border-radius: 50%; background: #0b0d1273; border: 2px solid #ffffff73; }
.sfp-dpad::before, .sfp-dpad::after { content: ""; position: absolute; left: 50%; top: 50%; background: #ffffffcc; border-radius: 2px; transform: translate(-50%, -50%); }
.sfp-dpad::before { width: 28%; height: 72%; }
.sfp-dpad::after { width: 72%; height: 28%; }
.sfp-dpad.sfp-down { background: #e8c1708c; }
.sfp-face { position: absolute; display: grid; grid-template-columns: var(--s, 52px); gap: 8px; pointer-events: none; }
.sfp-face.sfp-sixpad { grid-template-columns: repeat(3, var(--s, 52px)); }
.sfp-face:not(.sfp-sixpad) .sfp-six { display: none; }
.sfp-tbtn, .sfp-tmenu, .sfp-tquick, .sfp-tmark, .sfp-tstart { position: absolute; margin: 0; padding: 0; color: #fff; background: #0b0d1273; border: 2px solid #ffffff73; font: 700 16px/1 system-ui, "Segoe UI", Roboto, sans-serif; display: grid; place-items: center; }
.sfp-face .sfp-tbtn { position: static; width: var(--s, 52px); height: var(--s, 52px); }
.sfp-tbtn, .sfp-tstart { border-radius: 50%; }
/* A word on a round button: small enough for two lines of it. */
.sfp-tbtn.sfp-tword { font-size: calc(var(--s, 52px) * 0.27); text-align: center; }
.sfp-tmenu, .sfp-tquick { border-radius: 10px; }
.sfp-tquick { top: 10px; right: 62px; width: 44px; height: 44px; }
/* The test report's Mark button (Advanced > Test report > Mark button): left of the map's place. */
.sfp-tmark { top: 10px; right: 114px; height: 44px; padding: 0 10px; border-radius: 10px; font-size: 14px; }
.sfp-tmark[hidden] { display: none; }
.sfp-tbtn.sfp-down, .sfp-tstart.sfp-down { background: #e8c1708c; }
.sfp-pill { background: #0b0d12e6; border: 1px solid #ffffff33; border-radius: 999px; padding: 6px 16px; color: #fff; font-weight: 600; white-space: nowrap; }
.sfp-toasts { position: absolute; top: 14px; left: 50%; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 6px; pointer-events: none; z-index: 1001; max-width: calc(100% - 130px); }
.sfp-toast { white-space: normal; text-align: center; transition: opacity 0.4s; animation: sfp-in 0.18s ease-out; }
.sfp-toast.sfp-out { opacity: 0; }
@keyframes sfp-in { from { opacity: 0; transform: translateY(-6px); } }
.sfp-notice button:focus { outline: 3px solid #e8c170; outline-offset: 2px; }
.sfp-notice button { display: block; width: 100%; margin-top: 10px; padding: 8px 12px; font: inherit; color: #fff; background: #1d2230; border: 1px solid #e8c170; border-radius: 8px; cursor: pointer; }
.sfp-nosave { position: absolute; bottom: 14px; left: 14px; pointer-events: none; z-index: 2; font-size: 13px; }
.sfp-badge { position: absolute; top: 14px; left: 14px; pointer-events: none; z-index: 2; font-size: 14px; }
.sfp-hint { position: absolute; left: 50%; bottom: 5%; transform: translateX(-50%); background: #000c; border: 1px solid #5a74b8; border-radius: 8px; padding: 8px 16px; color: #fff; font-weight: 600; font-size: 16px; pointer-events: none; white-space: nowrap; max-width: 96%; }
.sfp-notice { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); background: #0b0d12f2; border: 1px solid #e8c170; border-radius: 10px; padding: 14px 20px; color: #fff; font-weight: 600; font-size: 16px; text-align: center; max-width: min(520px, 92%); max-height: 92%; overflow: auto; overflow-wrap: anywhere; z-index: 4; }
.sfp-info { position: absolute; left: 10px; bottom: 8px; display: flex; flex-wrap: wrap; gap: 2px 14px; background: #0b0d12cc; border-radius: 6px; padding: 3px 9px; font-size: 12px; font-variant-numeric: tabular-nums; pointer-events: none; z-index: 2; max-width: calc(100% - 20px); }
.sfp-info .sfp-input { color: #e8c170; }
.sfp-info .sfp-status { color: #9aa1b0; }
.sfp-info .sfp-warn { color: #ff8b82; font-weight: 600; }
.sfp-log { margin: 0; padding: 6px 8px; height: 30%; flex: none; overflow: auto; background: #0b0d12; border-top: 1px solid #2b2f3a; font: 11px/1.45 ui-monospace, Consolas, monospace; color: #9aa3b2; white-space: pre-wrap; }
/* The menu: over the whole window, so it has room however small the picture's share of the page is. */
.sfp-overlay { position: fixed; inset: 0; z-index: 1000; background: #05070cc4; display: flex; align-items: center; justify-content: center; padding: 12px; }
.sfp-card { font-size: clamp(16px, 1.55vmin, 22px); width: min(27.5em, 100%); max-height: 100%; overflow: hidden; display: flex; flex-direction: column; background: #12151c; border: 1px solid #2f3545; border-radius: 14px; padding: 10px; box-shadow: 0 18px 60px #000c; outline: none; color: #d5d9e2; }
.sfp-scroll { flex: 1 1 auto; min-height: 0; overflow: auto; }
.sfp-head, .sfp-hintline, .sfp-legend { flex: none; }
.sfp-head { display: flex; align-items: center; gap: 4px; padding: 2px 4px 8px; min-height: 48px; }
.sfp-head h2 { margin: 0; padding: 0 8px; font: 600 1.2em/1.2 system-ui, "Segoe UI", Roboto, sans-serif; color: #fff; flex: 1; letter-spacing: 0; text-transform: none; border: none; display: block; }
.sfp-back { all: unset; box-sizing: border-box; width: 40px; height: 40px; border-radius: 8px; display: grid; place-items: center; cursor: pointer; font-size: 24px; line-height: 1; color: #aab2c5; flex: none; }
.sfp-back:hover { background: #232838; color: #fff; }
.sfp-back:focus-visible { outline: 2px solid #93baff; outline-offset: -2px; }
.sfp-body { padding: 0 12px 10px; color: #b9c0cf; font-size: 0.94em; }
.sfp-body.sfp-reading { box-shadow: inset 3px 0 0 #93baff; }
.sfp-body p { margin: 0 0 0.6em; }
.sfp-body b { color: #fff; font-weight: 600; }
.sfp-body table { width: 100%; border-collapse: collapse; margin: 0 0 0.7em; }
.sfp-body td, .sfp-body th { padding: 0.32em 0.7em 0.32em 0; border-bottom: 1px solid #232838; text-align: left; vertical-align: middle; font-size: 1em; }
.sfp-body th { color: #7f8799; font-weight: 500; font-size: 0.82em; text-transform: uppercase; letter-spacing: 0.06em; padding-top: 0.8em; }
.sfp-body td:first-child { color: #fff; white-space: nowrap; }
.sfp-body .sfp-small { font-size: 0.9em; color: #8f97a8; }
.sfp-item { display: flex; align-items: center; gap: 10px; min-height: max(46px, 2.9em); padding: 3px 12px; border-radius: 9px; border: 1px solid transparent; cursor: pointer; user-select: none; -webkit-user-select: none; }
.sfp-item.sfp-disabled { color: #929caf; cursor: default; }
.sfp-label { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.sfp-detail { color: #bbc9e0; font-variant-numeric: tabular-nums; text-align: right; max-width: 50%; overflow-wrap: anywhere; }
.sfp-more { flex: none; width: 1.6em; text-align: center; color: #bbc9e0; font-size: 1.4em; line-height: 1; }
.sfp-disabled .sfp-detail, .sfp-disabled .sfp-choice, .sfp-disabled .sfp-more { color: #929caf; }
.sfp-disabled .sfp-arrow { visibility: hidden; }
.sfp-tag { display: inline-block; max-width: calc(100% - 8px); font-size: 0.85em; border: 1px solid #5a74b8; color: #c5d8ff; border-radius: 4px; padding: 0 5px; margin-left: 8px; }
.sfp-check { width: 1em; flex: none; color: #f2c976; font-weight: 700; }
.sfp-choice { display: flex; align-items: center; color: #f2c976; font-weight: 600; flex: 0 1 auto; max-width: 100%; }
.sfp-arrow { width: max(36px, 1.6em); height: max(38px, 1.7em); flex: none; display: grid; place-items: center; border-radius: 7px; color: #bbc9e0; font-size: 1.4em; line-height: 1; }
.sfp-arrow:hover { background: #3a4870; color: #fff; }
.sfp-arrow.sfp-end { opacity: 0.32; }
.sfp-val { min-width: 7.2em; text-align: center; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.sfp-thumb { width: 4em; height: 2.5em; object-fit: contain; border-radius: 4px; background: #000; border: 1px solid #2f3545; flex: none; display: block; }
@media (min-width: 640px) and (min-height: 600px) {
  .sfp-gallery .sfp-item img.sfp-thumb { width: 8em; height: 5.6em; }
}
.sfp-thumb.sfp-none { background: none; border-style: dashed; }
/* Display > Layout: each layout this screen offers, in proportion (layoutpage.ts). */
.sfp-lays { display: flex; flex-wrap: wrap; gap: 10px; padding: 4px 12px 10px; }
.sfp-lay { cursor: pointer; padding: 4px; border-radius: 6px; border: 2px solid transparent; }
.sfp-lay.sfp-lay-on { border-color: #e8c170; }
.sfp-lay-screen { position: relative; background: #000; outline: 1px solid #56617f; }
.sfp-lay-game, .sfp-lay-place { position: absolute; box-sizing: border-box; display: flex; align-items: center; justify-content: center; text-align: center; overflow: hidden; font-size: 10px; line-height: 1.15; color: #fff; }
.sfp-lay-game { background: #3a6b4a; }
.sfp-lay-place { background: #23407e; outline: 1px solid #000; }
.sfp-lay-name { font-size: 0.8em; color: #cfd6e4; margin-top: 4px; text-align: center; }
.sfp-hintline { min-height: 3.4em; padding: 8px 12px 0; margin-top: 8px; border-top: 1px solid #232838; color: #d5d9e2; font-size: 0.85em; }
.sfp-hintline, .sfp-body, .sfp-head h2 { overflow-wrap: anywhere; }
.sfp-group { display: flex; align-items: flex-end; gap: 10px; padding: 0.9em 12px 0.2em; color: #7f8799; font-size: 0.78em; text-transform: uppercase; letter-spacing: 0.06em; }
.sfp-group > span:first-child { flex: 1; }
.sfp-divider { height: 1px; margin: 3px 12px; background: #354055; }
.sfp-context { padding: 0.25em 12px; color: #bbc9e0; font-weight: 600; overflow-wrap: anywhere; }
.sfp-cells { display: flex; align-items: center; gap: 10px; flex: none; }
.sfp-keycells { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; width: 12.5em; }
.sfp-padcells { display: flex; justify-content: flex-end; min-width: 8.5em; }
.sfp-cell { display: inline-block; min-width: 2.2em; text-align: center; background: #1b1f2a; border: 1px solid #3a4154; border-bottom-width: 2px; border-radius: 6px; padding: 0.1em 0.5em; font-weight: 600; font-size: 0.9em; color: #e6e9f0; white-space: nowrap; cursor: pointer; }
.sfp-cell.sfp-fixed { color: #8f97a8; border-style: dashed; border-bottom-width: 1px; }
.sfp-cell.sfp-cellfocus { border-color: #e8c170; box-shadow: 0 0 0 1px #e8c170; color: #fff; }
.sfp-cell.sfp-waiting { color: #e8c170; border-color: #e8c170; }
/* What the buttons do on the row in focus: at the foot, beside the leaving buttons. */
.sfp-legend { flex: 1 1 0; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 2px 14px; padding: 0 4px; color: #d5d9e2; font-size: 0.78em; }
.sfp-legend > span { white-space: nowrap; }
.sfp-legend:empty, .sfp-tabkey:empty { display: none; }
.sfp-tabkey { flex: none; }
/* Controls: what the controller's buttons do in this game, under the rows. */
.sfp-does { margin-top: 2px; padding: 2px 12px; border-top: 1px solid #232838; line-height: 1.2; }
.sfp-does > b { color: #fff; font-weight: 600; }
.sfp-doescols { display: flex; flex-wrap: wrap; gap: 2px 24px; }
.sfp-doescols > div { flex: 1 1 auto; display: grid; grid-template-columns: auto 1fr; align-content: start; align-items: center; gap: 2px 9px; }
.sfp-doescols kbd { justify-self: end; }
/* The sections as tabs along the top; every page but a question as wide as they need. */
.sfp-card.sfp-sections, .sfp-card.sfp-paged { width: min(40em, 100%); }
.sfp-card.sfp-wide { width: min(45em, 100%); }
.sfp-tabs { flex: 1; min-width: 0; display: flex; gap: 4px; }
.sfp-tab { flex: 1 1 0; min-width: 0; min-height: max(46px, 2.9em); display: flex; align-items: center; justify-content: center; padding: 0 6px; border-radius: 9px; border: 1px solid transparent; border-bottom: 3px solid transparent; color: #b9c0cf; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; user-select: none; -webkit-user-select: none; }
.sfp-tab.sfp-off { color: #929caf; }
.sfp-tab.sfp-on { background: #1b1f2a; border-bottom-color: #f2c976; color: #fff; }
@media (hover: hover) { .sfp-tab:hover { background: #232838; } }
.sfp-item.sfp-focus, .sfp-tab.sfp-focus { background: #25385a; border-color: #93baff; box-shadow: inset 0 0 0 1px #93baff; color: #fff; }
.sfp-tab.sfp-focus { border-bottom-color: #f2c976; }
.sfp-focus .sfp-detail, .sfp-focus .sfp-more, .sfp-focus .sfp-arrow { color: #fff; }
.sfp-item.sfp-warn { color: #ffb5aa; }
/* The leaving bar: on every page, at the foot, never scrolled away. */
.sfp-leave { flex: none; display: flex; gap: 8px; padding-top: 8px; }
.sfp-leavebtn { flex: 0 1 8em; min-width: 0; min-height: max(46px, 2.9em); display: flex; align-items: center; justify-content: center; padding: 0 10px; border-radius: 9px; border: 1px solid #4a3034; background: #1a1416; color: #e39a8c; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; user-select: none; -webkit-user-select: none; }
.sfp-leavebtn:hover { background: #2a1c1f; }
.sfp-leavebtn.sfp-focus { background: #3a2326; border-color: #ffb5aa; box-shadow: inset 0 0 0 1px #ffb5aa; color: #fff; }
/* A 720-line window: a little less height per row and around the headings and the line of help. */
@media (max-height: 800px) { .sfp-item, .sfp-tab, .sfp-leavebtn { min-height: max(40px, 2.5em); } .sfp-group { padding-top: 0.6em; } .sfp-hintline { min-height: 2.6em; } }
/* A short screen (a handheld held sideways, such as the Duo's top screen, 469 CSS pixels): the card
   fills the height, headings go (the tabs and the foot stay), and the rows keep their height. */
@media (max-height: 520px) { .sfp-overlay { padding: 0 6px; } .sfp-card { font-size: 15px; padding: 4px; } .sfp-head { min-height: 36px; padding-bottom: 2px; } .sfp-back { width: 2.1em; height: 2.1em; } .sfp-item, .sfp-tab, .sfp-leavebtn { min-height: 2.1em; } .sfp-leave { padding-top: 3px; } .sfp-hintline { min-height: 2.6em; padding-top: 2px; margin-top: 2px; } .sfp-group:not(.sfp-bindgroup) { display: none; } }
@media (max-height: 520px) {
  .sfp-divider { margin-block: 0; }
  .sfp-sections .sfp-context { display: none; }
}
/* A narrow window: let a long choice use a second line without shrinking the arrows or the text. */
@media (max-width: 560px) {
  .sfp-setting { flex-wrap: wrap; row-gap: 0; }
  .sfp-choice { margin-left: auto; }
  .sfp-val { min-width: 4em; }
  .sfp-tabs { gap: 0; }
  .sfp-tab { flex-basis: auto; padding-inline: 2px; }
  .sfp-leave { flex-wrap: wrap; }
  .sfp-leavebtn { flex: 1 1 40%; }
  .sfp-legend { flex-basis: 100%; }
}
@media (max-width: 460px) {
  .sfp-sections .sfp-head { flex-wrap: wrap; }
  .sfp-sections .sfp-back { margin-left: auto; }
  .sfp-tabkey:not(:empty) + .sfp-tabs { order: 1; flex-basis: 100%; }
}
@media (max-width: 360px) { .sfp-tabs { order: 1; flex-basis: 100%; } }
/* A handheld with its own controller and a short screen (Retroid Pocket Duo's top screen, Flip 2: 5.5 inches,
   1920 x 1080). The size goes by the screen's height, so it is the same on the glass whatever the system's
   density: 4.16% of 68.5 mm is 2.85 mm, and a capital of Android's Roboto is 0.711 of that. */
@media ${HELD_SCREEN} {${inHand(".sfp-held", HELD_LETTERS)}}
/* 1280 x 800 on 7 inches (Steam Deck's own screen): 24 pixels are 2.83 mm. On a monitor the PC's sizes stand. */
@media ${HAND_SCREEN} {${inHand(".sfp-card", HAND_LETTERS)}}
`;

const MENU_ICON = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;

const MAP_ICON = `<svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><path d="M2 5.5l5.5-2.5 7 2.5 5.5-2.5v13.5l-5.5 2.5-7-2.5-5.5 2.5z M7.5 3v13.5 M14.5 5.5v13.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;

export const STAGE = `
<canvas width="320" height="224" tabindex="0"></canvas>
<canvas data-id="gl" width="320" height="224" tabindex="0" hidden></canvas>
<canvas data-id="aid" width="320" height="224" hidden></canvas>
<button class="sfp-menubtn" data-id="menubtn" tabindex="-1" aria-label="Menu" title="Menu (Esc)">${MENU_ICON}</button>
<button class="sfp-quickbtn" data-id="quickbtn" tabindex="-1" aria-label="Map" title="Map" hidden>${MAP_ICON}</button>
<div class="sfp-touch" data-id="touch" hidden>
  <div class="sfp-dpad" data-touch="pad" role="application" aria-label="Direction pad"></div>
  <div class="sfp-face" data-id="face">
    <button type="button" class="sfp-tbtn sfp-six" data-touch="X" tabindex="-1" aria-label="X">X</button>
    <button type="button" class="sfp-tbtn sfp-six" data-touch="Y" tabindex="-1" aria-label="Y">Y</button>
    <button type="button" class="sfp-tbtn sfp-six" data-touch="Z" tabindex="-1" aria-label="Z">Z</button>
    <button type="button" class="sfp-tbtn" data-touch="A" tabindex="-1" aria-label="A">A</button>
    <button type="button" class="sfp-tbtn" data-touch="B" tabindex="-1" aria-label="B">B</button>
    <button type="button" class="sfp-tbtn" data-touch="C" tabindex="-1" aria-label="C">C</button>
  </div>
  <button type="button" class="sfp-tstart" data-touch="Start" tabindex="-1" aria-label="Start">Start</button>
  <button type="button" class="sfp-tmenu" data-touch="menu" tabindex="-1" aria-label="Menu">${MENU_ICON}</button>
  <button type="button" class="sfp-tquick" data-touch="quick" tabindex="-1" aria-label="Map" hidden>${MAP_ICON}</button>
  <button type="button" class="sfp-tmark" data-touch="mark" tabindex="-1" aria-label="Mark this moment for the test report" hidden>Mark</button>
</div>
<div class="sfp-quick" data-id="quick" role="dialog" aria-label="Map" hidden>
  <div class="sfp-quickhead"><b data-id="quicktitle">Map</b><span data-id="quicknote"></span><button type="button" class="sfp-quickclose" data-id="quickclose" tabindex="-1" aria-label="Close the map" title="Close">${MAP_ICON}</button></div>
  <div class="sfp-quickroot" data-id="quickroot"></div>
</div>
<div class="sfp-badge sfp-pill" data-id="badge" hidden></div>
<div class="sfp-toasts" data-id="toasts" aria-live="polite"></div>
<div class="sfp-hint" data-id="hint" hidden></div>
<div class="sfp-notice" data-id="notice" hidden></div>
<div class="sfp-nosave sfp-pill" data-id="nosave" hidden>Not saving: a save file could not be read</div>
<div class="sfp-info" data-id="info" hidden><span class="sfp-input" data-id="input"></span><span class="sfp-status" data-id="status"></span><span class="sfp-warn" data-id="inputwarn"></span></div>
`;
