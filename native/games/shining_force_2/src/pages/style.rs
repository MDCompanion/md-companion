// SPDX-License-Identifier: GPL-3.0-only
//! What the pages share: their styles, and small parts such as bars, figures and the game's pictures.

use super::{Ask, Pages};
use crate::art::Art;
use crate::companion::{Companion, Live};
use crate::decode::Member;
use crate::model::Model;
use crate::portraits::{member_portrait, portrait_member, PEOPLE};
use crate::romdata::{place_name, titled};
use mdpages::ui::{Own, Page};
use mdpages::{Act, Room, Style};

const SHEET: &str = "
.sf { width: 100%; height: 100%; display: flex; flex-direction: column; gap: calc(var(--u) * 1.2); color: #eef1f6; font-size: calc(var(--u) * 4.4); line-height: 1.15; }
.sf .where { flex: none; display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0 calc(var(--u) * 3); min-height: calc(var(--u) * 6); white-space: nowrap; }
.sf .where b { flex: 1 1 auto;font-size: calc(var(--u) * 5.4); color: #f2cc6b; }
.sf .body { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: calc(var(--u) * 1.5); position: relative; }
.sf .t5 { font-size: calc(var(--u) * 5.4); font-weight: 650; }
.sf .t7 { font-size: calc(var(--u) * 7); font-weight: 700; line-height: 1; }
.sf .gold { color: #f2cc6b; }
.sf .foe { color: #ff9b70; }
.sf .good { color: #56d364; }
.sf .bad { color: #ff8b82; }
.sf .cut { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.sf .row { display: flex; align-items: center; gap: calc(var(--u) * 2); min-width: 0; }
.sf .push { margin-left: auto; }
.sf .grow { flex: 1; min-width: 0; }
.sf .px { flex: none; }
.sf .card { box-sizing: border-box; background: rgba(0, 0, 0, 0.26); border: 1px solid #39415a; border-radius: calc(var(--u) * 1); padding: calc(var(--u) * 1.4) calc(var(--u) * 1.8); min-width: 0; }
.sf .card.on { border-color: #ffffff; }
.sf .fr { box-sizing: border-box; display: flex; align-items: center; justify-content: center; min-height: calc(var(--u) * 12); padding: 0 calc(var(--u) * 2.5); border: 1px solid #39415a; border-radius: calc(var(--u) * 1); background: #1c212d; color: #eef1f6; white-space: nowrap; }
.sf .fr.on { color: #f2cc6b; }
.sf .scroll { flex: 1; min-height: 0; overflow-y: auto; }
.sf .column { display: flex; flex-direction: column; gap: calc(var(--u) * 1); min-width: 0; }
.sf .hpb { position: relative; height: calc(var(--u) * 1.9); box-sizing: border-box; background: #000000; border: 1px solid #39415a; overflow: hidden; }
.sf .hpb div { position: absolute; left: 0; top: 0; bottom: 0; background: #56d364; }
.sf .hpb .half { background: #f2cc6b; }
.sf .hpb .low { background: #ff8b82; }
.sf .hpb .mp { background: #7aa2ff; }
.sf .hpb .xp { background: #7fd0ff; }
.sf .hpb .loss { background: #ffd8d4; }
.sf .figs { display: flex; justify-content: space-between; gap: calc(var(--u) * 0.4); text-align: center; }
.sf .figs b { display: block; font-weight: 600; }
.sf .figs span { display: block; }
.sf .tabs { flex: none; display: flex; gap: calc(var(--u) * 1.5); }
.sf .tabs .fr { flex: 1; min-width: 0; }
.sf .keys { flex: none; display: flex; gap: calc(var(--u) * 0.8); }
.sf .keys .fr { flex: 1 1 0; min-width: 0; padding: 0; }
.sf .keys .fr.wide { flex: 3 1 0; }
.sf .to { width: calc(var(--u) * 2); height: calc(var(--u) * 2.4); flex: none; }
.sf .list { display: grid; grid-template-columns: minmax(0, 1fr); gap: calc(var(--u) * 1.2); }

.sf .recap h2 { margin: 0 0 calc(var(--u) * 2); font-size: calc(var(--u) * 6); color: #f2cc6b; }
.sf .recap div { margin: calc(var(--u) * 0.8) 0; line-height: 1.3; }

.sf .map { flex: 1; min-height: 0; position: relative; overflow: hidden; }
.sf .map canvas { position: absolute; inset: 0; }
.sf .map .told { position: absolute; left: calc(var(--u) * 1.5); top: calc(var(--u) * 1.5); background: rgba(0, 0, 0, 0.7); color: #ffd84a; padding: calc(var(--u) * 1) calc(var(--u) * 2); }
.sf .map .ctl { position: absolute; left: calc(var(--u) * 1.5); right: calc(var(--u) * 1.5); bottom: calc(var(--u) * 1.5); display: flex; justify-content: space-between; }
.sf .places { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: calc(var(--u) * 1.5); align-content: start; }
.sf .places .card { display: flex; align-items: center; min-height: calc(var(--u) * 12); }

.sf .turns { flex: none; height: calc(var(--u) * 13); }
.sf .fight { flex: 1; min-height: 0; display: flex; gap: calc(var(--u) * 1.5); }
.sf .field { flex: 1; min-width: 0; min-height: calc(var(--u) * 30); position: relative; overflow: hidden; }
.sf .field canvas { position: absolute; inset: 0; }
.sf .field .fr { position: absolute; right: calc(var(--u) * 1.5); bottom: calc(var(--u) * 1.5); }
.sf .side { flex: none; width: calc(var(--u) * 65); display: flex; flex-direction: column; gap: calc(var(--u) * 1.5); min-height: 0; }
.sf .side > .card { padding: calc(var(--u) * 1.4) calc(var(--u) * 1.2); display: flex; flex-direction: column; gap: calc(var(--u) * 1.1); }
.sf .side .what { flex: 1; min-height: 0; overflow-y: auto; }
.sf .side .what > * { flex: none; }
.sf .side .id { display: grid; gap: calc(var(--u) * 0.4); }
.sf .chips { display: flex; flex-wrap: wrap; gap: calc(var(--u) * 0.6) calc(var(--u) * 2.2); }
.sf .chips .chip { display: flex; flex-direction: column; align-items: center; }
.sf .strike { display: flex; align-items: center; gap: calc(var(--u) * 1.6); min-height: calc(var(--u) * 11); padding: calc(var(--u) * 0.4) calc(var(--u) * 1); }
.sf .key { display: inline-block; width: calc(var(--u) * 3); height: calc(var(--u) * 3); margin-right: calc(var(--u) * 1.5); }
.sf .key.risky { background: #ff6a50; }
.sf .key.safe { background: #82c8ff; }
.sf .narrow .fight { flex-direction: column; }
.sf .narrow .side { width: 100%; max-height: calc(var(--u) * 78); }

.sf .tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: start; gap: calc(var(--u) * 1); }
.sf .mt { display: flex; align-items: center; gap: calc(var(--u) * 0.8); padding: 0 calc(var(--u) * 0.6); line-height: 1; min-height: calc(var(--u) * 12); }
.sf .mt .hpb { height: calc(var(--u) * 1.4); }
.sf .mt.down { opacity: 0.6; }
.sf .mt .points { display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: calc(var(--u) * 0.6); }
.sf .mt .name, .sf .mt b { font-size: calc(var(--u) * 5.4); }
.sf .few .mt { padding: calc(var(--u) * 1) calc(var(--u) * 1.2); line-height: 1.15; }
.sf .one { flex: 1; min-height: 0; display: flex; gap: calc(var(--u) * 1.5); }
.sf .one .left { flex: none; width: calc(var(--u) * 54); overflow-y: auto; display: flex; flex-direction: column; gap: calc(var(--u) * 1.4); }
.sf .one .left > * { flex: none; }
.sf .thing { display: flex; align-items: center; gap: calc(var(--u) * 1.6); padding: calc(var(--u) * 0.4) calc(var(--u) * 1.4); }
.sf .thing .does { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: calc(var(--u) * 2); line-height: 1; }
.sf .worn { border-color: #f2cc6b; }
.sf .narrow .one { flex-direction: column; overflow-y: auto; }
.sf .narrow .one .left { width: 100%; overflow: visible; }

.sf .two { flex: 1; min-height: 0; display: flex; gap: calc(var(--u) * 2.5); }
.sf .two .left { flex: none; width: calc(var(--u) * 46); overflow-y: auto; display: flex; flex-direction: column; gap: calc(var(--u) * 1); }
.sf .two .right { flex: 1; min-width: 0; overflow-y: auto; display: flex; flex-direction: column; gap: calc(var(--u) * 1); }
.sf .two .left > *, .sf .two .right > * { flex: none; }
.sf .who { display: flex; align-items: center; gap: calc(var(--u) * 1.5); padding: calc(var(--u) * 0.6) calc(var(--u) * 1.2); min-height: calc(var(--u) * 12); }
.sf .table { display: grid; column-gap: calc(var(--u) * 1); }
.sf .table.n3 { grid-template-columns: repeat(3, 1fr); }
.sf .table.n4 { grid-template-columns: repeat(4, 1fr); }
.sf .table.n5 { grid-template-columns: repeat(5, 1fr); }
.sf .table div { text-align: right; padding: calc(var(--u) * 0.25) 0; white-space: nowrap; }
.sf .table .name { text-align: left; }
.sf .smith { flex: none; height: calc(var(--u) * 55); }
.sf .narrow .two { flex-direction: column; overflow-y: auto; }
.sf .narrow .two .left { width: 100%; overflow: visible; }

.sf .items { flex: 1; min-height: 0; position: relative; display: flex; gap: calc(var(--u) * 1.5); }
.sf .carried { display: grid; grid-template-columns: calc(var(--u) * 28) minmax(0, 1fr); gap: calc(var(--u) * 1.2); align-items: center; margin-bottom: calc(var(--u) * 1.3); }
.sf .carried > .face { display: flex; flex-direction: column; align-items: center; min-width: 0; }
.sf .goods { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: calc(var(--u) * 1); margin-bottom: calc(var(--u) * 1.3); }
.sf .it { display: flex; align-items: center; gap: calc(var(--u) * 1); min-height: calc(var(--u) * 11); padding: calc(var(--u) * 0.6) calc(var(--u) * 0.8); }
.sf .it .name { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: calc(var(--u) * 2); line-height: 1; }
.sf .detail { position: absolute; left: 0; right: 0; bottom: 0; max-height: 100%; overflow-y: auto; box-sizing: border-box; background: #141821; border: 2px solid #f2cc6b; border-radius: calc(var(--u) * 1); padding: calc(var(--u) * 1.4) calc(var(--u) * 1.8); display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: calc(var(--u) * 1) calc(var(--u) * 4); align-content: start; }
.sf .detail .close { grid-column: 1 / 3; }
.sf .fig { display: flex; align-items: center; gap: calc(var(--u) * 1.4); white-space: nowrap; justify-content: flex-end; }
.sf .fits { display: grid; grid-template-columns: minmax(0, 1fr); gap: calc(var(--u) * 0.8); align-content: start; }
.sf .fits .on { border: 2px solid #f2cc6b; }
.sf .shop .it { min-height: calc(var(--u) * 9); }
.sf .shop .goods { grid-template-columns: minmax(0, 1fr); }
.sf .shop .detail { position: static; flex: none; width: 52%; grid-template-columns: minmax(0, 1fr); }
.sf .narrow .goods, .sf .narrow .detail { grid-template-columns: minmax(0, 1fr); }
.sf .narrow .detail .close { grid-column: 1 / 2; }
.sf .narrow .shop { flex-direction: column; }
.sf .narrow .shop .detail { width: 100%; }

.sf .goals { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: calc(var(--u) * 1.4); }
.sf .goals > * { flex: none; }
.sf .goals .fr { align-self: flex-start; }
.sf .find { display: flex; align-items: center; gap: calc(var(--u) * 2); }
.sf .find .face { flex: none; width: calc(var(--u) * 12); display: flex; justify-content: center; }

.sf .log { flex: 1; min-height: 0; overflow-y: auto end; }
.sf .log .fr { width: 100%; }
.sf .log .place { margin: calc(var(--u) * 2) 0 calc(var(--u) * 1); padding-bottom: calc(var(--u) * 0.6); border-bottom: 1px solid #39415a; }
.sf .log .turn { display: grid; grid-template-columns: calc(var(--u) * 13) minmax(0, 1fr); gap: calc(var(--u) * 2); margin-bottom: calc(var(--u) * 2); line-height: 1.2; }
.sf .log .turn.told { grid-template-columns: minmax(0, 1fr); }
.sf .log mark { background: #7a5c10; color: #ffffff; }
.sf .tabs .fr.search { flex: 1; justify-content: flex-start; }
.sf .tabs .fr.own { flex: none; }
";

/// The game's look: golden-rimmed royal blue windows, white letters, gold for names and money.
const LOOK: &str = "
.look .sf { color: var(--gs-text); --gs-button-fw: calc(var(--gs-step) * 1.6); }
.look .sf .where b, .look .sf .t5, .look .sf .t5 *, .look .sf .mt .name, .look .sf .mt b, .look .sf .recap h2 { font-size: var(--gs-head); }
.look .sf .where b, .look .sf .gold, .look .sf .recap h2, .look .sf .fr.on { color: var(--gs-gold); }
.look .sf .t7 { font-size: calc(var(--gs-step) * 7); }
.look .sf .foe { color: var(--gs-orange); }
.look .sf .fr { background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); padding: 0 calc(var(--u) * 2); }
.look .sf .fr.on { color: var(--gs-gold); }
.look .sf .keys .fr { padding: 0; }
.look .sf .card { border: 2px solid var(--gs-bronze); border-radius: 0; }
.look .sf .card.on { border-color: #ffffff; }
.look .sf .card.worn { border-color: var(--gs-gold); }
.look .sf .detail { background: var(--gs-back); border-color: var(--gs-gold); border-radius: 0; }
.look .sf .hpb { border-color: var(--gs-bronze); }
.look .sf .hpb .mp { background: var(--gs-sky); }
.look .sf .hpb .half { background: var(--gs-gold); }
.look .sf .log .place { border-bottom: 1px solid var(--gs-bronze); }
";

pub const STYLE: Style = Style { sheets: &[SHEET], letters: [5.0, 6.2], look: &[LOOK] };

pub type P<'a> = Page<'a, Act<Ask>>;

/// What a page is laid out from.
#[derive(Clone, Copy)]
pub struct Sight<'a> {
    pub pages: &'a Pages,
    pub c: &'a Companion,
    pub room: Room<'a>,
}

impl<'a> Sight<'a> {
    pub fn live(&self) -> &'a Live {
        &self.c.live
    }

    pub fn model(&self) -> &'a Model {
        &self.c.model
    }

    pub fn rom(&self) -> &'a [u8] {
        &self.pages.rom
    }

    pub fn roster(&self) -> impl Iterator<Item = &'a Member> + Clone {
        self.c.model.roster.values()
    }

    pub fn member(&self, n: i32) -> String {
        self.c.model.roster.get(&n).map(|m| titled(&m.name)).filter(|name| !name.is_empty()).unwrap_or_else(|| self.c.names.ally(n))
    }

    pub fn map_label(&self, map: i32) -> String {
        self.c.model.map_labels.get(&map).filter(|l| !l.is_empty()).cloned().unwrap_or_else(|| place_name(map))
    }

    pub fn speaker(&self, portrait: i32) -> String {
        let own = self.c.model.speaker_labels.get(&portrait).filter(|l| !l.is_empty()).cloned();
        let member = || portrait_member(portrait).map(|m| self.member(m));
        let person = || PEOPLE.get(portrait).map(|name| name.to_string());
        own.or_else(member).or_else(person).unwrap_or_else(|| format!("Portrait {portrait}"))
    }

    /// A picture of the game as tall as fits in `units` layout units, at a whole number of pixels to one of its own.
    pub fn art(&self, p: &mut P, art: Art, units: f32) {
        let (w, h) = art.size();
        let k = (units * self.room.unit / h as f32).floor().max(1.0);
        let (width, height) = (w as f32 * k, h as f32 * k);
        match self.room.picture(&art.name()) {
            Some(picture) => p.picture(&["px"], picture, width, height),
            None => p.sized("div", &["px"], Own { width: Some(width), height: Some(height), ..Own::default() }, |_| {}),
        }
    }

    pub fn face(&self, p: &mut P, m: &Member, units: f32) {
        self.art(p, Art::Portrait(member_portrait(m.index, m.class)), units);
    }
}

pub fn button(p: &mut P, names: &[&str], ask: Ask, words: &str) {
    let names: Vec<&str> = ["fr"].iter().chain(names).copied().collect();
    p.button(&names, Act::Do(ask), |p| p.text(words));
}

fn share(value: i32, most: i32) -> f32 {
    if most > 0 { (value as f32 / most as f32 * 100.0).round().clamp(0.0, 100.0) } else { 0.0 }
}

/// A bar for hit points: green, gold from half down, red from a quarter; `after` marks what an attack would leave.
pub fn hp_bar(p: &mut P, value: i32, most: i32, after: Option<i32>) {
    let now = share(value, most);
    p.el("div", &["hpb"], |p| {
        let tone = if now <= 25.0 { "low" } else if now <= 50.0 { "half" } else { "" };
        p.sized("div", &[tone], Own::percent(now), |_| {});
        if let Some(after) = after.filter(|a| *a < value).map(|a| share(a, most)) {
            let own = Own { left_percent: Some(after), ..Own::percent((now - after).max(1.0)) };
            p.sized("div", &["loss"], own, |_| {});
        }
    });
}

pub fn bar(p: &mut P, value: i32, most: i32, name: &str) {
    p.el("div", &["hpb"], |p| p.sized("div", &[name], Own::percent(share(value, most)), |_| {}));
}

/// Figures under their names, side by side, each with its colour's style.
pub fn figures(p: &mut P, all: &[(&str, String, &str)]) {
    p.el("div", &["figs"], |p| {
        for (name, value, tone) in all {
            p.el("div", &[], |p| {
                p.say("span", &[], name);
                p.say("b", &[tone], value);
            });
        }
    });
}

/// An arrow from a figure to what it becomes, in the colour of the text round it.
pub fn arrow(p: &mut P, tone: &str) {
    p.ornament(&["to", tone], |pen| {
        let (w, h) = (pen.width, pen.height);
        pen.polygon(&[[0.0, 0.0], [w, h / 2.0], [0.0, h]], pen.colour);
    });
}

/// "12 min ago".
pub fn ago(now: u64, then: u64) -> String {
    let minutes = now.saturating_sub(then) / 60_000;
    let days = |d: u64| if d == 1 { "1 day ago".to_string() } else { format!("{d} days ago") };
    match minutes {
        0 => "just now".into(),
        1..=59 => format!("{minutes} min ago"),
        60..=1439 => format!("{} h ago", minutes / 60),
        _ => days(minutes / 1440),
    }
}

/// "7" or "6-7".
pub fn span([low, high]: [i32; 2]) -> String {
    if low == high { low.to_string() } else { format!("{low}-{high}") }
}
