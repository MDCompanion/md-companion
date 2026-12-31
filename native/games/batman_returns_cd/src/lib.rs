// SPDX-License-Identifier: GPL-3.0-only
//! Batman Returns (Mega-CD, Europe). Two control cards: the one for the stage being played, and the player can turn to the other.

pub mod added;
mod alphabet;
mod dashboard;

use mdengine::renderer::Renderer;
use mdpages::gamestyle::StyleWatch;
use mdpages::ui::{Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::facts::{self, Table};
use shared::pages::{button_names, Follows, Pages, Row, Squares, THEME, UNASSIGNED};
use shared::{Bytes, Module, View};

pub const DISC_MARK: &str = "79277E43071FCCD31AAA7068CA30A4D39A0467FB";

pub static MODULE: Module = Module {
    game: &facts::Game {
        id: "cd-fc15f303",
        title: "Batman Returns",
        six_button: false,
        speed_steps: false,
        tall_table: false,
        button_names: Table(&[]),
        touch_names: Table(&[]),
        right_stick: Table(&[]),
        title_buttons: &[],
        buttons_help: None,
        pad: Table(&[]),
        keys: Table(&[]),
        settings: Table(&[]),
        save: None,
        no_save: false,
        eeprom: None,
    },
    cartridges: &[],
    tweaks: &[],
    picture: || Box::new(Renderer::new()),
    view: || Box::new(Manual),
    pages: Some(&Pages {
        rows: &[Row {
            hint: "Game uses the driving dashboard's frame and colours, and the letters of the game's word PAUSED, once you have driven. Standard keeps the usual style.",
            ..THEME
        }],
        squares: Squares { left: false, top: false },
        open: |with| {
            let buttons = button_names(&with.kept);
            with.show(Guide { buttons, stage: None, driving: true, layout: None, changed: true, dashboard: StyleWatch::default(), letters: None, dressed: None })
        },
        earlier: None,
    }),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

struct Manual;

impl View for Manual {
    type Seen = ();
    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}

#[derive(Clone, Copy, PartialEq)]
enum Stage {
    Driving,
    OnFoot,
}

/// Each kind of stage loads its own program at the start of work RAM: MD1_AP to MD5_AP for driving, MP1_AP to MP6_AP on foot.
/// All of a kind have the same pad routine in the same place. The programs between the stages have neither.
fn stage(ram: &[u8]) -> Option<Stage> {
    if ram.u32(0x0e6c) == 0x47f9_00a1 && ram.u32(0x0e70) == 0x0003_177c {
        Some(Stage::Driving)
    } else if ram.u32(0x2a4a) == 0x6100_d6b6 && ram.u32(0x2a4e) == 0x13c0_0023 {
        Some(Stage::OnFoot)
    } else {
        None
    }
}

/// The buttons for the weapon, the attack and the jump, as places in A, B and C. SP1_AP $1D0 copies the layout that was chosen in
/// the game's options to $BFE3E, which is $3FE3E of Word RAM. Each is a bit of the pad: 6 is A, 4 is B and 5 is C.
fn layout(word: &[u8]) -> Option<[usize; 3]> {
    let [weapon, attack, jump] = [0, 1, 2].map(|n| match word.u8(0x3_fe3e + n) {
        6 => 0,
        4 => 1,
        5 => 2,
        _ => 3,
    });
    let all = [weapon, attack, jump];
    (0..3).all(|button| all.contains(&button)).then_some(all)
}

// The game has separate layouts at $6F92 and $6F93 on the sub-CPU. Both
// start at zero. The pad labels are translated through the app’s bindings.
struct Guide {
    buttons: [String; 4],
    stage: Option<Stage>,
    driving: bool,
    /// As last read in a stage on foot, once the game has set it.
    layout: Option<[usize; 3]>,
    changed: bool,
    dashboard: StyleWatch,
    /// Read once in a driving stage and kept until the game is left.
    letters: Option<alphabet::Letters>,
    /// The dashboard with those letters.
    dressed: Option<Look>,
}

impl Guide {
    /// The card turns when the other kind of stage has begun. Between stages, and at the next stage of the same kind, the
    /// player's own choice holds, and so does the layout last read.
    fn follow_stage(&mut self, ram: &[u8], word: &[u8]) {
        let Some(now) = stage(ram) else { return };
        if self.stage != Some(now) {
            self.stage = Some(now);
            self.changed |= self.driving != (now == Stage::Driving);
            self.driving = now == Stage::Driving;
        }
        if now == Stage::OnFoot {
            let layout = layout(word);
            self.changed |= layout != self.layout;
            self.layout = layout;
        }
    }
}

impl Follows for Guide {}

const STYLE: &str = "
.br { box-sizing: border-box; height: 100%; display: flex; flex-direction: column; gap: .35em; padding: .35em .45em; font-size: calc(5 * var(--mm)); line-height: 1.2; color: #f3f5ff; background: #090b1b; }
.br .heading { flex: none; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .2em .5em; }
.br .heading b { font-size: 1.55em; }
.br button { box-sizing: border-box; min-height: calc(12 * var(--mm)); padding: .2em .6em; border: .07em solid #bccaff; border-radius: .16em; background: #303376; color: #fff; }
.br .details { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: .25em; }
.br .layout, .br .warning { flex: none; font-size: .92em; padding: 0 .35em .12em; color: #c9d3f4; }
.br .layout b, .br .warning { color: #ffda83; }
.br .move { flex: 1 0 auto; display: flex; flex-wrap: wrap; align-items: center; font-size: 1.2em; background: #181c39; }
.br .move b { flex: 1 1 5em; align-self: stretch; display: flex; flex-direction: column; justify-content: center; text-align: center; padding: .2em .15em; background: #292e61; border-right: .07em solid #818cd4; }
.br .move b.long { flex-basis: auto; flex-direction: row; flex-wrap: wrap; align-content: center; }
.br .move div { flex: 10 1 8em; padding: .23em .55em; }
.br .tip { flex: none; padding: .3em .3em 0; border-top: .06em solid #616c9c; color: #d7e1ff; }
";

const LOOK: &str = "
.look .br { padding: .1em .2em; color: var(--gs-light); background: var(--gs-back); }
.look .br .heading b { font-size: var(--gs-large); color: var(--gs-light); }
.look .br button { border: none; border-radius: 0; background: var(--gs-back); color: var(--gs-light); frame: var(--gs-button-fw); }
.look .br .layout, .look .br .tip { color: var(--gs-light); }
.look .br .layout b, .look .br .warning { color: var(--gs-light); }
.look .br .move { background: var(--gs-well); color: var(--gs-light); }
.look .br .move b { color: var(--gs-light); background: var(--gs-back); border-color: var(--gs-rim); }
.look .br .tip { border-color: var(--gs-rim); }
.look .br.small, .look .br.small * { font-size: 20dot; }
";

impl Game for Guide {
    type Ask = ();
    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.0, 6.0], look: &[LOOK] };

    fn look(&self) -> Option<&Look> {
        self.dressed.as_ref().or(self.dashboard.look())
    }

    fn added_now(&self, key: &str) -> shared::added::Now {
        use shared::added::Now;
        match key {
            "card" => Now::Chosen(if self.driving { "Driving" } else { "On foot" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("controls", "Controls")]
    }

    fn after_frame(&mut self, console: &Console, kept: &mut Kept) {
        if self.dashboard.look().is_none() && dashboard::visible(console) {
            self.dashboard.after_frame(&dashboard::FACTS, console);
            self.changed |= self.dashboard.look().is_some();
        }
        if self.letters.is_none() && console.frame % 30 == 0 && stage(console.ram) == Some(Stage::Driving) {
            self.letters = alphabet::read(console.more);
        }
        if self.dressed.is_none() {
            if let (Some(look), Some(letters)) = (self.dashboard.look(), &self.letters) {
                self.dressed = Some(alphabet::dress(look, letters));
                self.changed = true;
            }
        }
        if console.frame % 4 == 3 {
            let buttons = button_names(kept);
            self.changed |= buttons != self.buttons;
            self.buttons = buttons;
            self.follow_stage(console.ram, console.more);
        }
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn page<'a>(&'a self, _: &str, room: Room<'a>, p: &mut Page<'a, Act<()>>) {
        let [a, b, c, start] = &self.buttons;
        let (title, other) = if self.driving {
            ("Driving", "On-foot controls")
        } else {
            ("On foot", "Driving controls")
        };
        // Two-tile letters need a full 20-dot em even at their smallest scale.
        let small = room.look.is_some_and(|look| !look.wide.is_empty()) && room.unit < 4.0;
        p.el("div", if small { &["br", "small"] } else { &["br"] }, |p| {
            p.el("div", &["heading"], |p| {
                p.say("b", &[], title);
                p.button(&[], Act::Do(()), |p| p.text(other));
            });
            p.el("div", &["details"], |p| {
                let chosen = self.layout.filter(|_| !self.driving);
                if chosen.is_some() {
                    p.say("div", &["layout"], "For the button layout set in the game");
                } else {
                    p.el("div", &["layout"], |p| {
                        p.say("b", &[], "For the game’s default layout.");
                        p.say("div", &[], "A change made in the game’s options is not shown here.");
                    });
                }
                if [a, b, c].iter().any(|name| *name == UNASSIGNED) {
                    p.say("div", &["warning"], "Unassigned: that button was cleared. Set it under Controls > Game buttons.");
                }
                let mut row = |key: &str, action: &str| {
                    p.el("div", &["move"], |p| {
                        if matches!(key, "Backspace" | UNASSIGNED) {
                            // Two adjacent flex items let a single word wrap without adding a space.
                            p.el("b", &["long"], |p| {
                                let (first, rest) = key.split_at(4);
                                p.text(first);
                                p.text(rest);
                            });
                        } else {
                            p.say("b", &[], key);
                        }
                        p.say("div", &[], action);
                    });
                };
                if self.driving {
                    row("Up", "Accelerate");
                    row("Down", "Brake");
                    row(a, "Hold to fire a burst");
                    row(b, "Hold to boost");
                    row(c, "Fire a missile");
                    p.say("div", &["tip"], "Check the top left for remaining missiles.");
                } else {
                    let [weapon, attack, jump] = chosen.unwrap_or([0, 1, 2]).map(|n| &self.buttons[n]);
                    row(weapon, "Use the selected weapon");
                    row(attack, "Attack");
                    row(jump, "Jump");
                    if start == UNASSIGNED {
                        p.say("div", &["warning"], "Start is Unassigned, so you cannot pause to choose a weapon. Set it under Controls > Game buttons.");
                    } else {
                        p.say("div", &["tip"], &format!("Press {start} to pause. Choose a weapon with Left or Right, then press {start} to resume."));
                    }
                }
            });
        });
    }

    fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
        self.driving = !self.driving;
        self.changed = true;
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_program_in_memory_tells_the_stage() {
        let mut ram = vec![0; 0x1_0000];
        assert!(stage(&ram).is_none());
        ram[0x0e6c..][..8].copy_from_slice(&[0x47, 0xf9, 0x00, 0xa1, 0x00, 0x03, 0x17, 0x7c]);
        assert!(stage(&ram) == Some(Stage::Driving));
        ram.fill(0);
        ram[0x2a4a..][..8].copy_from_slice(&[0x61, 0x00, 0xd6, 0xb6, 0x13, 0xc0, 0x00, 0x23]);
        assert!(stage(&ram) == Some(Stage::OnFoot));
    }

    #[test]
    fn only_a_whole_layout_counts() {
        let mut word = vec![0; 0x4_0000];
        assert_eq!(layout(&word), None);
        word[0x3_fe3e..][..3].copy_from_slice(&[5, 6, 4]);
        assert_eq!(layout(&word), Some([2, 0, 1]));
        word[0x3_fe3e..][..3].copy_from_slice(&[5, 5, 4]);
        assert_eq!(layout(&word), None);
    }

    #[test]
    fn the_players_choice_holds_until_the_other_kind_of_stage() {
        let buttons = ["Y", "B", "A", "Start"].map(String::from);
        let mut guide = Guide { buttons, stage: None, driving: true, layout: None, changed: false, dashboard: StyleWatch::default(), letters: None, dressed: None };
        let (mut driving, mut on_foot, between) = (vec![0; 0x1_0000], vec![0; 0x1_0000], vec![0; 0x1_0000]);
        driving[0x0e6c..][..8].copy_from_slice(&[0x47, 0xf9, 0x00, 0xa1, 0x00, 0x03, 0x17, 0x7c]);
        on_foot[0x2a4a..][..8].copy_from_slice(&[0x61, 0x00, 0xd6, 0xb6, 0x13, 0xc0, 0x00, 0x23]);
        guide.follow_stage(&driving, &[]);
        guide.driving = false;
        guide.follow_stage(&between, &[]);
        guide.follow_stage(&driving, &[]);
        assert!(!guide.driving);
        guide.follow_stage(&on_foot, &[]);
        guide.follow_stage(&driving, &[]);
        assert!(guide.driving);
    }
}
