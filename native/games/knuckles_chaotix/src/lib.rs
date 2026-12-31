// SPDX-License-Identifier: GPL-3.0-only
//! Knuckles' Chaotix (32X). Partner moves from Sega's English manual, pp. 4 and 10–12.

pub mod game;

use mdpages::{ui::Page, Act, Console, Entry, Game, Kept, Room, Style};
use shared::pages::{button_names, Follows, Pages, Squares};
use shared::{Module, View};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: &[],
    // The partner guide must keep the 32X layer, including its sprites.
    picture: || Box::new(md32x::Picture::default()),
    view: || Box::new(Nothing),
    pages: Some(&PAGES),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

struct Nothing;

impl View for Nothing {
    type Seen = ();
    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}

static PAGES: Pages = Pages {
    rows: &[],
    squares: Squares { left: false, top: false },
    open: |with| {
        let guide = Guide::new(&with.kept);
        with.show(guide)
    },
    earlier: None,
};

struct Guide {
    buttons: [String; 4],
    changed: bool,
}

impl Guide {
    fn new(kept: &Kept) -> Self {
        Self { buttons: button_names(kept), changed: true }
    }
}

impl Follows for Guide {}

const STYLE: &str = "
.partner { width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4.8); line-height: 1.25; color: #e1edff; }
.partner .move { padding: calc(var(--mm) * 1.2) 0; border-bottom: 1px solid #385079; }
.partner b { display: block; color: #ffda63; font-weight: 700; }
.partner .mode { color: #88dcff; }
";

impl Game for Guide {
    type Ask = ();
    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[] };

    fn after_frame(&mut self, console: &Console, kept: &mut Kept) {
        if console.frame % 4 == 3 {
            let buttons = button_names(kept);
            self.changed |= buttons != self.buttons;
            self.buttons = buttons;
        }
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("partner", "Partner")]
    }

    fn page<'a>(&'a self, _: &str, _: Room<'a>, p: &mut Page<'a, Act<()>>) {
        let [call, hold, jump, _] = &self.buttons;
        p.el("div", &["partner"], |p| {
            p.say("div", &["mode"], "One player · Default controls in the game");
            let mut tip = |title: &str, words: &str| {
                p.el("div", &["move"], |p| {
                    p.say("b", &[], title);
                    p.say("div", &[], words);
                });
            };
            tip("Hanging below your partner?", "Hold Down until the link turns red. Let go to spring up.");
            tip("Your partner is below you", &format!("Hold {hold} to charge the link. Let go to pull them up."));
            tip(&format!("A call costs 10 rings · Press {call} to bring them back"), "Your ring count can go below zero.");
            tip("Throw from a jump", &format!("Stand over your partner and hold {hold}. Jump with {jump}, aim and release {hold} in the air."));
            tip("Launch your partner ahead", &format!("Step apart. Hold {hold} to anchor them. Run right until the link turns red, then release {hold}."));
        });
    }

    fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdpages::{ui::Screen, Surface};

    #[test]
    fn partner_guide_uses_the_players_buttons_and_shows_the_cost() {
        let kept = Kept::read("buttons L|R|Y|Start\n");
        let screen = Screen { width: 1280.0, height: 960.0, unit: 8.0, ratio: 2.0 };
        let mut surface = Surface::new(Guide::new(&kept), screen, kept).ok().unwrap();
        surface.show(0.0);
        assert!(surface.ui().faults().is_empty());
        let words = surface.ui().said();
        assert!(words.contains("Hold R to charge") && words.contains("Jump with Y"));
        assert!(words.contains("10 rings") && words.contains("Press L to bring them back"));
    }
}
