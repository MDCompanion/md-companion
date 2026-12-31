// SPDX-License-Identifier: GPL-3.0-only
//! On made-up memory.

use mdpages::Kept;

use crate::now::{Link, Now, Watch};

const STORY: usize = 0xec24;

#[derive(Clone)]
struct Made(Vec<u8>);

impl Made {
    fn case(date: u16, time: u16) -> Made {
        let mut m = Made(vec![0; 0x10000]);
        m.0[0xeee6..0xeee6 + 0x300].fill(0xff);
        m.flag(0x18a, 0xaaaa).flag(0x80, date).flag(0x82, time).name(0xf21a, "BBEDROOM")
    }

    fn word(mut self, at: usize, value: u16) -> Made {
        self.0[at..at + 2].copy_from_slice(&value.to_be_bytes());
        self
    }

    fn flag(self, at: usize, value: u16) -> Made {
        self.word(STORY + at, value)
    }

    fn name(mut self, at: usize, name: &str) -> Made {
        self.0[at..at + 8].fill(0);
        self.0[at..at + name.len()].copy_from_slice(name.as_bytes());
        self
    }

    fn room(self, name: &str) -> Made {
        self.name(0xf21a, name)
    }

    /// With the inventory open, where the player lets the time pass.
    fn inventory(self) -> Made {
        self.word(0xeb9e, 0xff00)
    }
}

/// The game with the pages beside it.
struct Play {
    watch: Watch,
    kept: Kept,
    frame: u64,
    room: String,
    shown: Made,
}

impl Play {
    fn new() -> Play {
        Play { watch: Watch::default(), kept: Kept::default(), frame: 0, room: String::new(), shown: Made::case(0x0731, 0x1200) }
    }

    fn frame(&mut self, made: &Made) {
        self.frame += 1;
        self.watch.read(&made.0, self.frame, &mut self.kept);
    }

    /// The memory as it is, for two frames.
    fn stands(&mut self, made: Made) -> &Now {
        self.frame(&made);
        self.frame(&made);
        let end = made.0[0xf21a..0xf222].iter().position(|&b| b == b'.' || b == 0).unwrap_or(8);
        self.room = String::from_utf8(made.0[0xf21a..0xf21a + end].to_vec()).unwrap();
        self.shown = made;
        self.watch.now.as_ref().unwrap()
    }

    /// The play goes on, through a door where the room is another.
    fn on(&mut self, made: Made) -> &Now {
        let from = self.room.clone();
        self.stands(made.name(0xf226, &from))
    }

    /// A scene that the game had planned comes up, and notes the room to return to.
    fn scene(&mut self, made: Made) -> &Now {
        let back = self.room.clone();
        self.stands(made.name(0xf22e, &back))
    }

    /// The game's own load: its menu hides the pointer, then the room is opened anew from the save.
    fn loads(&mut self, made: Made) -> &Now {
        let menu = self.shown.clone().inventory().word(0xf1fc, 0xff00);
        self.frame(&menu);
        self.frame(&menu);
        self.frame(&made.clone().inventory().word(0xeec4, 0xffff));
        self.stands(made)
    }
}

/// The Jake has given the address, in his booth.
fn address(time: u16, room: &str) -> Made {
    Made::case(0x0731, time).room(room).flag(0x132, 1)
}

/// A case from its first minute to the address at `time`.
fn begun(time: u16) -> Play {
    let mut play = Play::new();
    play.on(Made::case(0x0731, 0x1200));
    play.on(Made::case(0x0731, time).inventory());
    play.on(Made::case(0x0731, time).room("BOOTHJK."));
    play.on(address(time, "BOOTHJK."));
    play
}

fn unseen(now: &Now) -> usize {
    now.places.iter().filter(|p| p.unseen).count()
}

