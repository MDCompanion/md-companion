// SPDX-License-Identifier: GPL-3.0-only
//! The style sheets of the menu and of the game list, and their font sizes.

use crate::facts::Device;

/// Size of a screen in pixels, and its pixels per CSS `px`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ScreenSize {
    pub width: f32,
    pub height: f32,
    pub ratio: f32,
}

/// The sizes that the styles depend on.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Sizes {
    /// Font sizes of the menu and of the game list, in `px`.
    pub menu: f32,
    pub list: f32,
    /// A handheld's small screen: all text has one size and a light colour.
    in_hand: bool,
    /// Rows are closer together on short screens.
    pub low: bool,
    /// Room for large pictures of the saved states.
    pub roomy: bool,
}

impl Sizes {
    /// A device with a built-in controller is read at arm's length, so capitals are at least 2 mm high. On a low screen the
    /// font size follows the screen's height, so that it does not depend on the density the system reports.
    pub fn of(size: ScreenSize, device: &Device) -> Sizes {
        let (width, height) = (size.width / size.ratio, size.height / size.ratio);
        let low = height <= 520.0;
        let in_hand = device.own_pad && (low || device.pad_only);
        let held = if low { (height * 0.0416).max(15.0) } else { 24.0 };
        let on_desk = if low { 15.0 } else { (width.min(height) * 0.0155).clamp(16.0, 22.0) };
        Sizes {
            menu: if in_hand { held } else { on_desk },
            list: if in_hand { held } else { 18.0 },
            in_hand,
            low,
            roomy: width >= 640.0 && height >= 600.0,
        }
    }

    /// The style sheet for a screen of this size.
    pub fn rules(&self, size: ScreenSize) -> String {
        let width = size.width / size.ratio;
        let em = self.menu;
        let row = if self.in_hand {
            em * 1.9
        } else if self.low {
            em * 2.1
        } else if size.height / size.ratio <= 800.0 {
            (em * 2.5).max(40.0)
        } else {
            (em * 2.9).max(46.0)
        };
        let outer: f32 = if self.low { 0.0 } else { 12.0 };
        let wide = |ems: f32| (ems * em).min(width - 2.0 * outer.max(6.0));
        let (card, wide_card) = if self.in_hand { (wide(45.0), wide(45.0)) } else { (wide(40.0), wide(45.0)) };
        let mut out = format!(
            "{MENU}{LIST}{SHEETS}
.over {{ font-size: {em}px; padding: {outer}px {side}px; }}
.card {{ width: {card}px; padding: {pad}px; }}
.wide {{ width: {wide_card}px; }}
.question {{ width: {question}px; }}
.item, .tab, .leavebtn {{ min-height: {row}px; }}
.arrow {{ width: {arrow}px; height: {arrow_high}px; }}
.out {{ font-size: {list}px; }}
",
            side = outer.max(6.0),
            pad = if self.low { 4.0 } else { 10.0 },
            question = wide(27.5),
            arrow = (em * 1.6 * 1.4).max(36.0),
            arrow_high = if self.in_hand { 38.0 } else { (em * 1.4 * 1.7).max(38.0) }.min(row - 6.0),
            list = self.list,
        );
        if self.in_hand {
            out += IN_HAND;
        }
        if self.low {
            out += LOW;
        }
        if width < 36.0 * self.list {
            out += SQUARE;
            out += WRAPPED_CATEGORIES;
        } else if width < 84.0 * self.list {
            out += STACKED_COUNTS;
        }
        if width <= 560.0 {
            out += NARROW;
        }
        out
    }
}

