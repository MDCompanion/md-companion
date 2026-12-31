// SPDX-License-Identifier: GPL-3.0-only
//! The pages on made-up memory.

use mdengine::vdp::Vdp;
use mdpages::ui::Screen;
use mdpages::{Console, Kept, Surface};

use crate::Companion;

struct Play {
    ram: Vec<u8>,
    vdp: Box<Vdp>,
    surface: Surface<Companion>,
    frame: u64,
}

impl Play {
    /// With the hints switched on.
    fn hinted() -> Play {
        let mut kept = Kept::default();
        kept.set(crate::HINTS.name, "on");
        Play::new(kept)
    }

    /// Sonic runs in the first act of Collision Chaos, in the Present.
    fn new(kept: Kept) -> Play {
        let screen = Screen { width: 640.0, height: 456.0, unit: 4.2, ratio: 1.0 };
        let mut play = Play {
            ram: vec![0; 0x10000],
            vdp: Box::new(Vdp::new(true)),
            surface: Surface::new(Companion::default(), screen, kept).unwrap(),
            // The pages there are is looked up on every fourth frame, this one among them.
            frame: 3,
        };
        play.put(0xfd08, &[0, 0x20, 1, 0x12]).put(0x1957, &[1]).put(0x1506, &[1, 0, 3]).put(0x152e, &[1]).put(0x1513, &[32]);
        play.put(0x1515, &[4, 7]).put(0xd024, &[2]);
        play
    }

    fn put(&mut self, at: usize, bytes: &[u8]) -> &mut Play {
        self.ram[at..at + bytes.len()].copy_from_slice(bytes);
        self
    }

    fn page(&mut self, id: &'static str) -> String {
        self.frame += 4;
        let console = Console { rom: &[], ram: &self.ram, more: &[], vdp: &self.vdp, battery: &[], frame: self.frame };
        self.surface.after_frame(&console, 0.0);
        self.surface.nav.open(id, 0.0);
        self.surface.show(0.0);
        assert!(self.surface.ui().faults().is_empty(), "{:?}", self.surface.ui().faults());
        self.surface.ui().said()
    }
}

#[track_caller]
fn has(page: &str, words: &[&str]) {
    words.iter().for_each(|w| assert!(page.contains(w), "{w} is not in: {page}"));
}

#[test]
fn a_sign_is_shown_while_the_game_holds_it_and_not_after() {
    let mut play = Play::hinted();
    has(&play.page("travel"), &["Collision Chaos 1", "No time sign is active", "Break the robot teleporter", "Rings 32/50", "Time 4:07", "Lives 3"]);
    play.put(0xf784, &[0xff]);
    has(&play.page("travel"), &["PAST sign", "4.2 s", "The sign stays active", "It leads to the Past."]);
    play.put(0xf786, &[0, 60]);
    has(&play.page("travel"), &["3.0 s", "you start again"]);
    play.put(0xf786, &[0, 110]);
    has(&play.page("travel"), &["2.0 s", "the sign is lost"]);
    play.put(0xf784, &[0, 0, 0, 0]);
    let page = play.page("travel");
    assert!(!page.contains("PAST") && page.contains("No time sign is active"), "{page}");
    // The Future is a good one once the teleporter is broken.
    play.put(0xf784, &[1]);
    has(&play.page("travel"), &["FUTURE sign", "It leads to the Bad Future."]);
    play.put(0x156a, &[1]);
    has(&play.page("travel"), &["It leads to the Good Future.", "Broken", "Act 2 needs"]);
}

#[test]
fn what_the_zone_still_needs() {
    let mut play = Play::hinted();
    play.put(0x1507, &[1]);
    has(&play.page("travel"), &["Act 1 ended without it"]);
    play.put(0x1590, &[1]);
    has(&play.page("travel"), &["Break this act's teleporter"]);
    play.put(0x156a, &[1]);
    has(&play.page("travel"), &["Both acts are done"]);
    play.put(0x1507, &[2]).put(0x152e, &[2]);
    has(&play.page("travel"), &["This zone has its Good Future", "no time travel"]);
}

#[test]
fn stones_zones_and_the_good_ending() {
    let mut play = Play::hinted();
    play.put(0x1506, &[2, 1]).put(0x0f1a, &[0b11]).put(0x0f20, &[0b101]);
    has(&play.page("progress"), &["2 of 7 Time Stones", "a Good Future in all 7 zones", "5 Time Stones are missing, 9 giant rings are ahead", "18 more rings"]);
    play.put(0x0f1a, &[0b01]).put(0x1513, &[51]);
    has(&play.page("progress"), &["only with all 7 Time Stones now", "Open: keep 50 rings"]);
    play.put(0x0f20, &[0x7f]);
    has(&play.page("progress"), &["7 of 7 Time Stones", "The good ending is safe"]);
}

#[test]
fn no_directions_until_asked() {
    let mut play = Play::new(Kept::default());
    play.put(0x1507, &[1]).put(0x0f20, &[0b101]);
    let travel = play.page("travel");
    has(&travel, &["Act 1 ended with its teleporter whole.", "Still whole", "Rings 32/50"]);
    assert!(!travel.contains("Time Stones can"), "{travel}");
    let progress = play.page("progress");
    has(&progress, &["2 of 7 Time Stones", "5 Time Stones are missing", "You are here"]);
    assert!(!progress.contains("Good ending") && !progress.contains("Giant ring at the end"), "{progress}");
    // A special stage, after a giant ring.
    play.put(0xfd08, &[0, 0xff, 0x2a, 0x36]).put(0x156e, &[1]);
    let page = play.page("travel");
    assert!(page.contains("Special stage") && !page.contains("Next:"), "{page}");
}

#[test]
fn nothing_of_the_play_before() {
    let mut play = Play::new(Kept::default());
    play.put(0xf784, &[0xff, 0, 0, 40]);
    has(&play.page("travel"), &["PAST sign"]);
    let act = play.ram.clone();
    // The title, with the act's figures still in memory.
    play.put(0xfd08, &[0, 0xff, 0x22, 0x96]);
    for id in ["travel", "progress"] {
        let page = play.page(id);
        assert!(page.contains("fills when an act begins") && !page.contains("Collision") && !page.contains("32"), "{page}");
    }
    // A loaded state clears the page until its own memory is read; a new game has no stones and no sign.
    play.ram = act;
    play.page("travel");
    mdpages::Game::set_state(&mut play.surface.game, "", 0);
    assert!(play.surface.game.now.is_none());
    play.put(0xf784, &[0; 4]).put(0x1506, &[0, 0]).put(0x1513, &[0]);
    let page = play.page("travel");
    assert!(page.contains("Palmtree Panic 1") && !page.contains("PAST") && page.contains("Rings 0/50"), "{page}");
    // A demo is nobody's play.
    play.put(0x1581, &[1]);
    has(&play.page("travel"), &["fills when an act begins"]);
}