#[test]
fn a_place_link_needs_both_its_source_and_a_current_map_entry() {
    let mut play = Play::new();
    let coat = Link::Left { station: 7, thing: 3 };
    let dropped = Made::case(0x0731, 0x1201).name(0xeee6, "CHEN_DR").word(0xeeee, 3);
    let hidden = play.on(dropped.clone());
    assert!(hidden.destination(coat).is_none());
    assert_eq!(hidden.left[0].1, "another room");

    let visible = dropped.flag(0x132, 1);
    let now = play.on(visible.clone());
    let lead = Link::Lead(7, now.open.iter().find(|l| l.0 == Some(7)).unwrap().1);
    assert_eq!(now.destination(coat).unwrap().station, 7);
    assert_eq!(now.destination(lead).unwrap().station, 7);
    play.watch.selection = Some(coat);
    let taken = visible.clone().flag(4 * 3, 1);
    assert!(play.on(taken).destination(coat).is_none());
    assert!(play.watch.selection.is_none());
    assert!(play.on(visible.clone().word(0xeef0, 3)).destination(coat).is_none());

    play.watch.selection = Some(lead);
    play.loads(visible);
    assert!(play.watch.selection.is_none());
}

#[test]
fn taken_is_not_worn() {
    let mut play = Play::new();
    let mut held = Made::case(0x0731, 0x1201).flag(4 * 4 + 2, 0xffff);
    held.0[0xf1fa] = 0x80;
    held.0[0xeca9] = 4;
    let now = play.on(held);
    assert_eq!((now.held, now.worn.len(), now.carried.len()), (Some(4), 0, 0));
    let now = play.on(Made::case(0x0731, 0x1202).flag(4 * 4, 1).flag(4 * 4 + 2, 0xffff));
    assert_eq!((now.held, &now.worn[..], &now.carried[..]), (None, &[][..], &[(4, 1)][..]));
    let now = play.on(Made::case(0x0731, 0x1203).flag(4 * 4, 1).flag(4 * 4 + 2, 1));
    assert_eq!((&now.worn[..], now.carried.len()), (&[4][..], 0));
}

#[test]
fn a_rewind_keeps_what_was_seen_by_then_and_a_new_case_nothing() {
    let mut play = begun(0x1240);
    let then = play.frame;
    play.on(address(0x1330, "BOOTHJK.").inventory());
    play.on(address(0x1330, "RECORD.C"));
    let trace = |room: &str| address(0x1330, room).flag(0x134, 1);
    play.on(trace("KAISEKI."));
    let now = play.on(trace("RECORD.C"));
    assert_eq!((now.learned.clone(), unseen(now)), (vec![(1, 0x0731_1330), (14, 0x0731_1330), (2, 0x0731_1240), (11, 0x0731_1240)], 3));

    play.frame = then - 1;
    let now = play.stands(address(0x1240, "BOOTHJK."));
    assert_eq!((now.learned.clone(), unseen(now)), (vec![(2, 0x0731_1240), (11, 0x0731_1240)], 3));

    // Back at the title, then a new case.
    play.frame(&Made(vec![0; 0x10000]));
    let now = play.stands(Made::case(0x0731, 0x1200));
    assert_eq!((now.learned.len(), now.known.len(), unseen(now)), (0, 0, 3));
}

#[test]
fn a_near_later_save_of_another_course_shows_what_but_not_when() {
    // No jump in the frames, the same room and marks, eight minutes on: only the game's own load tells.
    let mut play = begun(0x1240);
    play.stands(Made::case(0x0731, 0x1240).room("BKINOW.C").flag(0x132, 1).name(0xf226, "BOOTHJK"));
    play.on(address(0x1240, "BOOTHJK."));
    assert!(play.watch.now.as_ref().unwrap().deadline.is_some());
    let now = play.loads(address(0x1241, "BOOTHJK."));
    assert_eq!((now.learned.clone(), now.known.clone(), unseen(now)), (vec![], vec![11], 0));
    assert_eq!(now.deadline, None);
    // What comes after it is seen again.
    play.on(address(0x1241, "CHEN_RM."));
    play.on(address(0x1241, "CHEN_RM.").flag(0x13e, 1));
    let now = play.on(address(0x1241, "CHEN_BT.").flag(0x13e, 1));
    assert_eq!((now.learned.clone(), now.known.clone()), (vec![(12, 0x0731_1241)], vec![11]));

    // Without that sign: a step of the clock, a room without a door, a mark in a room that does not set it.
    for made in [address(0x1248, "BOOTHJK."), address(0x1240, "LOBBY.CA"), address(0x1240, "BOOTHJK.").flag(0x13c, 2), Made::case(0x0731, 0x1240).room("BOOTHJK.")] {
        let mut play = begun(0x1240);
        let now = play.stands(made);
        assert_eq!((now.learned.len(), unseen(now)), (0, 0));
    }
}