const MENU: &str = "
.over { box-sizing: border-box; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: rgba(5,7,12,0.77); color: #d5d9e2; line-height: 1.4; }
.card { box-sizing: border-box; max-height: 100%; display: flex; flex-direction: column; background: #12151c; border: 1px solid #2f3545; border-radius: 14px; }
.scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
.rowspace { flex: none; }
.head { flex: none; display: flex; align-items: center; gap: 4px; padding: 2px 4px 8px; min-height: 38px; }
.title { flex: 1; min-width: 0; padding: 0 8px; font-size: 1.2em; font-weight: 600; line-height: 1.2; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.question .title { white-space: normal; }
.back { flex: none; box-sizing: border-box; width: 40px; height: 40px; display: flex; align-items: center; justify-content: center; border-radius: 8px; font-size: 24px; line-height: 1; color: #aab2c5; }
.tabs { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; gap: 4px; }
.tab { position: relative; flex: 1 0 auto; box-sizing: border-box; display: flex; align-items: center; justify-content: center; padding: 0 5px; border: 2px solid transparent; border-radius: 9px; color: #b9c0cf; font-weight: 600; white-space: nowrap; }
.tab .line { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: #e8c170; border-radius: 1px; }
.tab.now { background: #1b1f2a; color: #fff; }
.kbd { flex: none; box-sizing: border-box; min-width: 1.7em; text-align: center; background: #1b1f2a; border: 1px solid #3a4154; border-radius: 5px; padding: 0 6px; font-size: 0.86em; font-weight: 600; line-height: 1.55; color: #e6e9f0; white-space: nowrap; }
.key { display: inline-block; background: #262c3b; padding: 0 5px; font-weight: 600; color: #e6e9f0; }
.text { padding: 0 9px 10px; border-left: 3px solid transparent; color: #b9c0cf; font-size: 0.94em; }
.text.on { border-left: 3px solid #93baff; }
.text p { margin: 0 0 0.6em; }
.text b { color: #fff; }
.text .small { font-size: 0.9em; color: #8f97a8; }
.table { margin: 0 0 0.7em; }
.tr { display: grid; grid-template-columns: 36fr 32fr 32fr; column-gap: 0.7em; align-items: center; padding: 0.32em 0; border-bottom: 1px solid #232838; }
.tr.two { grid-template-columns: 1fr 1fr; }
.tr .what { color: #fff; }
.tr.th, .tr.th .what { color: #7f8799; }
.group { display: flex; align-items: flex-end; gap: 10px; padding: 0.7em 12px 0.2em; color: #7f8799; font-size: 0.78em; }
.group .words { flex: 1; }
.context { padding: 0 12px 0.3em; color: #bbc9e0; font-weight: 600; }
.divider { margin: 3px 12px; height: 1px; background: #354055; }
.item { box-sizing: border-box; display: flex; align-items: center; gap: 10px; padding: 2px 11px; border: 2px solid transparent; border-radius: 9px; }
.item.grey, .grey .detail, .grey .choice { color: #929caf; }
.label { flex: 1 0 auto; display: flex; align-items: center; gap: 8px; }
.setting .label, .question .label, .label.tagged { flex: 1 1 auto; min-width: 0; }
.binding .label { flex: 1 1 0; min-width: 0; }
.label.tagged { flex-wrap: wrap; row-gap: 2px; }
.tag { min-width: 0; font-size: 0.72em; border: 1px solid #7191cc; border-radius: 4px; padding: 0 5px; color: #c1d5ff; }
.detail { flex: 0 1 auto; min-width: 0; color: #bbc9e0; font-size: 0.94em; text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.Display .detail, .Enhancements .detail { white-space: normal; }
.Enhancements .label { flex: 1 1 auto; min-width: 0; }
.more { flex: none; width: 1.6em; text-align: center; font-size: 1.4em; line-height: 1; color: #bbc9e0; }
.choice { flex: 0 1 auto; display: flex; align-items: center; color: #f2c976; font-weight: 600; }
.val { min-width: 7.2em; text-align: center; }
.arrow { flex: none; display: flex; align-items: center; justify-content: center; border-radius: 7px; color: #aab2c5; font-size: 1.4em; line-height: 1; }
.on .detail, .on .more, .on .arrow { color: #fff; }
.arrow.end { opacity: 0.32; }
.grey .arrow { opacity: 0; }
.shot { flex: none; box-sizing: border-box; border: 1px solid #2f3545; border-radius: 4px; background: #000; }
.shot.empty { background: transparent; border: 1px solid #3a4154; }
.cells { flex: none; display: flex; align-items: center; gap: 10px; }
.keycells { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; width: 12.5em; }
.padcells { display: flex; justify-content: flex-end; min-width: 8.5em; }
.cell { flex: none; box-sizing: border-box; min-width: 2.2em; text-align: center; background: #1b1f2a; border: 1px solid #3a4154; border-radius: 6px; padding: 0.1em 0.5em; font-weight: 600; font-size: 0.9em; color: #e6e9f0; white-space: nowrap; }
.cell.fixed { color: #8f97a8; background: transparent; }
.cell.at { border: 2px solid #e8c170; color: #fff; }
.cell.waits { color: #e8c170; border: 2px solid #e8c170; }
.hint { flex: none; min-height: 2.6em; padding: 6px 12px 0; margin-top: 6px; border-top: 1px solid #354055; font-size: 0.85em; color: #d5d9e2; }
.card .hint.compact { min-height: 0; }
.leave { flex: none; display: flex; gap: 8px; padding-top: 8px; }
.leavebtn { flex: 0 1 8em; min-width: 0; box-sizing: border-box; display: flex; align-items: center; justify-content: center; padding: 0 10px; border: 1px solid #4a3034; border-radius: 9px; background: #1a1416; color: #e39a8c; font-weight: 600; white-space: nowrap; }
.leavebtn.on { background: #3a2326; border: 1px solid #e39a8c; color: #fff; }
.legend { flex: 1 1 0; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; align-content: center; justify-content: flex-end; column-gap: 14px; row-gap: 2px; padding: 0 4px; font-size: 0.78em; }
.does { display: flex; align-items: center; gap: 0.35em; white-space: nowrap; }
.below { margin-top: 2px; padding: 2px 12px; border-top: 1px solid #232838; line-height: 1.2; }
.below b { color: #fff; }
.columns { display: flex; column-gap: 24px; }
.columns .column { flex: 1 1 0; }
.pair { display: flex; align-items: center; gap: 9px; padding: 1px 0; }
.lays { display: flex; flex-wrap: wrap; gap: 10px; padding: 4px 12px 10px; }
.lay { padding: 4px; border: 2px solid transparent; border-radius: 6px; }
.lay.now { border: 2px solid #e8c170; }
.lay .screen { display: flex; border: 1px solid #56617f; background: #000; }
.lay .place { box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; overflow: hidden; text-align: center; font-size: 10px; line-height: 1.15; color: #fff; background: #23407e; border: 1px solid #000; }
.lay .play { background: #3a6b4a; }
.lay .name { margin-top: 4px; text-align: center; font-size: 0.8em; color: #cfd6e4; }
";

const IN_HAND: &str = "
.card.paged { height: 100%; }
.item { padding: 1px 11px; }
.card .back { font-size: 1.25em; width: 1.7em; height: 1.5em; }
.card .kbd, .out .kbd { font-size: 1em; line-height: 1.1; }
.item .cell { font-size: 1em; line-height: 1.15; }
.card .hint { font-size: 1em; line-height: 1.2; min-height: 2.5em; }
.card .legend, .item .detail, .item .tag, .card .group, .card .text, .text .small { font-size: 1em; }
.card .group, .card .text, .text .small, .tr.th, .tr.th .what { color: #d5d9e2; }
.card .group { padding: 0.2em 12px 0; }
";

const LOW: &str = "
.card .head { min-height: 36px; padding: 2px 4px; }
.card .hint { padding: 2px 12px 0; margin-top: 2px; }
.card .leave { padding-top: 3px; }
.divider { margin: 0 12px; }
.Controls .context { display: none; }
";

/// For a screen that is narrow for its font size, such as a nearly square one: less space, and no counts of games.
const SQUARE: &str = "
.item.setting { flex-wrap: wrap; justify-content: flex-end; row-gap: 0; }
.val { min-width: 4em; }
.cat i { display: none; }
.cat { padding: 0.2em 0.35em 0.25em; }
.out .kbd, .head .kbd { padding: 0 0.2em; }
.card .head { gap: 2px; }
.card .tabs { gap: 0; }
.card .tab { padding: 0 1px; }
.foot { column-gap: 0.4em; }
.letter.k7, .letter.k9 { font-size: 0.8em; height: 2.375em; }
.dialog { max-width: 96%; }
.tools { flex-wrap: wrap; }
.tools .press { flex: 1 1 auto; }
.tools .press.typing { flex: 1 1 100%; }
.card .leavebtn { flex: 0 1 auto; padding: 0 5px; }
.card .legend { column-gap: 8px; padding: 0; }
";

const NARROW: &str = "
.card .leave { flex-wrap: wrap; }
.card .leavebtn { flex: 1 1 40%; }
.card .legend { flex: 1 1 100%; }
.row .adds, .row .time, .row .note { display: none; }
";

// Keep the list header at 2.45em. The search box can give up width before a category is clipped.
const STACKED_COUNTS: &str = "
.cats.many { flex: none; }
.cats.many .cat { flex-direction: column; align-items: center; gap: 0; line-height: 1.05; padding: 0 0.2em 0.25em; }
";

// The square layout already hides counts, leaving two lines for the names if needed.
const WRAPPED_CATEGORIES: &str = "
.cats.many { flex-wrap: wrap; row-gap: 0; height: 2.35em; align-items: stretch; }
.cats.many .cat { align-items: center; line-height: 1; padding: 0 0.2em 0.15em; }
.catbar { flex: none; display: flex; align-items: center; gap: 0.1em; }
.catbar .tabkey { flex: none; width: 1.8em; display: flex; justify-content: center; }
.catbar .cats { flex: 1; flex-wrap: wrap; row-gap: 0; align-items: stretch; overflow: visible; }
.catbar .cat { flex: 1 0 auto; justify-content: center; align-items: center; line-height: 1.1; padding: 0.1em 0.15em 0.25em; }
";

const LIST: &str = "
.out { position: relative; width: 100%; height: 100%; display: flex; flex-direction: column; background: #05070c; color: #e6e9f0; line-height: 1.3; }
.top { flex: none; box-sizing: border-box; height: 2.45em; display: flex; align-items: center; gap: 0.3em; padding: 0 0.6em; border-bottom: 1px solid #2a3040; }
.cats { flex: 0 1 auto; min-width: 0; display: flex; align-items: center; gap: 0.2em; overflow: hidden; }
.cat { position: relative; flex: none; display: flex; gap: 0.3em; padding: 0.2em 0.6em 0.25em; border-radius: 9px; font-weight: 600; color: #fff; white-space: nowrap; }
.cat i { font-weight: normal; color: #e6e9f0; }
.cat.now { background: #1b1f2a; }
.cat.now i { color: #e8c170; }
.cat .line { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: #e8c170; }
.gap { flex: 1; }
.box { box-sizing: border-box; flex: 0 1 17em; min-width: 0; height: 1.85em; display: flex; align-items: center; padding: 0 0.7em; border: 1px solid #3a4154; border-radius: 8px; background: #1b1f2a; color: #b9c0cf; white-space: nowrap; overflow: hidden; }
.box.typed { border: 2px solid #93baff; color: #fff; font-weight: 600; }
.box.said { flex: 0 1 25em; }
.box .words { flex: none; }
.caret { flex: none; width: 2px; height: 1.2em; margin-left: 2px; background: #e8c170; }
.count { flex: none; margin-left: 0.7em; white-space: nowrap; }
.tool { flex: none; box-sizing: border-box; min-width: 2.2em; height: 1.8em; display: flex; align-items: center; justify-content: center; border: 1px solid #3a4154; border-radius: 8px; background: #1b1f2a; color: #fff; font-weight: 600; white-space: nowrap; }
.tool.worded { padding: 0 0.8em; }
.tool .icon { width: 1.15em; height: 1.15em; }
.mid { flex: 1; min-height: 0; display: flex; }
.rows { flex: 1 1 0; min-width: 0; overflow-y: auto; padding: 0 0.3em; }
.row { box-sizing: border-box; display: flex; align-items: center; gap: 0.6em; padding: 0 0.65em; border: 2px solid transparent; border-radius: 8px; color: #fff; white-space: nowrap; }
.row.out-of-list:not(.on) { border: 2px solid #6b7489; }
.row .name { flex: 1 1 0; min-width: 0; display: flex; gap: 0.8em; }
.row .title { flex: 0 1 auto; padding: 0; font-size: 1em; font-weight: normal; line-height: 1.3; }
.row.on .title { font-weight: 600; }
.row .note { flex: 1 1 0; min-width: 0; color: #bbc9e0; overflow: hidden; text-overflow: ellipsis; }
.row .adds { flex: none; color: #9cc8ff; }
.row .level { flex: none; width: 6em; font-weight: 600; }
.row .time { flex: none; width: 3.4em; text-align: right; color: #bbc9e0; }
.desk .name { flex: 0 1 56em; }
.desk .name.rated { flex: 0 1 49.4em; }
.desk .name.tagged { flex: 0 1 34.4em; }
.enhanced { color: #e8c170; }
.supported { color: #8fd3a0; }
.preliminary { color: #cdb8f5; }
.finding .adds, .finding .time, .finding .note { display: none; }
.none { margin: 1em; }
.under { flex: none; max-height: 6.4em; overflow: hidden; line-height: 1.6; padding: 0 0.95em; color: #d5d9e2; }
.under.cut { line-clamp: 1; }
.block { flex: none; box-sizing: border-box; width: 51%; padding: 0.6em 0.5em 0 0.6em; border-right: 1px solid #2a3040; }
.keys { display: grid; grid-template-columns: repeat(10, 1fr); column-gap: 0.1em; row-gap: 0.2em; max-width: 26em; }
.letter { box-sizing: border-box; height: 1.9em; display: flex; align-items: center; justify-content: center; border: 1px solid #3a4154; border-radius: 7px; background: #1b1f2a; color: #fff; font-weight: 600; white-space: nowrap; }
.letter.k7 { grid-column: 7 / 9; }
.letter.k9 { grid-column: 9 / 11; }
.letter.on { border: 2px solid #93baff; }
.block p { margin: 1em 0 0; }
.strip { flex: none; width: 2.6em; padding: 0.2em 0; display: flex; flex-direction: column; font-size: 0.85em; font-weight: 600; }
.jump { flex: 1 1 0; min-height: 0; display: flex; align-items: center; justify-content: center; border-radius: 5px; line-height: 1; color: #e6e9f0; }
.jump.off { color: #6b7489; }
.jump.now { background: #263252; color: #e8c170; }
.foot { flex: none; box-sizing: border-box; height: 2.05em; overflow: hidden; display: flex; flex-wrap: wrap; align-content: flex-start; column-gap: 1em; padding: 0 0.6em; border-top: 1px solid #2a3040; background: #0d1018; }
.foot .does { flex: none; height: 2.05em; }
.out .kbd { font-size: 1em; line-height: 1.4; min-width: 1.5em; padding: 0 0.35em; border-radius: 6px; color: #fff; }
";

const SHEETS: &str = "
.middle { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; }
.sheet { box-sizing: border-box; width: 44em; max-width: 94%; max-height: 100%; overflow-y: auto; padding: 0.5em 0; line-height: 1.35; }
.sheet .title { padding: 0; margin: 0 0 0.3em; font-size: 1.1em; white-space: normal; }
.sheet p, .dialog p { margin: 0.3em 0 0.5em; }
.sheet .good { margin: 0.4em 0; color: #9be39b; }
.sheet .bad { margin: 0.4em 0; color: #ee9c9c; }
.said { margin: 0.4em 0; }
.news { flex: none; box-sizing: border-box; padding: 0.4em 0.8em; border-top: 1px solid #2a3040; background: #1b1f2a; color: #fff; line-height: 1.35; }
.press { box-sizing: border-box; display: flex; flex-direction: column; padding: 0.35em 0.8em; margin: 0.2em 0; border: 2px solid transparent; border-radius: 8px; background: #191f2b; color: #bbc9e0; }
.item.on, .tab.on, .row.on, .letter.on, .press.on { background: #25385a; border-color: #93baff; color: #fff; }
.press .t { font-weight: 600; color: #fff; }
.press.primary { align-items: center; padding: 0.6em 0.8em; border-color: #f3c550; background: #312913; }
.primary .t { color: #ffda65; }
.primary.on { background: #ffda65; border-color: #fff1ba; }
.primary.on .t { color: #191508; }
.sheet .location { flex-direction: row; flex-wrap: wrap; align-items: center; justify-content: space-between; column-gap: 0.7em; }
.location .n { min-width: 0; color: #f2c976; }
.dim { position: absolute; left: 0; right: 0; top: 0; bottom: 2.05em; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.7); }
.dialog { box-sizing: border-box; width: 96%; max-width: 36em; max-height: 96%; display: flex; flex-direction: column; padding: 0.6em 1em; border: 2px solid #3a4154; border-radius: 8px; background: #0d1018; line-height: 1.35; }
.dialog.files { max-width: 52em; height: 96%; }
.dialog .title { flex: none; padding: 0; margin: 0 0 0.3em; font-size: 1em; }
.dialog:not(.files) .title { white-space: normal; line-clamp: 2; }
.lines { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
.dialog .press { flex-direction: row; align-items: center; gap: 0.6em; padding: 0.2em 0.7em; margin: 0.12em 0; }
.dialog .press .t { font-weight: normal; min-width: 0; }
.dialog .press .n { text-align: right; }
.dialog:not(.files) .press .t { flex: 1 1 auto; }
.dialog.files .press { white-space: nowrap; }
.dialog.files .press .t { overflow: hidden; text-overflow: ellipsis; }
.dialog.files .press .n { flex: none; }
.file { box-sizing: border-box; display: flex; padding: 0.12em 0; }
.file .press { flex: 1; min-width: 0; margin: 0; }
.press .g { flex: none; color: #9cc8ff; }
.tickbox { flex: none; box-sizing: border-box; width: 0.9em; height: 0.9em; border: 2px solid #aab2c5; border-radius: 3px; }
.tickbox.yes { background: #b6d2ff; border-color: #b6d2ff; color: #0d1018; }
.f-question .tickbox.yes { background: #ffb3a4; border-color: #ffb3a4; }
.across { flex: none; display: flex; gap: 0.5em; margin-top: 0.3em; }
.across .press { flex: 1 1 0; min-width: 0; justify-content: center; }
.tools .press { flex: none; }
.tools .press.typing { flex: 1 1 8em; justify-content: flex-start; }
.dialog .keys { margin-top: 0.4em; }
";
