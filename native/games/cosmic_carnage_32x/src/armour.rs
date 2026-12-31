// SPDX-License-Identifier: GPL-3.0-only
//! How Naruto's bottom row of armour changes his kick.

use mdpages::ui::Page;
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::pages::Follows;

const STYLE: &str = "
.armour { box-sizing: border-box; height: 100%; overflow-y: auto; padding: .5em; line-height: 1.25; background: #101522; color: #eef3ff; }
.armour .title { font-size: 1.25em; font-weight: bold; color: #ffce87; }
.armour .side { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .4em; margin: .35em 0; }
.armour button { min-height: calc(12 * var(--mm)); padding: .2em .6em; border: 2px solid #80dce8; border-radius: .3em; background: #153746; color: #ffffff; font-weight: bold; }
.armour .piece { padding: .3em .5em; margin: .4em 0; background: #202c41; }
.armour .piece-name { font-weight: bold; color: #94ebef; }
.armour .motion { font-weight: bold; color: #ffce87; }
";

// MK-84700-00. Both name lists ($951E, $953E) use Naruto at index 2. $22762
// starts his bottom row (+$1E) at 1. $8CBE and $8D16 toggle it between 1 and 2.
// $217D2 gates the commands at $2191E and $21946 by this value. $399A mirrors
// directions and $3AEE accepts either kick on a fresh press after the motion.
#[derive(Default)]
pub(super) struct Card {
    facing_left: bool,
}

impl Follows for Card {}

impl Game for Card {
    type Ask = bool;
    const STYLE: Style = Style { sheets: &[STYLE], letters: [4.5, 4.5], look: &[] };
    const FIRST: &'static str = "armour";

    fn after_frame(&mut self, _console: &Console, _kept: &mut Kept) {}

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("armour", "Armour")]
    }

    fn page<'a>(&'a self, _id: &str, _room: Room<'a>, p: &mut Page<'a, Act<Self::Ask>>) {
        let (side, quarter, half) = if self.facing_left {
            ("Facing left", "Down, down-left, left", "Right, down-right, down, down-left, left")
        } else {
            ("Facing right", "Down, down-right, right", "Left, down-left, down, down-right, right")
        };
        p.el("div", &["armour"], |p| {
            p.say("div", &["title"], "Naruto's kick");
            p.say("div", &[], "On the bottom armour row, press Left or Right to swap pieces.");
            p.el("div", &["side"], |p| {
                p.say("div", &[], side);
                p.button(&[], Act::Do(!self.facing_left), |p| p.text("Flip directions"));
            });
            // Grounded dispatch at $22894. $22DA0 starts forward immediately,
            // while $22F36 uses the initial zeroes in $2150A and $2158C.
            for (piece, effect, motion) in [
                ("Starting piece", "The kick carries you forward as you rise.", quarter),
                ("Other piece", "You rise in place before moving forward.", half),
            ] {
                p.el("div", &["piece"], |p| {
                    p.say("div", &["piece-name"], piece);
                    p.say("div", &[], effect);
                    p.el("div", &["motion"], |p| {
                        p.text(motion);
                        p.text(", Kick");
                    });
                });
            }
            p.say("div", &[], "Start on the ground. Roll the pad quickly, then tap Kick just after the last direction.");
        });
    }

    fn ask(&mut self, facing_left: Self::Ask, _kept: &mut Kept) -> Option<&'static str> {
        self.facing_left = facing_left;
        None
    }
}