#[test]
fn a_saved_state_brings_its_own_times_and_they_must_fit() {
    let mut play = begun(0x1240);
    let state = play.watch.state();
    play.on(address(0x1330, "BOOTHJK.").inventory());
    play.watch.set_state(&state);
    play.frame = 5;
    let now = play.stands(address(0x1240, "BOOTHJK."));
    assert_eq!(now.learned, [(2, 0x0731_1240), (11, 0x0731_1240)]);
    play.watch.set_state(&state);
    let now = play.stands(address(0x1240, "CHEN_RM.").flag(0x13e, 1));
    // Chen Lu's mark waits in the room that the state opens, and shows in the next.
    assert_eq!((now.learned.len(), now.known.clone()), (0, vec![11]));
    let now = play.on(address(0x1240, "CHEN_BT.").flag(0x13e, 1));
    assert_eq!(now.known, [11, 12]);
}

#[test]
fn a_long_wait_and_a_night_are_no_break() {
    let mut play = begun(0x1240);
    for time in [0x1340, 0x1440, 0x1540, 0x1640] {
        play.on(address(time, "BOOTHJK.").inventory());
    }
    play.on(address(0x1640, "LOBBY.CA"));
    play.scene(address(0x1700, "BKINOW.C").inventory());
    play.on(address(0x1700, "CESTAB.C"));
    for time in [0x1800, 0x1900, 0x2000, 0x2100, 0x2200, 0x2300] {
        play.on(address(time, "CESTAB.C").inventory());
    }
    let next = |time, room: &str| Made::case(0x0801, time).room(room).flag(0x132, 1);
    play.on(next(0x0000, "CESTAB.C").inventory());
    play.on(next(0x0100, "CESTAB.C").inventory());
    play.scene(next(0x0100, "SLPOUT.C").inventory());
    play.stands(next(0x1200, "SLPOUT.C").name(0xf22e, "CESTAB.C"));
    let now = play.stands(next(0x1200, "CESTAB.C").name(0xf22e, "CESTAB.C"));
    assert_eq!((now.learned.clone(), now.known.len()), (vec![(1, 0x0731_1640), (2, 0x0731_1240), (11, 0x0731_1240)], 0));
    assert_eq!(now.deadline.as_ref().unwrap().left, 300);
}

#[test]
fn a_trip_is_noted_with_its_minutes_and_stays_after_a_load() {
    let mut play = Play::new();
    play.on(Made::case(0x0731, 0x1203));
    let map = |time| Made::case(0x0731, time).room("EMAP.CAT").flag(0x20a, 1);
    play.on(map(0x1204));
    let away = map(0x1204).flag(0x07a, 0x15).room("KARYN.CA");
    assert_eq!(play.on(away).here, Some((0, "Bedroom")));
    let now = play.on(map(0x1219).room("KARYN.CA"));
    assert_eq!((now.here, now.learned[0]), (Some((6, "Karyn's place")), (6, 0x0731_1219)));
    let now = play.loads(map(0x1300));
    assert_eq!(now.places.iter().find(|p| p.name == "Karyn's place").unwrap().trips, [(false, 15, None, None)]);
    assert_eq!((now.learned.len(), unseen(now)), (0, 0));
}

