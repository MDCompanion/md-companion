// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of the two Thunder Force games: stage, lives and score, and the weapons side by side, with the one in use
//! marked and what is lost with a ship.

use crate::watched::Watched;
use crate::View;
use mdpages::ui::{when, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};

pub struct Card {
    /// None for a weapon not found yet: an empty place without its name.
    pub name: Option<&'static str>,
    pub using: bool,
    /// Where it fires, or empty where that is not known.
    pub does: &'static str,
    /// What one hit takes off, from the game's own table.
    pub harm: Option<String>,
}
say::fields!(Card { name, using, does, harm });

impl Card {
    pub const NOT_FOUND: Card = Card { name: None, using: false, does: "", harm: None };
}

pub struct Arms {
    pub cards: Vec<Card>,
    /// What a lost ship takes.
    pub lost: String,
}
say::fields!(Arms { cards, lost });

pub struct Seen {
    pub place: String,
    pub lives: i32,
    pub score: u32,
    /// The score that gives the next life.
    pub next: u32,
    /// None in a game that does not count them.
    pub claws: Option<i32>,
    pub weapon: &'static str,
    pub held: Vec<&'static str>,
    pub arms: Arms,
}
say::fields!(Seen { place, lives, score, next, claws, weapon, held, arms });

/// One hit's harm for a weapon's kinds of shot, the strongest first. None when the table cannot be right.
pub fn harm_text(mut values: Vec<i32>) -> Option<String> {
    values.sort_by_key(|v| -v);
    values.dedup();
    let sound = !values.is_empty() && values.iter().all(|v| (1..=999).contains(v));
    sound.then(|| values.iter().map(i32::to_string).collect::<Vec<_>>().join(" or "))
}

const STYLE: &str = "
.status { overflow-y: auto; height: 100%; font-size: calc(4.5 * var(--mm)); line-height: 1.6; }
.status b { font-weight: bold; }
.status .row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 1em; }
.status .held { padding-left: 1em; }
.status .on { font-weight: bold; }
.arms { display: flex; flex-direction: column; gap: calc(2 * var(--mm)); height: 100%; overflow-y: auto; font-size: calc(5 * var(--mm)); line-height: 1.3; color: #fff; }
.cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: calc(1.5 * var(--mm)); }
.cards .card { display: flex; flex-direction: column; gap: 0.15em; padding: 0.3em 0.4em; border: 2px solid #777; border-radius: 0.3em; }
.cards .on { border: 4px solid #ffd54a; background: #3a3000; }
.cards .none { border-color: #555; justify-content: center; text-align: center; }
.cards b { font-weight: bold; }
.cards .use { font-weight: bold; color: #ffd54a; }
.look .status, .look .arms { line-height: 1.2; }
.look .radar { line-height: 1.15; }
.look .arms, .look .cards { gap: var(--mm); }
.look .cards .card { gap: 0; padding: 0.1em 0.2em; }
.look .arms.narrow .cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
";

type P<'a> = Page<'a, Act<()>>;

pub struct ShipPages<V: View> {
    pub watched: Watched<V>,
}

impl<V: View<Seen = Option<Seen>>> ShipPages<V> {
    pub fn new(view: V) -> Self {
        ShipPages { watched: Watched::new(view) }
    }
}

impl<V: View> crate::pages::Follows for ShipPages<V> {}

impl<V: View<Seen = Option<Seen>>> Game for ShipPages<V> {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 5.2], look: &[] };
    const FIRST: &'static str = "status";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("status", "Status"), Entry::new("weapons", "Weapons")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        if id == "status" {
            p.el("div", &["status"], |p| status(p, seen.as_ref()));
        } else {
            // Three cards side by side break their words in a narrow column.
            let narrow = when(room.width < 100.0 * room.unit, "narrow");
            p.el("div", &["arms", narrow], |p| arms(p, seen.as_ref().map(|s| &s.arms)));
        }
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }
}

/// With a comma after every three digits.
fn grouped(number: u32) -> String {
    let digits = number.to_string();
    let mut out = String::new();
    for (n, digit) in digits.chars().enumerate() {
        if n > 0 && (digits.len() - n) % 3 == 0 {
            out.push(',');
        }
        out.push(digit);
    }
    out
}

fn status(p: &mut P, seen: Option<&Seen>) {
    let Some(s) = seen else {
        return p.say("div", &[], "Enter a stage.");
    };
    p.say("b", &[], &s.place);
    let rows = [
        ("Lives", Some(s.lives.to_string())),
        ("Score", Some(grouped(s.score))),
        ("Next life at", Some(grouped(s.next))),
        ("Claws", s.claws.map(|n| n.to_string())),
    ];
    for (label, value) in rows {
        let Some(value) = value else { continue };
        p.el("div", &["row"], |p| {
            p.text(label);
            p.say("b", &[], &value);
        });
    }
    p.say("div", &[], "Weapons");
    for &name in &s.held {
        let using = name == s.weapon;
        p.say("div", &["held", when(using, "on")], &format!("{name}{}", if using { " (in use)" } else { "" }));
    }
}

fn arms(p: &mut P, arms: Option<&Arms>) {
    let Some(arms) = arms else {
        return p.say("div", &[], "Enter a stage.");
    };
    p.el("div", &["cards"], |p| {
        for card in &arms.cards {
            p.el("div", &["card", when(card.using, "on"), when(card.name.is_none(), "none")], |p| {
                let Some(name) = card.name else { return p.say("span", &[], "Not found") };
                p.say("b", &[], name);
                if card.using {
                    p.say("span", &["use"], "In use");
                }
                if !card.does.is_empty() {
                    p.say("span", &[], card.does);
                }
                if let Some(harm) = &card.harm {
                    p.say("span", &[], &format!("Harm {harm}"));
                }
            });
        }
    });
    p.say("div", &[], &arms.lost);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn figures_are_written_as_the_player_reads_them() {
        assert_eq!([0, 950, 1000, 1234560].map(grouped), ["0", "950", "1,000", "1,234,560"]);
        assert_eq!(harm_text(vec![4, 12, 4]).as_deref(), Some("12 or 4"));
        assert_eq!((harm_text(vec![0, 4]), harm_text(vec![])), (None, None));
    }
}