#[test]
fn a_trip_says_the_time_it_leaves_on_the_collar() {
    let mut play = Play::new();
    play.kept.set("trips", "0,1,6,15");
    play.on(Made::case(0x0731, 0x1203));
    let map = |time| Made::case(0x0731, time).room("EMAP.CAT").flag(0x20a, 1);
    let worn = |time| map(time).flag(0x1a8, 0x208).flag(0x170, 0x1300);
    let trip = |now: &Now| now.places.iter().find(|p| p.name == "Karyn's place").unwrap().trips[0];
    assert_eq!(trip(play.on(map(0x1300))), (false, 15, None, None));
    assert_eq!(trip(play.on(worn(0x1301))), (false, 15, None, Some((11, "left on the collar"))));
    assert_eq!(trip(play.on(worn(0x1312))), (false, 15, None, None));
    assert_eq!(trip(play.on(worn(0x1313))), (false, 15, Some("too late for Karyn's collar"), None));
}

#[test]
fn a_mark_set_before_the_scene_tells_of_it_waits_for_the_next_room() {
    let mut play = begun(0x1240);
    let inside = |time, room: &str| address(time, room).flag(0x13e, 1);
    let when = |now: &Now, event: usize| now.learned.iter().find(|l| l.0 == event).map(|l| l.1);
    play.on(address(0x1240, "CHEN_DR."));
    play.on(address(0x1240, "CHEN_RM."));
    assert_eq!(when(play.on(inside(0x1240, "CHEN_RM.")), 12), None);
    assert_eq!(when(play.on(inside(0x1241, "CHEN_RM.")), 12), None);
    assert_eq!(when(play.on(inside(0x1241, "CHEN_BT.")), 12), Some(0x0731_1240));

    // Karyn's trace: a scene without a room of its own does not count as the next room, and Qwong's house waits too.
    let trace = |room: &str| inside(0x1241, room).flag(0x134, 1);
    let qwong = |now: &Now| (now.learned.iter().any(|l| l.0 == 14), now.places.iter().any(|p| p.name == "Qwong's house"));
    play.on(inside(0x1241, "RECORD.C"));
    assert_eq!(qwong(play.on(trace("KAISEKI."))), (false, false));
    assert_eq!(qwong(play.on(trace("RECORD.C"))), (true, true));
    // A date that both came to nothing and is marked as over is not called kept.
    play.on(trace("RECORD.C").flag(0x156, 1));
    let now = play.scene(trace("JQDED.CA").flag(0x156, 7));
    assert!(now.learned.iter().all(|l| l.0 != 20 && l.0 != 21));
    // A load in the room that sets an early mark may run its scene again, so it waits; the rest stands at once.
    assert_eq!(play.loads(inside(0x1241, "CHEN_RM.")).known, [11]);
    assert_eq!(play.on(inside(0x1241, "CHEN_BT.")).known, [11, 12]);
    // Set in a room left long ago, it stands at once.
    assert_eq!(play.loads(inside(0x1241, "BOOTHJK.")).known, [11, 12]);
}

#[test]
fn unfinished_business_is_listed_only_when_asked() {
    assert_eq!(crate::STILL_TO_DO.normal, "off");
    assert_eq!(crate::APPOINTMENTS.normal, "off");
    let mut play = Play::new();
    // Agreed to meet today, and an address not yet followed up: one line of each kind.
    let now = play.on(address(0x1201, "BOOTHJK.").flag(0x156, 1).flag(0x1c4, 0x0731));
    let at = |todo, dates| now.to_do(todo, dates).map(|l| l.0).collect::<Vec<_>>();
    assert_eq!(at(false, false), []);
    assert_eq!(at(false, true), [Some(6)]);
    assert_eq!(at(true, false), [Some(7)]);
    assert_eq!(at(true, true), [Some(6), Some(7)]);
}

#[test]
fn the_pages_show_the_date_once_a_case_is_read() {
    use mdpages::Game as _;
    let mut pages = crate::Companion::default();
    assert_eq!(pages.status_shown("case"), 0);
    let made = Made::case(0x0731, 0x1201);
    let mut kept = Kept::default();
    (1..=2).for_each(|frame| pages.0.read(&made.0, frame, &mut kept));
    assert_eq!(["case", "things", "place"].map(|page| pages.status_shown(page)), [crate::picture::DATE; 3]);
    // Back at the title.
    pages.0.read(&made.room("START").0, 3, &mut kept);
    assert_eq!(pages.status_shown("case"), 0);
}
