// SPDX-License-Identifier: GPL-3.0-only
//! Whatever happens during a write, the last good save is still there. All saves here are made up.

mod common;

use common::{clock, Card, CLOCK};
use mdprogram::carry::{self, Coming, Stopped};
use mdprogram::disk::{Disk, Folder};
use mdprogram::keeper::Keeper;
use mdprogram::library::{self, Moved};
use mdprogram::saves::{not_read, Moment, Now, Place, Playing, Read, Reason, Saves, Say, NOT_SAVED};
use mdprogram::settings::Settings;
use mdprogram::shared_folder::{self, sync, Reach, Running, Synced};
use mdprogram::store::{beside, Brought, Store, Trouble};
use std::sync::atomic::{AtomicU32, Ordering, Ordering::SeqCst};
use std::sync::Arc;
use std::time::Duration;

const KEY: &str = "save/game/battery.bin";

fn save(n: u8) -> Vec<u8> {
    (0..200).map(|i| n.wrapping_mul(31) ^ i).collect()
}

#[test]
fn a_write_cut_short_anywhere() {
    // An older version's plain file, then three saves, with the power cut after each possible number of changes.
    for cut in 0..12 {
        let card = Card::default();
        card.put(KEY, &save(0), 5);
        card.cut_after(Some(cut));
        let mut store = card.store();
        let mut last = 0;
        for n in 1..=3 {
            if store.set(KEY, &save(n)).is_err() {
                break;
            }
            last = n;
        }
        card.cut_after(None);
        let mut store = card.store();
        let kept = store.get(KEY).unwrap().unwrap();
        assert!(kept.bytes == save(last) || kept.bytes == save(last + 1), "cut after {cut} changes");
        assert!(!kept.earlier);
        store.set(KEY, &save(9)).unwrap();
        assert_eq!(card.store().get(KEY).unwrap().unwrap().bytes, save(9));
    }
}

#[test]
fn a_full_card() {
    let card = Card::default();
    let mut store = card.store();
    store.set(KEY, &save(1)).unwrap();
    store.set(KEY, &save(2)).unwrap();
    let before = card.names();
    card.0.lock().unwrap().room = Some(500);
    for _ in 0..3 {
        assert!(matches!(store.set(KEY, &save(3)), Err(Trouble::Unwritten(_))));
        assert_eq!(store.get(KEY).unwrap().unwrap().bytes, save(2));
    }
    assert_eq!(card.names(), before, "nothing half written stays behind");
    card.0.lock().unwrap().room = None;
    store.set(KEY, &save(3)).unwrap();
    assert_eq!(store.get(KEY).unwrap().unwrap().bytes, save(3));
}

#[test]
fn a_damaged_file() {
    let good = Card::default();
    let mut store = good.store();
    store.set(KEY, &save(1)).unwrap();
    store.set(KEY, &save(2)).unwrap();
    let newest = "save/game/battery.bin.kept2";
    let whole = good.file(newest).unwrap();
    for at in 0..whole.len() {
        let mut changed = whole.clone();
        changed[at] ^= 0x10;
        for bytes in [&changed[..], &whole[..at]] {
            let card = good.copy();
            card.put(newest, bytes, 1);
            let mut store = card.store();
            let kept = store.get(KEY).unwrap().unwrap();
            assert_eq!((kept.bytes, kept.earlier), (save(1), true));
            // The next save replaces the damaged file, not the good one.
            store.set(KEY, &save(3)).unwrap();
            assert!(card.file("save/game/battery.bin.kept1").is_some());
            assert_eq!(card.file(&format!("{newest}.damaged")).unwrap(), bytes);
            assert_eq!(store.get(KEY).unwrap().unwrap().bytes, save(3));
        }
    }
    // With both damaged the result is never "no save".
    good.put(newest, &whole[1..], 1);
    good.put("save/game/battery.bin.kept1", &[], 1);
    let mut store = good.store();
    assert!(matches!(store.get(KEY), Err(Trouble::Damaged)));
    store.put_aside(KEY, |_| true).unwrap();
    assert!(store.get(KEY).unwrap().is_none());
}

/// An older version of the app on a full device leaves an empty file.
#[test]
fn a_game_whose_only_save_is_empty_can_begin_anew() {
    let card = Card::default();
    card.put(KEY, &[], 1);
    let mut saves = game(&card);
    assert!(matches!(saves.cartridge(), Err(Trouble::Damaged)));
    assert!(saves.put_cartridge_aside(200).unwrap().is_none());
    saves.keep_cartridge(&save(1));
    assert!(saves.leave());
    assert_eq!(game(&card).cartridge().unwrap().unwrap().bytes, save(1));
    assert_eq!(card.names(), [format!("{KEY}.damaged"), format!("{KEY}.kept1")]);
    // One that was cut short is whole for the store. What was put aside before stays.
    card.put(KEY, &save(2)[..90], 1);
    let mut saves = game(&card);
    assert_eq!(saves.cartridge().unwrap().unwrap().bytes.len(), 90);
    assert_eq!(saves.put_cartridge_aside(200).unwrap().unwrap().bytes, save(1));
    assert_eq!((card.file(&format!("{KEY}.damaged")), card.file(&format!("{KEY}.2.damaged"))), (Some(vec![]), Some(save(2)[..90].to_vec())));
}

#[test]
fn a_file_that_cannot_be_read_is_not_written_over() {
    let card = Card::default();
    card.store().set(KEY, &save(1)).unwrap();
    card.0.lock().unwrap().unreadable = vec!["save/game/battery.bin.kept1".into()];
    let mut store = card.store();
    assert!(matches!(store.get(KEY), Err(Trouble::Unreadable(_))));
    assert!(matches!(store.set(KEY, &save(2)), Err(Trouble::Unreadable(_))));
    // Other files of the game can still be saved.
    store.set("save/game/state0.bin", &save(4)).unwrap();
    let mut saves = game(&card);
    assert!(saves.cartridge().is_err());
    saves.keep_cartridge(&save(5));
    card.0.lock().unwrap().unreadable.clear();
    assert!(saves.leave());
    assert_eq!(store.get(KEY).unwrap().unwrap().bytes, save(1));
}

#[test]
fn a_save_the_game_would_not_take() {
    let proof = Some((|bytes: &[u8]| bytes[0] == 1) as fn(&[u8]) -> bool);
    let card = Card::default();
    let mut store = card.store();
    store.set_proved(KEY, &[1, 1], proof, None).unwrap();
    for n in 2..6 {
        store.set_proved(KEY, &[0, n], proof, None).unwrap();
        assert_eq!(store.get_proved(KEY, proof).unwrap().unwrap().bytes, [1, 1]);
    }
    store.set_proved(KEY, &[1, 6], proof, None).unwrap();
    assert_eq!(store.get_proved(KEY, proof).unwrap().unwrap().bytes, [1, 6]);

    let proof = mdprogram::proof::of("phantasy-star-4").unwrap();
    let mut made_up = vec![0; 0x2000];
    made_up[2..17].copy_from_slice(b"PHANTASY STAR 4");
    made_up[0xb00..0xb04].fill(200);
    assert!(!proof(&made_up));
    made_up[0x16..0x18].copy_from_slice(&800u16.to_be_bytes());
    assert!(proof(&made_up));
}

/// A made-up save that passes the check of Phantasy Star IV.
fn whole_save(n: u8) -> Vec<u8> {
    let mut save = vec![0; 0x2000];
    save[2..17].copy_from_slice(b"PHANTASY STAR 4");
    save[0xb00] = n;
    save[0x17] = n;
    save
}

/// The app ended in the middle of the game's own save, so the newest file holds half of one.
#[test]
fn a_half_save_is_never_carried_nor_costs_the_whole_one() {
    const KEY: &str = "save/phantasy-star-4/battery.bin";
    let card = Card::default();
    let mut store = card.store().with_clock(|| 1_000_000);
    let mut half = whole_save(2);
    half[0x17] = 0;
    store.set(KEY, &whole_save(1)).unwrap();
    store.set(KEY, &half).unwrap();
    let here = |store: &Store| store.get(KEY).unwrap().unwrap().bytes;
    assert!(here(&store) == whole_save(1));
    let mut out = Vec::new();
    let mut offered = Vec::new();
    let settings = Settings::default();
    let look = std::cell::RefCell::new(&mut offered);
    carry::write_backup(&Keeper::new(card.store(), || {}), &settings, "2026-01-31T00:00:00.000Z", &|_, bytes| { look.borrow_mut().push(bytes.to_vec()); true }, &mut out).unwrap();
    assert!(offered == [whole_save(1)], "the half one went into the backup");
    // Another save is imported, and the import is undone.
    assert_eq!(import(&mut store, &[(KEY, whole_save(3), 1_000_001)], true).unwrap(), 1);
    assert!(here(&store) == whole_save(3));
    assert_eq!(carry::undo_import(&mut store).unwrap().back, 1);
    assert!(here(&store) == whole_save(1));
}

#[test]
fn two_versions_side_by_side() {
    let card = Card::default();
    card.put(KEY, &save(1), 900);
    let mut store = card.store();
    store.set(KEY, &save(2)).unwrap();
    store.set(KEY, &save(3)).unwrap();
    assert_eq!(card.file(KEY).unwrap(), save(1), "the old version still finds its own save");
    // The player goes on in the old version, on a device whose clock is wrong.
    card.put(KEY, &save(4), 1);
    let mut store = card.store();
    assert_eq!(store.get(KEY).unwrap().unwrap().bytes, save(4));
    store.set(KEY, &save(5)).unwrap();
    store.set(KEY, &save(6)).unwrap();
    assert_eq!(store.get(KEY).unwrap().unwrap().bytes, save(6));
    let aside: Vec<_> = card.names().into_iter().filter(|n| n.ends_with(".before")).collect();
    assert!(!aside.is_empty(), "what was saved here before is put aside");
    assert_eq!(store.keys("save/game/").unwrap(), [KEY]);

    // A file of a later version of this program is neither treated as damaged nor overwritten.
    let path = "save/game/battery.bin.kept1";
    let later = of_a_later_version(card.file(path).unwrap());
    card.put(path, &later, 1);
    assert!(matches!(card.store().get(KEY), Err(Trouble::Newer)));
    assert!(matches!(card.store().set(KEY, &save(7)), Err(Trouble::Newer)));
    assert_eq!(card.file(path).unwrap(), later);

    // Two instances of the program: the last save is the newest for both.
    let card = Card::default();
    let (mut a, mut b) = (card.store(), card.store());
    for n in 0..8 {
        let store = if n % 3 == 0 { &mut a } else { &mut b };
        store.set(KEY, &save(n)).unwrap();
        assert_eq!(a.get(KEY).unwrap().unwrap().bytes, save(n));
    }
}

/// The same file as a later version of this program would mark it.
fn of_a_later_version(mut file: Vec<u8>) -> Vec<u8> {
    let end = file.len() - 4;
    file[4] = 2;
    let sum = crc32fast::hash(&file[..end]).to_le_bytes();
    file[end..].copy_from_slice(&sum);
    file
}

#[test]
fn numbers_after_a_folder_that_could_not_be_listed() {
    let card = Card::default();
    let mut store = card.store();
    (0..3).for_each(|n| assert_eq!(store.set(KEY, &save(n)).unwrap(), n as u64 + 1));
    let mut store = card.store();
    card.0.lock().unwrap().unlisted = true;
    store.set("save/game/state0.bin", &save(4)).unwrap();
    card.0.lock().unwrap().unlisted = false;
    assert_eq!(store.set("save/game/state1.bin", &save(5)).unwrap(), 4, "it is newer than the cartridge's save");
}

fn older(bytes: &[u8]) -> Option<Moment> {
    let console = bytes.strip_prefix(b"OLD")?.to_vec();
    Some(Moment { console, copy: "@512:4660".into(), ..Default::default() })
}

fn game(card: &Card) -> Saves {
    playing(Arc::new(Keeper::new(card.store().with_clock(clock), || {})))
}

fn playing(keeper: Arc<Keeper>) -> Saves {
    of(keeper, false)
}

fn of(keeper: Arc<Keeper>, disc: bool) -> Saves {
    let mut rom = vec![0; 0x400];
    rom[512..514].copy_from_slice(&[0x12, 0x34]);
    let playing = Playing { id: "game".into(), rom: Arc::new(rom), copy: "THIS-1".into(), disc, proof: None, tweaked: Box::new(|_, _| false), older, program: "0".into() };
    let mut saves = Saves::new(keeper, playing);
    saves.refresh();
    saves
}

#[test]
fn a_state_of_a_later_version_is_not_called_unreadable() {
    let card = Card::default();
    let mut file = moment(1).pack("9");
    file[8] += 1; // the format's version
    for name in ["state1.bin", "exit.bin"] {
        card.store().set(&format!("save/game/{name}"), &file).unwrap();
    }
    let saves = game(&card);
    let why = saves.read(Place::Slot(1)).unwrap_err();
    assert!(matches!(why, Trouble::Newer));
    assert!(not_read(&why).starts_with("A newer version"));
    assert_eq!(saves.exit_at_start(clock()), Err(not_read(&why).into()));
}

/// A console just switched on, with this cartridge memory.
fn begins_with(memory: &[u8]) -> Option<Vec<u8>> {
    let mut part = Vec::new();
    mdstate::put_bytes(&mut part, "console", mdstate::Kind::U8, false, memory);
    Some(part)
}

fn moment(n: u8) -> Moment {
    let mut console = Vec::new();
    mdstate::put_bytes(&mut console, "machine/ram", mdstate::Kind::U8, true, &save(n));
    Moment { console, tag: "play".into(), picture: vec![n; 9], ..Default::default() }
}

fn news(saves: &mut Saves) -> Vec<Say> {
    saves.leave();
    saves.news(0)
}

/// The value that `moment` put into the console's part.
fn memory(console: &[u8]) -> Vec<u8> {
    mdstate::parts(console).next().unwrap().values.to_vec()
}

fn console(saves: &Saves, place: Place) -> Vec<u8> {
    match saves.read(place).unwrap() {
        Read::Ready(m) | Read::Ask(m) if m.copy.starts_with('@') => m.console,
        Read::Ready(m) | Read::Ask(m) => memory(&m.console),
        Read::Nothing(line) => panic!("{line}"),
    }
}

const NOW: Now = Now { ms: 0, at_title: false, rewinding: false, stopped: false };

#[test]
fn a_clock_set_back() {
    let card = Card::default();
    let mut saves = game(&card);
    for n in 0..5 {
        CLOCK.store(1_000_000_000 - n as u64 * 100_000_000, Ordering::Relaxed);
        saves.autosave(move || moment(n), Reason::Timer, NOW);
        news(&mut saves);
    }
    drop(saves);
    let mut saves = game(&card);
    let kept: Vec<_> = saves.autos().iter().map(|s| s.place).collect::<Vec<_>>().into_iter().map(|p| console(&saves, p)).collect();
    assert_eq!(kept, [save(4), save(3), save(2)], "the last three, the newest first");
    // The Exit state was saved last, so it is the newest although its time is the earliest.
    CLOCK.store(5, Ordering::Relaxed);
    saves.save_exit(|| moment(9));
    news(&mut saves);
    assert_eq!(memory(&saves.exit_at_start(6).unwrap().unwrap().console), save(9));
    saves.keep_cartridge(&save(10));
    news(&mut saves);
    assert!(saves.exit_at_start(6).is_err(), "a save made after it is not lost by going back to it");
    CLOCK.store(1_000_000, Ordering::Relaxed);
}

#[test]
fn slots_and_undo() {
    let card = Card::default();
    card.put("save/game/state3.bin", b"OLDstate", 50);
    card.put("save/game/thumb3.png", b"picture", 50);
    let mut saves = game(&card);
    assert_eq!(saves.shown(Place::Slot(3)).unwrap().picture, b"picture");
    assert_eq!(console(&saves, Place::Slot(3)), b"state");
    assert_eq!(saves.gallery(0), [3, 0]);
    saves.save(3, || moment(1));
    saves.leave();
    assert_eq!(saves.news(0), [Say::Line("Saved to slot 3".into())]);
    assert_eq!(console(&saves, Place::Slot(3)), save(1));
    assert_eq!(saves.undo_save(), Ok("Save undone"));
    assert_eq!(console(&saves, Place::Slot(3)), b"state");
    assert_eq!(saves.undo_save(), Err("No save to undo"));
    // A full card is reported, the write is retried, and nothing is lost.
    card.0.lock().unwrap().room = Some(10);
    saves.save(3, || moment(2));
    assert!(!saves.leave());
    assert!(saves.news(0).contains(&Say::NotSaved));
    card.0.lock().unwrap().room = None;
    assert!(saves.leave());
    assert_eq!(console(&saves, Place::Slot(3)), save(2));
}

#[test]
fn a_state_saved_at_the_second_try() {
    let card = Card::default();
    let mut saves = game(&card);
    let theirs = Moment { copy: "OTHER-1".into(), ..moment(5) };
    let full = |full: bool| card.0.lock().unwrap().room = full.then_some(10);
    saves.loaded(Place::Slot(2), &theirs, moment(4));
    full(true);
    saves.save(3, || moment(1));
    assert_eq!(news(&mut saves), [Say::Line(NOT_SAVED.into()), Say::NotSaved]);
    assert_eq!(news(&mut saves), [Say::NotSaved]);
    assert!(saves.paused() && saves.writing());
    full(false);
    assert_eq!(news(&mut saves), [Say::Line("Saved to slot 3".into())]);
    assert!(!saves.paused() && !saves.writing());
    // It does not end the pause of a state that was loaded after it.
    full(true);
    saves.save(4, || moment(1));
    news(&mut saves);
    saves.loaded(Place::Slot(2), &theirs, moment(4));
    full(false);
    assert_eq!(news(&mut saves), [Say::Line("Saved to slot 4".into())]);
    assert!(saves.paused());
}

#[test]
fn a_write_that_cannot_succeed_is_not_tried_for_ever() {
    let card = Card::default();
    card.store().set("save/game/state0.bin", &save(1)).unwrap();
    let path = "save/game/state0.bin.kept1";
    let later = of_a_later_version(card.file(path).unwrap());
    card.put(path, &later, 1);
    let mut saves = game(&card);
    saves.save(0, || moment(1));
    // The program asks for news in every frame, so mostly before the player leaves.
    while saves.writing() {
        for say in saves.news(0) {
            assert!(matches!(say, Say::Line(line) if line.contains("newer version")), "it does not promise another try");
        }
    }
    assert!(!saves.leave(), "the player hears of it before leaving");
    assert!(saves.leave() && saves.news(0).is_empty());
    assert_eq!(card.file(path).unwrap(), later);

    // An autosave that cannot be read is left alone, and the next one goes to another place.
    card.store().set("save/game/auto0.bin", &save(1)).unwrap();
    card.0.lock().unwrap().unreadable = vec!["save/game/auto0.bin.kept1".into()];
    saves.autosave(|| moment(2), Reason::Timer, NOW);
    assert!(!saves.leave());
    assert!(saves.news(0).is_empty(), "another place is tried first");
    assert!(saves.leave());
    saves.autosave(|| moment(3), Reason::Timer, NOW);
    assert!(saves.leave());
    assert_eq!(console(&saves, Place::Auto(1)), save(3));
}

#[test]
fn a_state_just_written_is_not_read_back() {
    let card = Card::default();
    let mut saves = game(&card);
    saves.save(0, || moment(1));
    assert!(saves.leave());
    card.0.lock().unwrap().unreadable = vec!["save/game/state0.bin.kept1".into()];
    saves.news(0);
    let shown = saves.shown(Place::Slot(0)).unwrap();
    assert!(shown.picture == [1; 9] && !shown.other);
}

/// The other copy's own saves take both files of the cartridge's save.
#[test]
fn the_cartridges_save_from_before_another_copys_state() {
    let card = Card::default();
    let mut saves = game(&card);
    saves.keep_cartridge(&save(1));
    saves.leave();
    saves.loaded(Place::Slot(2), &Moment { copy: "OTHER-1".into(), ..moment(5) }, moment(4));
    for n in 7..9 {
        saves.keep_cartridge(&save(n));
        saves.leave();
    }
    let mut saves = game(&card);
    assert_eq!(saves.cartridge().unwrap().unwrap().bytes, save(8));
    let line = saves.place_earlier(begins_with).unwrap();
    assert!(line.ends_with("the game's own save in slot 11."), "{line}");
    assert_eq!(console(&saves, Place::Slot(11)), save(1));
}

#[test]
fn another_copy_of_the_game() {
    let card = Card::default();
    let mut saves = game(&card);
    saves.keep_cartridge(&save(1));
    saves.leave();
    let theirs = Moment { copy: "OTHER-1".into(), ..moment(5) };
    saves.notebook().keep_note("notes", vec![1]);
    card.put("save/game/state1.bin", b"", 0);
    assert!(matches!(saves.read(Place::Slot(1)), Err(Trouble::Damaged)));
    let said = saves.loaded(Place::Slot(2), &theirs, moment(4));
    assert_eq!(said, "Loaded slot 2. Autosave is off until you save a state.");
    saves.played(600_000, true);
    assert!(saves.paused() && !saves.auto_due(5, Reason::Timer, NOW));
    saves.keep_cartridge(&save(7));
    saves.leave();
    assert_eq!(card.file(&beside(KEY)).unwrap(), save(1));
    assert_eq!(memory(&saves.undo_load().unwrap().console), save(4));
    saves.leave();
    assert_eq!(game(&card).cartridge().unwrap().unwrap().bytes, save(1));
    // Memory a game has never written is not a save.
    saves.keep_cartridge(&[0xff; 200]);
    saves.leave();
    assert_eq!(game(&card).cartridge().unwrap().unwrap().bytes, save(1));
    saves.played(300_000, true);
    assert!(saves.auto_due(5, Reason::Timer, NOW));
    assert!(!saves.auto_due(5, Reason::Timer, Now { at_title: true, ..NOW }));
}

/// Imports these saves as the program does.
fn import(store: &mut Store, entries: &[(&str, Vec<u8>, u64)], replace: bool) -> Result<usize, Stopped> {
    let mut coming = Coming::begin(store)?;
    for (key, bytes, time) in entries {
        coming.add(store, key, bytes, *time)?;
    }
    coming.take_in(store, replace).map(|(count, _)| count)
}

/// Two games with a save each, and an import file with saves for them and for a third.
fn two_games() -> (Card, [(&'static str, Vec<u8>, u64); 4]) {
    let card = Card::default();
    let mut store = card.store().with_clock(|| 5);
    store.set("save/a/battery.bin", &save(1)).unwrap();
    store.set("save/b/battery.bin", &save(2)).unwrap();
    let file = [("save/a/battery.bin", save(7), 9), ("save/b/battery.bin", save(8), 8), ("save/c/state0.bin", save(9), 7), ("rom/x", save(9), 3)];
    (card, file)
}

fn three(store: &Store) -> [Option<Vec<u8>>; 3] {
    ["save/a/battery.bin", "save/b/battery.bin", "save/c/state0.bin"].map(|key| store.get(key).unwrap().map(|kept| kept.bytes))
}

#[test]
fn an_import_cut_short_changes_nothing() {
    let (before, file) = two_games();
    let (old, new) = ([Some(save(1)), Some(save(2)), None], [Some(save(7)), Some(save(8)), Some(save(9))]);
    let mut finished = 0;
    for cut in 0..70 {
        let card = before.copy();
        card.cut_after(Some(cut));
        let done = import(&mut card.store(), &file, false).is_ok();
        card.cut_after(None);
        let mut store = card.store();
        carry::recover(&mut store).unwrap();
        let now = three(&store);
        assert!(now == new || (!done && now == old), "cut after {cut} changes");
        finished += usize::from(done);
    }
    assert!(finished > 0 && finished < 70);
}

#[test]
fn an_import_that_cannot_be_taken_back_yet() {
    let (before, file) = two_games();
    let mut stuck = 0;
    for cut in 0..70 {
        let card = before.copy();
        let mut store = card.store();
        card.cut_after(Some(cut));
        let done = import(&mut store, &file, false);
        card.cut_after(None);
        if !matches!(done, Err(Stopped::HalfWay(_))) {
            assert!(!store.holds());
            continue;
        }
        stuck += 1;
        // The device can write again, but the games that are not restored stay blocked. Other games can be saved.
        assert!(matches!(store.set("save/a/battery.bin", &save(3)), Err(Trouble::Held)));
        assert!(matches!(store.get("companion/a/notes"), Err(Trouble::Held)));
        store.set("save/other/battery.bin", &save(4)).unwrap();
        // A save written by an instance that was not blocked: the next start leaves it alone.
        let played = card.copy();
        played.store().set("save/a/battery.bin", &save(3)).unwrap();
        let mut later = played.store();
        assert!(carry::recover(&mut later).unwrap());
        assert_eq!(three(&later), [Some(save(3)), Some(save(2)), None], "cut after {cut} changes");
        // Retried without a restart.
        assert!(carry::recover(&mut store).unwrap() && !store.holds());
        assert_eq!(three(&store), [Some(save(1)), Some(save(2)), None], "cut after {cut} changes");
        store.set("save/a/battery.bin", &save(3)).unwrap();
        assert!(!carry::recover(&mut store).unwrap());
        assert_eq!(three(&store)[0], Some(save(3)));
    }
    assert!(stuck > 3);
}

#[test]
fn an_import_never_goes_over_newer_play_unasked() {
    let card = Card::default();
    let mut store = card.store().with_clock(|| 1_000_000);
    let keys = ["save/game/battery.bin", "save/game/state0.bin", "save/game/state1.bin", "companion/game/notes"];
    let old = |n: u8| [b"OLD".to_vec(), save(n)].concat();
    let here = [save(1), old(2), old(3), save(4)];
    for (key, bytes) in keys.iter().zip(&here) {
        store.set(key, bytes).unwrap();
    }
    // In this order: older, newer, the same, and of unknown time.
    let file = [(keys[0], save(11), 900_000), (keys[1], old(12), 1_000_001), (keys[2], old(3), 1), (keys[3], save(14), 0)];
    let mut coming = Coming::begin(&mut store).unwrap();
    file.iter().for_each(|(key, bytes, time)| coming.add(&mut store, key, bytes, *time).unwrap());
    assert_eq!(coming.newer(), [keys[0], keys[3]]);
    let now = |store: &Store| keys.map(|key| store.get(key).unwrap().unwrap().bytes);
    assert_eq!(coming.take_in(&mut store, false).unwrap(), (1, vec![]));
    assert_eq!(now(&store), [save(1), old(12), old(3), save(4)]);
    assert!(carry::can_undo(&store));
    assert_eq!(carry::undo_import(&mut store).unwrap().back, 1);
    assert_eq!(now(&store), here);
    assert!(!carry::can_undo(&store));

    // A save that arrives while the player is being asked stays, whatever the answer, and is given back.
    let mut coming = Coming::begin(&mut store).unwrap();
    coming.add(&mut store, keys[0], &save(11), 900_000).unwrap();
    store.set(keys[0], &save(31)).unwrap();
    assert_eq!(coming.take_in(&mut store, true).unwrap(), (0, vec![keys[0].to_string()]));
    assert_eq!(now(&store)[0], save(31));
    // The file's own save, come another way meanwhile, is nothing to tell.
    let mut coming = Coming::begin(&mut store).unwrap();
    coming.add(&mut store, keys[0], &save(11), 900_000).unwrap();
    store.set(keys[0], &save(11)).unwrap();
    assert_eq!(coming.take_in(&mut store, true).unwrap(), (0, vec![]));
    store.set(keys[0], &save(1)).unwrap();

    // With the player's consent they are replaced. After more play the import is undone, and nothing is lost.
    assert_eq!(import(&mut store, &file, true).unwrap(), 3);
    assert_eq!(now(&store), [save(11), old(12), old(3), save(14)]);
    store.set(keys[0], &save(21)).unwrap();
    let undone = carry::undo_import(&mut store).unwrap();
    assert_eq!((undone.back, &undone.beside[..], undone.waiting.len()), (2, &[keys[0].to_string()][..], 0));
    assert_eq!(now(&store), [save(21), old(2), old(3), save(4)]);
    let line = game(&card).place_earlier(begins_with).unwrap();
    assert!(line.ends_with("the game's own save in slot 11."), "{line}");
    assert!(!card.names().iter().any(|name| name.starts_with("import/new/")));
}

#[test]
fn a_save_that_a_newer_one_replaced_is_not_waited_for() {
    let card = Card::default();
    let keeper = Arc::new(Keeper::new(card.store(), || {}));
    let mut saves = playing(keeper.clone());
    // The store is locked while the player saves three times.
    let busy = keeper.store();
    (1..=3).for_each(|n| saves.save(0, move || moment(n)));
    drop(busy);
    let said = news(&mut saves);
    assert!(said.contains(&Say::Line("Saved to slot 0".into())) && !said.contains(&Say::NotSaved), "{said:?}");
    assert!(!saves.writing());
    assert_eq!(console(&saves, Place::Slot(0)), save(3));
}

#[test]
fn a_backup_file() {
    let card = Card::default();
    let mut store = card.store();
    for n in 0..4u8 {
        store.set(&format!("save/game/state{n}.bin"), &save(n)[..n as usize]).unwrap();
    }
    // Neither of these keeps the others out of the backup.
    card.put("save/game/auto0.bin.kept1", b"damaged", 9);
    store.set("save/game/auto1.bin", b"nobody takes it").unwrap();
    let whole = |_: &str, bytes: &[u8]| bytes != b"nobody takes it";
    let mut settings = Settings::default();
    settings.set_raw("sfp.volume", Some("1"));
    let mut out = Vec::new();
    let written = carry::write_backup(&Keeper::new(store, || {}), &settings, "2026-01-31T00:00:00.000Z", &whole, &mut out).unwrap();
    assert_eq!((written.count, &written.left_out[..]), (4, &["save/game/auto0.bin", "save/game/auto1.bin"].map(String::from)[..]));
    let file: serde_json::Value = serde_json::from_slice(&out).unwrap();
    let data = |n: usize| file["files"][format!("save/game/state{n}.bin")]["data"].as_str().unwrap().to_string();
    assert_eq!((data(0), data(1), data(3)), (String::new(), "Hw==".into(), "XVxf".into()));
    assert_eq!(file["settings"]["sfp.volume"], "1");
}

/// A backup file on a slow device: during every write the game saves.
struct Slow<'a>(&'a Keeper, u8);

impl std::io::Write for Slow<'_> {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.1 += 1;
        self.0.keep(KEY, save(self.1), None);
        assert!(self.0.flush(Duration::from_secs(5)), "the save waits for the export");
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[test]
fn the_game_can_save_during_an_export() {
    let card = Card::default();
    let keeper = Keeper::new(card.store(), || {});
    keeper.store().set("save/game/state0.bin", &save(9)).unwrap();
    keeper.store().set("companion/game/notes", &save(8)).unwrap();
    let mut slow = Slow(&keeper, 0);
    let written = carry::write_backup(&keeper, &Settings::default(), "2026-01-31T00:00:00.000Z", &|_, _| true, &mut slow).unwrap();
    let last = slow.1;
    assert!(written.count >= 2 && written.left_out.is_empty() && !written.is_current(&keeper).unwrap());
    assert_eq!(keeper.get(KEY, None).unwrap().unwrap().bytes, save(last));
    let export = || carry::write_backup(&keeper, &Settings::default(), "2026-01-31T00:00:00.000Z", &|_, _| true, &mut Vec::new()).unwrap();
    let written = export();
    assert!(written.is_current(&keeper).unwrap());
    keeper.store().delete("companion/game/notes").unwrap();
    assert!(!written.is_current(&keeper).unwrap() && export().is_current(&keeper).unwrap());
}

const ALL: Reach = Reach::All(&|| false);

/// A device that syncs its saves through a folder. The times of its saves are unreliable.
struct Device {
    card: Card,
    keeper: Keeper,
    running: Running,
}

impl Device {
    fn new() -> Device {
        let card = Card::default();
        Device { keeper: Keeper::new(card.store().with_clock(clock), || {}), card, running: Running::default() }
    }

    fn sync(&self, folder: &Card) -> Synced {
        sync(&self.keeper, folder, ALL, None, &self.running).unwrap()
    }

    fn set(&self, n: u8, time: u64) {
        self.keeper.store().set_proved(KEY, &save(n), None, Some(time)).unwrap();
    }

    fn has(&self) -> Vec<u8> {
        self.keeper.get(KEY, None).unwrap().unwrap().bytes
    }

    fn aside(&self) -> Option<Vec<u8>> {
        self.card.file(&beside(KEY))
    }
}

#[test]
fn two_devices_and_a_folder() {
    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    a.set(1, 500);
    a.keeper.store().set("save/game/state0.bin", &moment(2).pack("0")).unwrap();
    assert_eq!((a.sync(&folder).sent, b.sync(&folder).taken), (2, 2));
    assert!(b.has() == save(1) && folder.file("save/game/state0.mdc").is_some() && folder.file("save/game/state0.bin").is_none());
    assert_eq!((a.sync(&folder), b.sync(&folder)), (Synced { played: Some("{}".into()), ..Synced::default() }, Synced { played: Some("{}".into()), ..Synced::default() }));
    // Played in turns: each save replaces the one before, although its time is earlier.
    b.set(3, 400);
    assert_eq!((b.sync(&folder).sent, a.sync(&folder).taken), (1, 1));
    a.set(4, 300);
    assert_eq!((a.sync(&folder).sent, b.sync(&folder).taken), (1, 1));
    assert!(a.has() == save(4) && b.has() == save(4) && a.aside().is_none() && b.aside().is_none());
    // The sync app restores an old file with a new time: no device takes it.
    folder.put(KEY, &save(3), 9_000_000);
    assert_eq!(b.sync(&folder), Synced { sent: 1, played: Some("{}".into()), ..Synced::default() });
    assert_eq!((folder.file(KEY).unwrap(), b.has()), (save(4), save(4)));
    // The player goes back to an earlier save, for example by an import: that counts as the newest, with its old time.
    a.set(3, 250);
    assert_eq!((a.sync(&folder).sent, b.sync(&folder).taken, b.has()), (1, 1, save(3)));
    // Both were played without a sync: the later save wins, and the other waits for a slot.
    a.set(5, 600);
    b.set(6, 700);
    a.sync(&folder);
    assert_eq!((b.sync(&folder).sent, b.has(), b.aside()), (1, save(6), Some(save(5))));
    assert_eq!((a.sync(&folder).taken, a.has(), a.aside()), (1, save(6), None));
    a.set(7, 900);
    b.set(8, 800);
    a.sync(&folder);
    assert_eq!((b.sync(&folder).taken, b.has()), (1, save(7)));
    assert!(b.card.names().iter().any(|name| name.starts_with("save/game/battery.bin.") && b.card.file(name) == Some(save(8))));
}

#[test]
fn the_newest_save_stays_the_newest_on_another_device() {
    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    // The three autosaves went round, so the last one is in the first place.
    let autos = [("save/game/auto1.bin", 100), ("save/game/auto2.bin", 200), ("save/game/auto0.bin", 300)];
    for (n, (key, time)) in autos.iter().enumerate() {
        a.keeper.store().set_proved(key, &moment(n as u8 + 1).pack("0"), None, Some(*time)).unwrap();
    }
    a.sync(&folder);
    assert_eq!(b.sync(&folder).taken, 3);
    for device in [&a, &b] {
        let number = |key: &str| device.keeper.get(key, None).unwrap().unwrap().number;
        let order = autos.map(|(key, _)| number(key));
        assert!(order.is_sorted(), "{order:?}");
    }
}

#[test]
fn another_save_with_the_same_checksum_does_not_hold_up_the_sync() {
    let (a, folder) = (Device::new(), Card::default());
    a.set(1, 500);
    a.sync(&folder);
    let mut other = save(1);
    // These changes leave a CRC-32 as it is.
    for (byte, change) in other.iter_mut().zip([0x41, 0x06, 0x71, 0xdb, 0x01]) {
        *byte ^= change;
    }
    assert_eq!(crc32fast::hash(&other), crc32fast::hash(&save(1)));
    folder.put(KEY, &other, 600);
    assert_eq!((a.sync(&folder).failed, a.has()), (1, save(1)));
}

#[test]
fn newer_play_under_the_old_name_is_offered() {
    let rom = save(1);
    let old = format!("save/rom-{:08x}", crc32fast::hash(&rom));
    let card = Card::default();
    let mut store = card.store();
    store.set_proved(KEY, &save(2), None, Some(1_000)).unwrap();
    store.set_proved(&format!("{old}/battery.bin"), &save(3), None, Some(2_000)).unwrap();
    store.set_proved(&format!("{old}/state0.bin"), &save(4), None, Some(500)).unwrap();
    assert_eq!(library::become_known(&mut store, &rom, "game").unwrap(), Moved::default());
    // The newer one waits beside; the older one was here before the game's own save.
    assert_eq!(store.get(&beside(KEY)).unwrap().unwrap().bytes, save(3));
    assert!(store.get(&beside("save/game/state0.bin")).unwrap().is_none());
    assert_eq!(store.get(KEY).unwrap().unwrap().bytes, save(2));
    // Offered once.
    store.put_by(&beside(KEY)).unwrap();
    library::become_known(&mut store, &rom, "game").unwrap();
    assert!(store.get(&beside(KEY)).unwrap().is_none());
    // The game is removed with its saves: nothing of it comes back, and nothing is lost for good.
    library::put_old_names_by(&mut store, "game").unwrap();
    for key in store.keys("save/game/").unwrap() {
        store.delete(&key).unwrap();
    }
    assert_eq!(library::become_known(&mut store, &rom, "game").unwrap(), Moved::default());
    assert!(store.keys("save/").unwrap().is_empty());
    assert!(card.names().iter().any(|name| name.starts_with(&format!("{old}/battery.bin")) && name.ends_with(".before")));
}

#[test]
fn a_save_removed_here_stays_removed() {
    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    let here = |a: &Device| a.keeper.get(KEY, None).unwrap().map(|kept| kept.bytes);
    a.set(1, 500);
    a.sync(&folder);
    shared_folder::removed(&a.keeper, "game").unwrap();
    a.keeper.store().delete(KEY).unwrap();
    for _ in 0..2 {
        assert_eq!((a.sync(&folder).taken, here(&a), folder.file(KEY)), (0, None, Some(save(1))));
    }
    // The other device still gets it, and what is played there comes here.
    assert_eq!((b.sync(&folder).taken, b.has()), (1, save(1)));
    b.set(2, 600);
    b.sync(&folder);
    assert_eq!((a.sync(&folder).taken, here(&a)), (1, Some(save(2))));
    // A save lost to damage is not a removed one.
    for put_aside in [false, true] {
        for end in [".kept1", ".kept2"] {
            a.card.put(&format!("{KEY}{end}"), b"damaged", 1);
        }
        if put_aside {
            a.keeper.store().put_aside(KEY, |_| true).unwrap();
            assert_eq!(here(&a), None);
        }
        assert_eq!((a.sync(&folder).taken, here(&a)), (1, Some(save(2))));
    }
}

#[test]
fn an_older_app_and_a_sync_app_in_the_folder() {
    let (a, folder) = (Device::new(), Card::default());
    folder.put("records.json", br#"{"psc.timePlayed":"{\"game\":90,\"other\":5}"}"#, 1);
    folder.put(KEY, &save(1), 700);
    folder.put("save/game/battery.sync-conflict-20260101-120000-ABCDEFG.bin", &save(9), 9_000);
    folder.put("save/game/state1.bin.tmp", &save(9), 9_000);
    let done = sync(&a.keeper, &folder, ALL, Some(r#"{"game":100}"#), &a.running).unwrap();
    assert_eq!((done.taken, done.played.as_deref()), (1, Some(r#"{"game":100.0,"other":5.0}"#)));
    assert_eq!((a.has(), a.keeper.store().keys("save/").unwrap()), (save(1), vec![KEY.to_string()]));
    // An older app keeps no record. What it put there since the last sync is taken, and ours is not lost.
    folder.put(KEY, &save(2), 800);
    assert_eq!((a.sync(&folder).taken, a.has()), (1, save(2)));
    folder.put(KEY, &save(3), 750);
    assert_eq!((a.sync(&folder).taken, a.has(), a.aside()), (1, save(3), Some(save(1))));
    assert!(a.card.names().iter().any(|name| a.card.file(name) == Some(save(2))));
    // Still being copied, then cut short for good.
    folder.put(KEY, &save(4)[..90], mdprogram::disk::now());
    assert_eq!((a.sync(&folder).failed, a.has(), folder.file(KEY)), (1, save(3), Some(save(4)[..90].to_vec())));
    folder.put(KEY, &save(4)[..90], 9_000);
    assert_eq!((a.sync(&folder).sent, a.has(), folder.file(KEY)), (1, save(3), Some(save(3))));
    folder.put(KEY, &[], 9_000);
    assert_eq!((a.sync(&folder).failed, a.has()), (1, save(3)));
    // The game being played keeps its save. The newer one is taken once the game is closed.
    folder.put(KEY, &save(5), 9_000);
    *a.running.lock().unwrap() = Some("game".into());
    let done = a.sync(&folder);
    assert!(done.waiting && done.taken == 0 && a.has() == save(3) && folder.file(KEY).unwrap() == save(5));
    *a.running.lock().unwrap() = None;
    assert_eq!((a.sync(&folder).taken, a.has()), (1, save(5)));
}

#[test]
fn a_folder_that_goes_away_in_the_middle() {
    // The other device's save is older or newer than ours. Either side fails after each possible number of changes.
    for (time, stays) in [(100, 2), (900, 1)] {
        for (cut, ours) in (0..12).flat_map(|cut| [(cut, true), (cut, false)]) {
            let (a, folder) = (Device::new(), Card::default());
            folder.put(KEY, &save(1), time);
            a.set(2, 500);
            let card = if ours { &a.card } else { &folder };
            card.cut_after(Some(cut));
            let _ = sync(&a.keeper, &folder, ALL, None, &a.running);
            card.cut_after(None);
            assert!([save(1), save(2)].contains(&a.has()) && [save(1), save(2)].contains(&folder.file(KEY).unwrap()), "cut after {cut}");
            a.sync(&folder);
            assert_eq!((a.has(), folder.file(KEY).unwrap()), (save(stays), save(stays)), "cut after {cut}");
            let other = save(3 - stays);
            assert!(a.card.names().iter().any(|name| a.card.file(name).is_some_and(|file| file.ends_with(&other))), "cut after {cut}");
        }
    }
}

#[test]
fn a_cartridge_that_becomes_known() {
    let rom = save(1);
    let old = format!("rom-{:08x}", crc32fast::hash(&rom));
    let start = Card::default();
    start.store().set(&format!("save/{old}/battery.bin"), &save(2)).unwrap();
    start.store().set(&format!("save/{old}/state0.bin"), &save(3)).unwrap();
    for cut in 0..8 {
        let card = start.copy();
        card.cut_after(Some(cut));
        let _ = library::become_known(&mut card.store(), &rom, "game");
        card.cut_after(None);
        let mut store = card.store();
        assert!(!library::become_known(&mut store, &rom, "game").unwrap().unread);
        for (name, n) in [("battery.bin", 2), ("state0.bin", 3)] {
            assert_eq!(store.get(&format!("save/game/{name}")).unwrap().unwrap().bytes, save(n));
            assert_eq!(store.get(&format!("save/{old}/{name}")).unwrap().unwrap().bytes, save(n));
        }
        store.set(KEY, &save(9)).unwrap();
        assert_eq!(library::become_known(&mut store, &rom, "game").unwrap(), Moved::default());
        assert_eq!(store.get(KEY).unwrap().unwrap().bytes, save(9));
    }
    // A damaged autosave does not hold back the others, and is told of once.
    start.put(&format!("save/{old}/auto0.bin.kept1"), b"damaged", 1);
    let mut store = start.store();
    assert_eq!(library::become_known(&mut store, &rom, "game").unwrap(), Moved { any: true, unread: true });
    assert_eq!(store.get(KEY).unwrap().unwrap().bytes, save(2));
    assert_eq!(library::become_known(&mut store, &rom, "game").unwrap(), Moved::default());
}

#[test]
fn a_real_folder() {
    let root = std::path::Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("saves-{}-{}", std::process::id(), mdprogram::disk::now()));
    let folder = Folder::new(&root);
    assert!(folder.read("save/a").unwrap().is_none() && folder.list("save").unwrap().is_empty());
    let mut store = mdprogram::store::Store::new(Box::new(Folder::new(&root)), Box::new(Folder::new(&root)));
    for n in 0..4 {
        store.set(KEY, &save(n)).unwrap();
    }
    assert_eq!(store.get(KEY).unwrap().unwrap().bytes, save(3));
    assert_eq!(folder.list("").unwrap(), [format!("{KEY}.kept1"), format!("{KEY}.kept2")]);
    assert!(folder.write("../out", &[1]).is_err() && folder.read("C:/x").is_err());
    let keeper = Keeper::new(store, || {});
    keeper.keep(KEY, save(8), None);
    assert!(keeper.flush(Duration::from_secs(5)));
}

#[test]
fn an_old_save_comes_over() {
    let card = Card::default();
    let mut store = card.store();
    assert_eq!(store.bring(KEY, &[], Some(7)).unwrap(), Brought::Same);
    assert!(card.names().is_empty() && store.get(KEY).unwrap().is_none(), "an empty file is not laid down");
    // The power is cut after each possible number of changes, and the next start completes the work.
    for cut in 0..4 {
        let card = Card::default();
        card.cut_after(Some(cut));
        let _ = card.store().bring(KEY, &save(1), Some(7));
        card.cut_after(None);
        let mut store = card.store();
        assert!(store.get(KEY).unwrap().is_none_or(|kept| kept.bytes == save(1)));
        store.bring(KEY, &save(1), Some(7)).unwrap();
        let kept = store.get(KEY).unwrap().unwrap();
        assert_eq!((kept.bytes, kept.time, kept.number), (save(1), 7, None));
    }
    // A damaged file does not count as a newer save, and the damage is reported.
    card.put("save/game/battery.bin.kept1", b"damaged", 9);
    assert_eq!(store.bring(KEY, &save(1), Some(7)).unwrap(), Brought::Laid);
    let kept = store.get(KEY).unwrap().unwrap();
    assert!(kept.bytes == save(1) && kept.earlier);
    // After more play nothing older replaces the save, and the same data is not brought twice.
    store.set(KEY, &save(2)).unwrap();
    assert_eq!(store.bring(KEY, &save(1), Some(7)).unwrap(), Brought::Same);
    assert_eq!(store.bring(KEY, &save(3), Some(7)).unwrap(), Brought::Taken);
    assert_eq!(store.get(KEY).unwrap().unwrap().bytes, save(2));
}

#[test]
fn older_saves_go_to_free_slots() {
    let card = Card::default();
    let mut store = card.store();
    let old = |n: u8| [b"OLD".to_vec(), save(n)].concat();
    for (name, bytes) in [("battery.bin", save(1)), ("state3.bin", old(3)), ("thumb3.png", save(4)), ("auto0.bin", old(5)), ("exit.bin", old(6))] {
        store.bring(&beside(&format!("save/game/{name}")), &bytes, Some(7)).unwrap();
    }
    store.set("save/game/state11.bin", &old(7)).unwrap();
    store.set("save/game/state3.bin", &old(8)).unwrap();
    // Only three slots are free.
    for n in (0..8).filter(|n| *n != 3) {
        store.set(&format!("save/game/state{n}.bin"), &old(20 + n)).unwrap();
    }
    let line = game(&card).place_earlier(begins_with).unwrap();
    assert!(line.ends_with("the game's own save in slot 10, slot 3 in slot 9, an autosave in slot 8."), "{line}");
    let saves = game(&card);
    let Read::Ready(moment) = saves.read(Place::Slot(10)).unwrap() else { panic!("no state") };
    assert_eq!(mdstate::part(&moment.console, 0).unwrap().0.values, save(1));
    assert_eq!(store.get("save/game/state9.bin").unwrap().unwrap().bytes, old(3));
    assert_eq!(saves.shown(Place::Slot(9)).map(|s| (s.time, s.picture.clone())), Some((7, save(4))));
    assert_eq!(store.get("save/game/state3.bin").unwrap().unwrap().bytes, old(8));
    // Each is placed once. The Exit state still waits, under a key that is exported with the others.
    assert!(saves.place_earlier(begins_with).is_none());
    assert_eq!(store.keys("save/game/earlier/").unwrap(), ["save/game/earlier/exit.bin"]);
    assert_eq!(store.bring(&beside(KEY), &save(1), Some(7)).unwrap(), Brought::Same);
}

#[test]
fn a_player_goes_back_on_either_device() {
    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    for (n, on) in [(1, &a), (2, &b)] {
        on.set(n, n as u64 * 100);
        a.sync(&folder);
        b.sync(&folder);
        a.sync(&folder);
    }
    for (n, here, there) in [(1, &a, &b), (2, &b, &a), (1, &b, &a), (2, &b, &a)] {
        here.set(n, n as u64 * 100);
        assert_eq!((here.sync(&folder).sent, there.sync(&folder).taken, here.sync(&folder).taken), (1, 1, 0), "back to {n}");
        assert!(here.has() == save(n) && there.has() == save(n) && here.aside().is_none() && there.aside().is_none());
    }
    // The newest file of one device is damaged, and it reads the one before: the player did not go back to that.
    let path = [".kept1", ".kept2"].map(|end| format!("{KEY}{end}")).into_iter().max_by_key(|path| a.card.file(path).map(|file| file[6..14].to_vec()));
    a.card.put(&path.unwrap(), b"damaged", 1);
    assert_eq!((a.has(), a.sync(&folder).taken, a.has(), folder.file(KEY).unwrap()), (save(1), 1, save(2), save(2)));
}

#[test]
fn a_device_that_was_away_for_long() {
    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    a.set(1, 9_000);
    a.sync(&folder);
    b.sync(&folder);
    // Its clock is behind, and it saves more often than its record is long.
    for n in 2..30 {
        b.set(n, n as u64);
        b.sync(&folder);
    }
    assert_eq!((a.sync(&folder).taken, a.has(), a.aside()), (1, save(29), Some(save(1))));
    assert_eq!((b.sync(&folder).taken, b.has()), (0, save(29)));

    // The state an older version left in the folder stays the older one.
    let (a, folder) = (Device::new(), Card::default());
    folder.put("save/game/state0.bin", &save(1), 9_000);
    a.sync(&folder);
    let state = || a.keeper.get("save/game/state0.bin", None).unwrap().unwrap().bytes;
    for n in 2..30 {
        a.keeper.store().set_proved("save/game/state0.bin", &moment(n).pack("0"), None, Some(n as u64)).unwrap();
        a.sync(&folder);
        assert_eq!((state(), folder.file("save/game/state0.mdc").unwrap()), (moment(n).pack("0"), moment(n).pack("0")));
    }
}

#[test]
fn a_game_added_again_gets_its_saves_from_the_folder() {
    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    a.set(1, 500);
    a.sync(&folder);
    b.sync(&folder);
    let remove = || {
        shared_folder::removed(&a.keeper, "game").unwrap();
        a.keeper.store().delete(KEY).unwrap();
        a.sync(&folder);
    };
    remove();
    // The game is played again without the sync that brings the save: the new one does not count as following it.
    a.set(2, 600);
    a.sync(&folder);
    assert_eq!((a.has(), a.aside(), b.sync(&folder).taken, b.has()), (save(2), Some(save(1)), 1, save(2)));
    remove();
    shared_folder::returned(&a.keeper, "game").unwrap();
    assert_eq!((a.sync(&folder).taken, a.has()), (1, save(2)));
}

/// The sync app delivers a save before the record of the device it comes from.
#[test]
fn a_save_that_comes_before_its_record() {
    let records = |folder: &Card| folder.names().into_iter().filter(|name| name.starts_with("devices/")).collect::<Vec<_>>();
    // Played on in turns, and on a device whose clock is behind.
    for time in [900, 100] {
        let (a, b, folder) = (Device::new(), Device::new(), Card::default());
        a.set(1, 500);
        a.sync(&folder);
        b.sync(&folder);
        let before: Vec<_> = records(&folder).into_iter().map(|name| (folder.file(&name).unwrap(), name)).collect();
        b.set(2, time);
        b.sync(&folder);
        let after: Vec<_> = records(&folder).into_iter().map(|name| (folder.file(&name).unwrap(), name)).collect();
        before.iter().for_each(|(bytes, name)| folder.put(name, bytes, 1));
        assert_eq!((a.sync(&folder).taken, a.has(), a.aside()), (1, save(2), Some(save(1))), "{time}");
        let own = records(&folder).into_iter().find(|name| before.iter().any(|(bytes, of)| of == name && folder.file(name).as_ref() != Some(bytes))).unwrap();
        after.iter().filter(|(_, name)| *name != own).for_each(|(bytes, name)| folder.put(name, bytes, 1));
        assert_eq!((b.sync(&folder).taken, a.sync(&folder).taken, b.has(), a.has()), (0, 0, save(2), save(2)), "{time}");
    }
    // Both were played on, and the app chose the file of the other.
    let (a, folder) = (Device::new(), Card::default());
    a.set(1, 500);
    a.sync(&folder);
    a.set(2, 600);
    a.sync(&folder);
    folder.put(KEY, &save(3), 700);
    assert_eq!((a.sync(&folder).taken, a.has(), a.aside()), (1, save(3), Some(save(2))));
}

#[test]
fn going_back_where_the_devices_know_different_things() {
    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    let both = |n: u8| {
        a.set(n, n as u64 * 100);
        a.sync(&folder);
        b.sync(&folder);
    };
    both(1);
    both(2);
    // One goes back and forth while the other is off. Then the other goes back.
    for n in [1, 2] {
        a.set(n, n as u64 * 100);
        a.sync(&folder);
    }
    b.sync(&folder);
    b.set(1, 100);
    assert_eq!((b.sync(&folder).sent, b.has(), a.sync(&folder).taken, a.has()), (1, save(1), 1, save(1)));
    both(2);
    // One goes back, and the other plays on without knowing: what was chosen there waits in a slot.
    a.set(1, 100);
    a.sync(&folder);
    b.set(3, 300);
    assert_eq!((b.sync(&folder).sent, b.has(), b.aside(), a.sync(&folder).taken, a.has()), (1, save(3), Some(save(1)), 1, save(3)));
}

/// What a sync app leaves after two devices used their own copies of the folder: all records, and `last` as the save.
fn joined(one: &Card, other: &Card, last: u8) -> Card {
    let both = one.copy();
    for name in other.names().iter().filter(|name| name.starts_with("devices/")) {
        both.put(name, &other.file(name).unwrap(), 1);
    }
    both.put(KEY, &save(last), 9_000);
    both
}

#[test]
fn going_back_while_the_other_plays_on_keeps_what_was_chosen() {
    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    for n in [1, 2] {
        a.set(n, n as u64 * 100);
        a.sync(&folder);
        b.sync(&folder);
    }
    let (at_a, at_b) = (folder.copy(), folder.copy());
    a.set(1, 100);
    a.sync(&at_a);
    b.set(3, 300);
    b.sync(&at_b);
    let folder = joined(&at_a, &at_b, 3);
    b.sync(&folder);
    assert_eq!((a.sync(&folder).taken, a.has(), a.aside()), (1, save(3), Some(save(1))));
}

#[test]
fn going_back_after_both_went_back_and_forth() {
    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    for n in [1, 2, 3] {
        a.set(n, n as u64 * 100);
        a.sync(&folder);
        b.sync(&folder);
    }
    let (at_a, at_b) = (folder.copy(), folder.copy());
    for (device, folder, to) in [(&a, &at_a, 1), (&b, &at_b, 2)] {
        for n in [to, 3] {
            device.set(n, n as u64 * 100);
            device.sync(folder);
        }
    }
    let folder = joined(&at_a, &at_b, 3);
    a.sync(&folder);
    b.set(1, 100);
    assert_eq!((b.sync(&folder).sent, b.has(), a.sync(&folder).taken, a.has()), (1, save(1), 1, save(1)));
}

#[test]
fn a_damaged_save_on_a_fast_clock_does_not_replace_newer_play() {
    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    a.set(1, 9_000);
    a.set(2, 9_001);
    a.sync(&folder);
    b.sync(&folder);
    for n in 3..23 {
        b.set(n, n as u64);
        b.sync(&folder);
    }
    for name in a.card.names().iter().filter(|name| a.card.file(name).unwrap().ends_with(&save(2))) {
        a.card.put(name, b"damaged", 1);
    }
    assert_eq!((a.sync(&folder).taken, a.has(), b.sync(&folder).taken, b.has()), (1, save(22), 0, save(22)));
}

#[test]
fn a_sync_cut_short_anywhere_does_not_undo_going_back() {
    for changes in 0..14 {
        let (a, b, folder) = (Device::new(), Device::new(), Card::default());
        a.set(1, 100);
        a.sync(&folder);
        b.sync(&folder);
        a.set(2, 200);
        a.card.cut_after(Some(changes));
        let _ = sync(&a.keeper, &folder, ALL, None, &a.running);
        a.card.cut_after(None);
        // The program starts again.
        let a = Device { keeper: Keeper::new(a.card.store().with_clock(clock), || {}), card: a.card.clone(), running: Running::default() };
        b.sync(&folder);
        if b.has() == save(2) {
            b.set(1, 100);
            b.sync(&folder);
            a.sync(&folder);
            assert_eq!((a.has(), folder.file(KEY).unwrap()), (save(1), save(1)), "after {changes} changes");
        }
    }
}

/// The other way round: this device is taking the other's save when the program ends.
#[test]
fn a_take_cut_short_anywhere_does_not_undo_going_back() {
    for changes in 0..16 {
        let (a, b, folder) = (Device::new(), Device::new(), Card::default());
        a.set(1, 100);
        a.sync(&folder);
        b.sync(&folder);
        b.set(2, 200);
        b.sync(&folder);
        a.card.cut_after(Some(changes));
        let _ = sync(&a.keeper, &folder, ALL, None, &a.running);
        a.card.cut_after(None);
        let a = Device { keeper: Keeper::new(a.card.store().with_clock(clock), || {}), card: a.card.clone(), running: Running::default() };
        b.set(1, 100);
        b.sync(&folder);
        a.sync(&folder);
        b.sync(&folder);
        assert_eq!((a.has(), b.has(), folder.file(KEY).unwrap()), (save(1), save(1), save(1)), "after {changes} changes");
    }
}

#[test]
fn a_game_that_starts_does_not_wait_for_the_others() {
    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    let other = "save/other/battery.bin";
    let has = |d: &Device, key: &str| d.keeper.get(key, None).unwrap().map(|kept| kept.bytes);
    a.set(1, 100);
    a.keeper.store().set(other, &save(4)).unwrap();
    a.sync(&folder);
    b.sync(&folder);
    a.set(2, 50);
    a.keeper.store().set(other, &save(5)).unwrap();
    a.sync(&folder);
    // The sync of all saves makes way at each place where it can, and then only the one game is synced.
    for steps in 0..6 {
        let left = AtomicU32::new(steps);
        let stop = || left.fetch_update(SeqCst, SeqCst, |n| n.checked_sub(1)).is_err();
        let done = sync(&b.keeper, &folder, Reach::All(&stop), Some("{}"), &b.running).unwrap();
        // Twice for each of the two saves it asks whether to go on.
        assert_eq!((done.cut, done.failed), (steps < 4, 0), "{steps}");
        assert_eq!(done.played.is_none(), done.cut);
        let before = has(&b, other);
        sync(&b.keeper, &folder, Reach::Game(&["game", "rom-1"]), None, &b.running).unwrap();
        assert_eq!((b.has(), has(&b, other)), (save(2), before));
    }
    // One from the time when the game was not known yet comes with it.
    a.keeper.store().set("save/rom-1/battery.bin", &save(6)).unwrap();
    a.sync(&folder);
    sync(&b.keeper, &folder, Reach::Game(&["game", "rom-1"]), None, &b.running).unwrap();
    assert_eq!(has(&b, "save/rom-1/battery.bin"), Some(save(6)));
    // A save made in the game goes the other way, and nothing older comes back with the rest.
    b.set(3, 20);
    assert_eq!(sync(&b.keeper, &folder, Reach::Game(&["game", "rom-1"]), None, &b.running).unwrap(), Synced { sent: 1, ..Synced::default() });
    b.sync(&folder);
    a.sync(&folder);
    assert_eq!((a.has(), b.has(), has(&a, other), has(&b, other)), (save(3), save(3), Some(save(5)), Some(save(5))));
}

#[test]
fn a_read_error_does_not_erase_an_interrupted_take() {
    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    a.set(1, 100);
    a.sync(&folder);
    b.sync(&folder);
    b.set(2, 200);
    b.sync(&folder);
    // The save was written, but the final record was not.
    a.card.cut_after(Some(5));
    assert!(sync(&a.keeper, &folder, ALL, None, &a.running).is_err());
    a.card.cut_after(None);
    assert_eq!(a.has(), save(2));
    a.card.0.lock().unwrap().unreadable.push(KEY.into());
    let _ = sync(&a.keeper, &folder, ALL, None, &a.running);
    a.card.0.lock().unwrap().unreadable.clear();
    b.set(1, 100);
    b.sync(&folder);
    a.sync(&folder);
    b.sync(&folder);
    assert_eq!((a.has(), b.has()), (save(1), save(1)));
}

#[test]
fn a_restored_file_can_have_its_original_time_after_an_interrupted_take() {
    let folder = Folder::new(std::path::Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("restored-{}", std::process::id())));
    let (a, b) = (Device::new(), Device::new());
    let share = |d: &Device| sync(&d.keeper, &folder, ALL, None, &d.running);
    b.set(1, 100);
    share(&b).unwrap();
    share(&a).unwrap();
    b.set(2, 200);
    share(&b).unwrap();
    a.card.cut_after(Some(5));
    assert!(share(&a).is_err());
    a.card.cut_after(None);
    assert_eq!(a.has(), save(2));
    b.set(1, 100);
    share(&b).unwrap();
    assert_eq!(share(&a).unwrap().taken, 1);
    assert_eq!(a.has(), save(1));
}

#[test]
fn closing_a_game_while_the_folder_is_read_keeps_its_last_save() {
    use mdprogram::disk::File;
    use std::io;

    struct Slow<'a>(&'a Card, &'a Device);
    impl Disk for Slow<'_> {
        fn read(&self, path: &str) -> io::Result<Option<File>> {
            if path == KEY {
                self.1.set(3, 300);
                *self.1.running.lock().unwrap() = None;
            }
            self.0.read(path)
        }
        fn list(&self, path: &str) -> io::Result<Vec<String>> { self.0.list(path) }
        fn write_dated(&self, path: &str, bytes: &[u8], time: Option<u64>) -> io::Result<()> { self.0.write_dated(path, bytes, time) }
        fn rename(&self, from: &str, to: &str) -> io::Result<()> { self.0.rename(from, to) }
        fn remove(&self, path: &str) -> io::Result<()> { self.0.remove(path) }
    }

    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    a.set(1, 100);
    a.sync(&folder);
    b.sync(&folder);
    b.set(2, 200);
    b.sync(&folder);
    *a.running.lock().unwrap() = Some("game".into());
    let done = sync(&a.keeper, &Slow(&folder, &a), ALL, None, &a.running).unwrap();
    assert_eq!(a.has(), save(3));
    assert!(done.waiting && done.taken == 0);
    a.sync(&folder);
    assert_eq!((a.has(), folder.file(KEY), a.aside()), (save(3), Some(save(3)), Some(save(2))));
}

#[test]
fn a_save_the_folder_did_not_take_is_not_older_than_what_is_there() {
    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    a.set(1, 100);
    a.sync(&folder);
    b.sync(&folder);
    a.set(2, 9000);
    folder.cut_after(Some(0));
    let _ = sync(&a.keeper, &folder, ALL, None, &a.running);
    folder.cut_after(None);
    b.set(3, 200);
    b.sync(&folder);
    a.sync(&folder);
    assert_eq!((a.has(), folder.file(KEY).unwrap(), a.aside()), (save(2), save(2), Some(save(3))));
}

#[test]
fn a_folder_is_known_by_its_place() {
    let (a, b, old, new) = (Device::new(), Device::new(), Card::default(), Card::default());
    b.set(1, 100);
    b.sync(&old);
    shared_folder::at(&a.keeper, "old").unwrap();
    a.sync(&old);
    for n in 2..22 {
        shared_folder::at(&a.keeper, "new").unwrap();
        a.set(n, 50);
        a.sync(&new);
    }
    shared_folder::at(&a.keeper, "old").unwrap();
    a.sync(&old);
    // Neither is lost: which one is newer cannot be told any more.
    assert!(a.has() == save(21) || a.aside() == Some(save(21)));
    let device = new.names().into_iter().find(|name| name.starts_with("devices/")).unwrap();
    assert!(!String::from_utf8(new.file(&device).unwrap()).unwrap().contains("folder"));
}

#[test]
fn a_folder_used_before() {
    let (a, b, old, new) = (Device::new(), Device::new(), Card::default(), Card::default());
    b.set(1, 100);
    b.sync(&old);
    a.sync(&old);
    shared_folder::change_folder(&a.keeper).unwrap();
    for n in 2..22 {
        a.set(n, n as u64 * 100);
        a.sync(&new);
    }
    shared_folder::change_folder(&a.keeper).unwrap();
    assert_eq!((a.sync(&old).sent, a.has(), b.sync(&old).taken, b.has()), (1, save(21), 1, save(21)));
    // A damaged record blocks nothing.
    for end in [".kept1", ".kept2"] {
        a.card.put(&format!("{}{end}", shared_folder::SEEN), b"damaged", 1);
    }
    shared_folder::forget(&a.keeper, KEY).unwrap();
    a.sync(&old);
    assert_eq!(a.has(), save(21));
}

#[test]
fn a_record_that_cannot_be_read_stops_the_sync() {
    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    a.set(1, 100);
    a.sync(&folder);
    b.sync(&folder);
    b.set(2, 50);
    let theirs = folder.names().into_iter().find(|name| name.starts_with("devices/")).unwrap();
    b.card.0.lock().unwrap().unreadable = [".kept1", ".kept2"].map(|end| format!("{}{end}", shared_folder::SEEN)).into();
    assert!(sync(&b.keeper, &folder, ALL, None, &b.running).is_err());
    b.card.0.lock().unwrap().unreadable.clear();
    folder.0.lock().unwrap().unreadable = vec![theirs];
    // The first name may be this device's own record, which is not needed.
    let _ = sync(&b.keeper, &folder, ALL, None, &b.running);
    folder.0.lock().unwrap().unreadable.clear();
    assert_eq!(b.has(), save(2));
    b.sync(&folder);
    assert_eq!((a.sync(&folder).taken, a.has(), folder.file(KEY).unwrap()), (1, save(2), save(2)));
}

#[test]
fn an_undo_takes_a_save_that_still_waits() {
    let card = Card::default();
    let mut saves = game(&card);
    for n in 1..=2 {
        saves.save(0, move || moment(n));
        news(&mut saves);
    }
    card.0.lock().unwrap().room = Some(10);
    saves.save(0, || moment(3));
    assert!(news(&mut saves).contains(&Say::NotSaved));
    assert_eq!(saves.undo_save(), Ok("Save undone"));
    card.0.lock().unwrap().room = None;
    assert!(saves.leave() && saves.news(0).is_empty() && !saves.writing());
    assert_eq!(console(&saves, Place::Slot(0)), save(2));
    // One for another slot is taken back before the last save that was written.
    card.0.lock().unwrap().room = Some(10);
    saves.save(1, || moment(4));
    news(&mut saves);
    assert_eq!(saves.undo_save(), Ok("Save undone"));
    card.0.lock().unwrap().room = None;
    assert!(saves.leave() && saves.shown(Place::Slot(1)).is_none());
    assert_eq!(console(&saves, Place::Slot(0)), save(2));
    assert_eq!(saves.undo_save(), Ok("Save undone"));
    assert_eq!(console(&saves, Place::Slot(0)), save(1));
}

#[test]
fn older_saves_with_a_time_in_the_future() {
    let card = Card::default();
    let later = mdprogram::disk::now() + 365 * 86_400_000;
    for name in ["auto0.bin", "auto1.bin", "auto2.bin", "exit.bin"] {
        card.put(&format!("save/game/{name}"), b"OLDstate", later);
    }
    let mut saves = game(&card);
    for n in 1..=3 {
        saves.autosave(move || moment(n), Reason::Timer, NOW);
        news(&mut saves);
        assert_eq!(console(&saves, saves.autos()[0].place), save(n), "the last one is the newest");
    }
    let kept: Vec<_> = saves.autos().iter().map(|s| s.place).collect();
    assert_eq!(kept.into_iter().map(|p| console(&saves, p)).collect::<Vec<_>>(), [save(3), save(2), save(1)]);
    assert!(saves.exit_at_start(mdprogram::disk::now()).is_err());
}

/// It would run a program that is not there, so it is not even offered.
#[test]
fn a_state_of_another_disc_is_refused() {
    let card = Card::default();
    for (slot, copy) in ["THIS-1", "OTHER", ""].into_iter().enumerate() {
        let state = Moment { copy: copy.into(), ..moment(1) }.pack("0");
        card.store().set(&format!("save/game/state{}.bin", slot + 1), &state).unwrap();
    }
    let read = |disc, slot| of(Arc::new(Keeper::new(card.store().with_clock(clock), || {})), disc).read(Place::Slot(slot)).unwrap();
    let refused = Read::Nothing("This state belongs to another disc or BIOS.".into());
    assert!(matches!(read(true, 1), Read::Ready(_)) && read(true, 2) == refused && read(true, 3) == refused);
    assert!(matches!(read(false, 2), Read::Ask(_)) && matches!(read(false, 3), Read::Ready(_)));
}

/// The save of an edition with 32 KB of memory, where the shared name holds one of 512 bytes.
const LARGE: &str = "save/game/battery-32768.bin";
/// The same for an edition with 512 bytes, where the shared name holds a longer one.
const SMALL: &str = "save/game/battery-512.bin";

fn sized(n: u8, size: usize) -> Vec<u8> {
    (0..size).map(|i| n.wrapping_mul(31) ^ i as u8).collect()
}

/// Starts an edition with this much memory; returns the save it gets.
fn edition(card: &Card, size: usize) -> (Saves, Option<Vec<u8>>) {
    let mut saves = game(card);
    let kept = saves.cartridge_of(size).unwrap().map(|kept| kept.bytes);
    (saves, kept)
}

/// Starts an edition as the app does; returns the save it gets and the line about earlier ones.
fn starts(card: &Card, size: usize) -> (Option<Vec<u8>>, Option<String>) {
    let (saves, kept) = edition(card, size);
    let line = saves.place_earlier(|memory| begins_with(memory).filter(|_| memory.len() == size));
    (kept, line)
}

/// Starts an edition and saves in it; returns the save it got.
fn plays(on: &Device, size: usize, n: u8, time: u64) -> Option<Vec<u8>> {
    let kept = starts(&on.card, size).0;
    put(on, &edition(&on.card, size).0.cartridge_key(), sized(n, size), time);
    kept
}

fn put(on: &Device, key: &str, bytes: Vec<u8>, time: u64) {
    on.keeper.store().set_proved(key, &bytes, None, Some(time)).unwrap();
}

#[test]
fn two_editions_with_memory_of_different_sizes() {
    let card = Card::default();
    let play = |size: usize, n: u8| {
        let (mut saves, kept) = edition(&card, size);
        saves.keep_cartridge(&sized(n, size));
        assert!(saves.leave());
        kept
    };
    let first = format!("{KEY}.kept1");
    assert_eq!(play(512, 1), None);
    let before = card.file(&first);
    assert_eq!(play(32768, 2), None);
    assert_eq!(card.file(&first), before);
    assert_eq!(play(512, 3), Some(sized(1, 512)));
    assert_eq!(play(32768, 4), Some(sized(2, 32768)));
    // Another edition with the same size goes on with the same save.
    assert_eq!(play(512, 5), Some(sized(3, 512)));
    let names = [LARGE, KEY].map(|key| [".kept1", ".kept2"].map(|end| format!("{key}{end}"))).concat();
    assert_eq!(card.names(), names);

    // A damaged save of the one is put aside without a change to the other's.
    let shared = card.store().get(KEY).unwrap();
    names[..2].iter().for_each(|name| card.put(name, b"damaged", 1));
    let mut saves = game(&card);
    assert!(matches!(saves.cartridge_of(32768), Err(Trouble::Damaged)));
    assert!(saves.put_cartridge_aside(32768).unwrap().is_none());
    assert_eq!(card.store().get(KEY).unwrap(), shared);
}

/// An older version put the other edition's longer save over this one, which is still in the second file.
#[test]
fn a_save_under_another_editions_is_found() {
    let card = Card::default();
    let mut store = card.store();
    store.set(KEY, &sized(1, 512)).unwrap();
    store.set(KEY, &sized(2, 32768)).unwrap();
    assert_eq!(edition(&card, 512).1, Some(sized(1, 512)));
    assert_eq!(edition(&card, 32768).1, Some(sized(2, 32768)));
    for n in 3..5 {
        store.set(KEY, &sized(n, 32768)).unwrap();
    }
    assert_eq!(edition(&card, 512).1, Some(sized(1, 512)));
    // The same where this one is the plain file of an older version.
    let card = Card::default();
    card.put(KEY, &sized(1, 512), 1);
    card.store().set(KEY, &sized(2, 32768)).unwrap();
    assert_eq!(edition(&card, 512).1, Some(sized(1, 512)));
    assert_eq!(card.file(KEY), Some(sized(1, 512)));
}

#[test]
fn a_plain_save_cut_short_is_still_asked_about() {
    let card = Card::default();
    card.put(KEY, &sized(1, 32768)[..5000], 1);
    for size in [512, 32768] {
        // It does not fit any edition, so the game does not start with it, and nothing is written.
        assert_eq!(edition(&card, size).1.unwrap().len(), 5000);
    }
    assert_eq!(card.names(), [KEY]);
    // Under it lies the whole save of another edition: that one stays when the player starts anew.
    let card = Card::default();
    card.store().set(KEY, &sized(2, 512)).unwrap();
    card.put(KEY, &sized(1, 32768)[..5000], 1);
    assert!(game(&card).put_cartridge_aside(32768).unwrap().is_none());
    assert_eq!(card.names(), [format!("{KEY}.damaged"), format!("{KEY}.kept1")]);
    assert_eq!(edition(&card, 512).1, Some(sized(2, 512)));
}

/// A plain file has no checksum. One that can be another edition's whole save is not damaged for that.
#[test]
fn a_plain_save_of_another_edition_stays() {
    for (one, other) in [(512, 32768), (32768, 512)] {
        let card = Card::default();
        card.put(KEY, &sized(1, one), 1);
        let (mut saves, kept) = edition(&card, other);
        assert_eq!(kept, None);
        let line = saves.other_size().unwrap();
        assert!(line.contains("doesn't fit this copy") && !line.contains("amaged"), "{line}");
        // Not even a new game puts it aside.
        assert!(saves.put_cartridge_aside(other).unwrap().is_none());
        saves.keep_cartridge(&sized(2, other));
        assert!(saves.leave());
        assert_eq!(card.file(KEY), Some(sized(1, one)));
        for (size, n) in [(one, 1), (other, 2), (one, 1)] {
            let (saves, kept) = edition(&card, size);
            assert!(kept == Some(sized(n, size)) && saves.other_size().is_none());
        }
        // An edition without save memory has nothing to say about it.
        let (saves, kept) = edition(&card, 0);
        assert!(kept.is_none() && saves.other_size().is_none());
    }
}

/// A sync of an earlier version laid another device's older save beside the one played here, with a higher number.
#[test]
fn the_later_of_two_saves_of_one_size_is_played() {
    for (played, came) in [(KEY, SMALL), (SMALL, KEY)] {
        let card = Card::default();
        let mut store = card.store();
        store.set_proved(played, &sized(1, 512), None, Some(9_000_000)).unwrap();
        store.set_proved(came, &sized(2, 512), None, Some(500)).unwrap();
        for n in 0..12 {
            store.set(&format!("save/game/state{n}.bin"), &moment(n + 1).pack("0")).unwrap();
        }
        // With every slot in use the player reads at each start that the other one is kept, and where.
        for _ in 0..2 {
            let (kept, line) = starts(&card, 512);
            assert_eq!(kept, Some(sized(1, 512)));
            assert!(line.as_ref().is_some_and(|line| line.contains("It is kept") && line.contains(&beside(played))), "{line:?}");
            assert_eq!(store.get(&beside(played)).unwrap().unwrap().bytes, sized(2, 512));
        }
        store.delete("save/game/state4.bin").unwrap();
        assert_eq!(starts(&card, 512).1.as_deref(), Some("Earlier saves: the game's own save in slot 4."));
        assert_eq!(console(&game(&card), Place::Slot(4)), sized(2, 512));
        assert_eq!(starts(&card, 512), (Some(sized(1, 512)), None));
        assert_eq!(store.get(came).unwrap().unwrap().bytes, sized(2, 512));
    }
}

/// Both names hold a save for this edition, for example after a sync with a device that played the other one first.
#[test]
fn a_save_under_the_shared_name_is_offered_beside_the_own_one() {
    let card = Card::default();
    let mut store = card.store();
    store.set(KEY, &sized(1, 32768)).unwrap();
    store.set(LARGE, &sized(2, 32768)).unwrap();
    let (saves, kept) = edition(&card, 32768);
    assert_eq!(kept, Some(sized(2, 32768)));
    let line = saves.place_earlier(begins_with).unwrap();
    assert!(line.ends_with("the game's own save in slot 11."), "{line}");
    assert_eq!(console(&saves, Place::Slot(11)), sized(1, 32768));
    assert!(edition(&card, 32768).0.place_earlier(begins_with).is_none(), "it is offered once");
    assert_eq!(store.get(KEY).unwrap().unwrap().bytes, sized(1, 32768));
}

#[test]
fn a_folder_with_the_saves_of_two_editions() {
    let set = |on: &Device, key: &str, bytes: Vec<u8>| assert!(on.keeper.store().set(key, &bytes).is_ok());
    let has = |on: &Device, key: &str| on.keeper.get(key, None).unwrap().map(|kept| kept.bytes);
    let did = |done: Synced| (done.taken, done.sent, done.failed, done.differ);
    // Whichever comes first, neither goes over the other, and each reaches the other device.
    for (one, other) in [(512, 32768), (32768, 512)] {
        let (a, b, folder) = (Device::new(), Device::new(), Card::default());
        set(&a, KEY, sized(1, one));
        set(&b, KEY, sized(2, other));
        assert_eq!(did(a.sync(&folder)), (0, 1, 0, 0));
        let done = b.sync(&folder);
        assert!(done.sizes);
        assert_eq!((did(done), did(a.sync(&folder))), ((1, 1, 0, 0), (1, 0, 0, 0)));
        let done = b.sync(&folder);
        assert!(!done.sizes, "it is told once");
        assert_eq!((did(done), did(a.sync(&folder))), ((0, 0, 0, 0), (0, 0, 0, 0)));
        assert_eq!((a.has(), b.has(), folder.file(KEY)), (sized(1, one), sized(2, other), Some(sized(1, one))));
        for on in [&a, &b] {
            assert_eq!((starts(&on.card, one), starts(&on.card, other)), ((Some(sized(1, one)), None), (Some(sized(2, other)), None)));
            assert!(!on.card.names().iter().any(|name| name.ends_with(".before")));
        }
    }

    // A save with its size in the name goes round like any other, and one that is not whole is known by that.
    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    set(&a, KEY, sized(1, 512));
    set(&a, LARGE, sized(2, 32768));
    a.sync(&folder);
    folder.put(LARGE, &sized(2, 32768)[..4096], 9_000);
    assert_eq!((did(b.sync(&folder)), has(&b, LARGE)), ((1, 0, 1, 0), None));
    assert_eq!((did(a.sync(&folder)), folder.file(LARGE)), ((0, 1, 0, 0), Some(sized(2, 32768))));
    assert_eq!((did(b.sync(&folder)), has(&b, LARGE)), ((1, 0, 0, 0), Some(sized(2, 32768))));

    // Two whole saves whose beginnings are the same, as of a game whose editions lay out their memory alike.
    for (one, other) in [(512, 32768), (32768, 512)] {
        let (a, b, folder) = (Device::new(), Device::new(), Card::default());
        set(&a, KEY, sized(1, 32768)[..one].to_vec());
        set(&b, KEY, sized(1, 32768)[..other].to_vec());
        a.sync(&folder);
        assert_eq!((did(b.sync(&folder)), did(a.sync(&folder))), ((1, 1, 0, 0), (1, 0, 0, 0)));
        assert_eq!((a.has().len(), b.has().len(), folder.file(KEY).unwrap().len()), (one, other, one));
    }
    // Under the shared name nothing tells half a save of 8 KB from a whole one of 4 KB: both stay, and both go round.
    let (a, folder) = (Device::new(), Card::default());
    set(&a, KEY, sized(1, 8192));
    folder.put(KEY, &sized(2, 8192)[..4096], 9_000);
    assert_eq!((did(a.sync(&folder)), a.has(), folder.file(KEY).unwrap().len()), ((1, 1, 0, 0), sized(1, 8192), 4096));
    let b = Device::new();
    folder.names().iter().filter(|name| name.starts_with("devices/")).for_each(|name| folder.remove(name).unwrap());
    assert_eq!((did(b.sync(&folder)), edition(&b.card, 8192).1), ((2, 0, 0, 0), Some(sized(1, 8192))));
    // One that no edition can have is not copied over another's save, and that is counted.
    let (a, folder) = (Device::new(), Card::default());
    set(&a, KEY, sized(1, 8192)[..5000].to_vec());
    folder.put(KEY, &sized(2, 512), 9_000);
    assert_eq!((did(a.sync(&folder)), a.has().len(), folder.file(KEY)), ((1, 0, 0, 1), 5000, Some(sized(2, 512))));
    assert_eq!(a.keeper.get(SMALL, None).unwrap().unwrap().bytes, sized(2, 512));
}

/// One device has the small edition's save under the shared name, the other under that of its size.
#[test]
fn play_goes_on_from_the_later_save_after_a_sync() {
    for b_first in [true, false] {
        let (a, b, folder) = (Device::new(), Device::new(), Card::default());
        put(&a, KEY, sized(1, 32768), 1_000);
        put(&a, SMALL, sized(2, 512), 20_000);
        put(&b, KEY, sized(3, 512), 10_000);
        if b_first {
            b.sync(&folder);
        }
        a.sync(&folder);
        b.sync(&folder);
        // Both were played without a sync: the later one is played, and the other is offered on one of the devices.
        let [on_a, on_b] = [&a, &b].map(|on| starts(&on.card, 512));
        assert_eq!((&on_a.0, &on_b.0), (&Some(sized(2, 512)), &Some(sized(2, 512))));
        assert!(on_a.1.is_some() != on_b.1.is_some());
        let offered = if on_a.1.is_some() { &a } else { &b };
        assert_eq!(console(&game(&offered.card), Place::Slot(11)), sized(3, 512));
        // Then hours of play on the second device.
        assert_eq!(plays(&b, 512, 4, 9_000_000), Some(sized(2, 512)));
        b.sync(&folder);
        a.sync(&folder);
        for on in [&a, &b] {
            assert_eq!(starts(&on.card, 512), (Some(sized(4, 512)), None));
            assert_eq!(starts(&on.card, 32768), (Some(sized(1, 32768)), None));
        }
    }
}

/// Syncs of earlier versions left one edition's save in the folder under both names.
#[test]
fn two_names_for_one_size_in_the_folder_are_brought_in_step() {
    for (old, new) in [(KEY, SMALL), (SMALL, KEY)] {
        let (a, folder) = (Device::new(), Card::default());
        put(&a, KEY, sized(5, 32768), 1_000);
        folder.put(old, &sized(1, 512), 500);
        folder.put(new, &sized(2, 512), 90_000);
        let done = a.sync(&folder);
        assert_eq!((done.taken, done.sent, done.failed, done.differ), (1, 1, 0, 0));
        assert_eq!([KEY, SMALL, LARGE].map(|key| folder.file(key).unwrap()), [sized(2, 512), sized(2, 512), sized(5, 32768)]);
        let (kept, line) = starts(&a.card, 512);
        assert!(kept == Some(sized(2, 512)) && line.is_some());
        assert_eq!(console(&game(&a.card), Place::Slot(11)), sized(1, 512));
        // Devices with an earlier version look at one of the two names only, so both get what is played now.
        assert_eq!(plays(&a, 512, 3, 9_000_000), Some(sized(2, 512)));
        a.sync(&folder);
        assert_eq!([KEY, SMALL].map(|key| folder.file(key).unwrap()), [sized(3, 512), sized(3, 512)]);
        assert_eq!(starts(&a.card, 32768), (Some(sized(5, 32768)), None));
    }
}

/// A copy stopped at a size that a whole save can have, two devices took it, and then the whole file came.
#[test]
fn a_whole_save_still_comes_after_half_of_it() {
    let whole = sized(1, 8192);
    for turned in [false, true] {
        let (b, c, d, folder) = (Device::new(), Device::new(), Device::new(), Card::default());
        folder.put(KEY, &whole[..4096], 9_000);
        assert_eq!((b.sync(&folder).taken, c.sync(&folder).taken), (1, 1));
        assert_eq!(starts(&c.card, 8192), (None, None));
        folder.put(KEY, &whole, 9_000);
        let mut devices = [&b, &c, &d];
        if turned {
            devices.reverse();
        }
        for _ in 0..2 {
            devices.iter().for_each(|on| assert_eq!(on.sync(&folder).failed, 0));
        }
        for on in devices {
            let done = on.sync(&folder);
            assert_eq!((done.taken, done.sent, done.failed, done.differ, done.sizes), (0, 0, 0, 0, false));
            // The half stays too: it could have been the whole save of another edition.
            assert_eq!((starts(&on.card, 8192), starts(&on.card, 4096)), ((Some(whole.clone()), None), (Some(whole[..4096].to_vec()), None)));
        }
    }
}

#[test]
fn a_sync_of_two_editions_cut_short_anywhere_loses_neither() {
    for (cut, ours) in (0..24).flat_map(|cut| [(cut, true), (cut, false)]) {
        let (a, b, folder) = (Device::new(), Device::new(), Card::default());
        put(&a, KEY, sized(1, 32768), 1_000);
        put(&b, KEY, sized(2, 512), 2_000);
        b.sync(&folder);
        let card = if ours { &a.card } else { &folder };
        card.cut_after(Some(cut));
        let _ = sync(&a.keeper, &folder, ALL, None, &a.running);
        card.cut_after(None);
        a.sync(&folder);
        b.sync(&folder);
        for on in [&a, &b] {
            assert_eq!((starts(&on.card, 32768).0, starts(&on.card, 512).0), (Some(sized(1, 32768)), Some(sized(2, 512))), "cut after {cut}");
        }
    }
}

/// Two editions on two devices, together and apart. Every save is the one that is played, was the one before it, or is in a
/// slot, on both devices.
#[test]
fn no_save_of_two_editions_on_two_devices_is_lost() {
    let (a, b, folder) = (Device::new(), Device::new(), Card::default());
    let (small, large) = (512, 8192);
    let syncs = |devices: &[&Device]| {
        for on in devices {
            let done = on.sync(&folder);
            assert_eq!((done.failed, done.differ), (0, 0));
        }
    };
    assert_eq!((plays(&a, large, 1, 100_000), plays(&b, small, 2, 200_000)), (None, None));
    syncs(&[&a, &b, &a]);
    // Each device goes on with the other's.
    assert_eq!(plays(&a, small, 3, 300_000), Some(sized(2, small)));
    assert_eq!(plays(&b, large, 4, 400_000), Some(sized(1, large)));
    syncs(&[&b, &a, &b]);
    // The small one is played on both without a sync: the fifth save goes to a slot.
    assert_eq!(plays(&a, small, 5, 500_000), Some(sized(3, small)));
    assert_eq!(plays(&b, small, 6, 600_000), Some(sized(3, small)));
    syncs(&[&a, &b, &a]);
    assert_eq!(plays(&b, small, 7, 700_000), Some(sized(6, small)));
    syncs(&[&b, &a]);
    // The same with the large one, which the other device finds later: the eighth goes to a slot.
    assert_eq!(plays(&a, large, 8, 800_000), Some(sized(4, large)));
    assert_eq!(plays(&b, large, 9, 900_000), Some(sized(4, large)));
    syncs(&[&b, &a, &b]);
    assert_eq!(plays(&a, large, 10, 1_000_000), Some(sized(9, large)));
    syncs(&[&a, &b]);
    for on in [&a, &b] {
        assert_eq!((starts(&on.card, small), starts(&on.card, large)), ((Some(sized(7, small)), None), (Some(sized(10, large)), None)));
        let saves = game(&on.card);
        assert_eq!((console(&saves, Place::Slot(11)), console(&saves, Place::Slot(10))), (sized(5, small), sized(8, large)));
    }
}

#[test]
fn an_export_and_an_import_with_two_editions() {
    let saves = |card: &Card| {
        let store = card.store();
        let keys = store.keys("save/").unwrap();
        keys.into_iter().map(|key| (store.get(&key).unwrap().unwrap().bytes, key)).map(|(bytes, key)| (key, bytes)).collect::<Vec<_>>()
    };
    let with = |entries: &[(&str, Vec<u8>)]| {
        let card = Card::default();
        let mut store = card.store().with_clock(|| 5);
        for (key, bytes) in entries {
            store.set(key, bytes).unwrap();
        }
        card
    };
    let take = |card: &Card, entries: &[(&str, Vec<u8>)]| {
        let file: Vec<_> = entries.iter().map(|(key, bytes)| (*key, bytes.clone(), 9)).collect();
        import(&mut card.store().with_clock(|| 5), &file, false).unwrap()
    };
    let is = |entries: &[(&str, Vec<u8>)]| entries.iter().map(|(key, bytes)| (key.to_string(), bytes.clone())).collect::<Vec<_>>();
    let both = [(LARGE, sized(2, 32768)), (KEY, sized(1, 512))];

    let mut out = Vec::new();
    let written = carry::write_backup(&Keeper::new(with(&both).store(), || {}), &Settings::default(), "2026-01-31T00:00:00.000Z", &|_, _| true, &mut out).unwrap();
    let file: serde_json::Value = serde_json::from_slice(&out).unwrap();
    assert!(written.count == 2 && both.iter().all(|(key, _)| file["files"][*key].is_object()));
    let card = Card::default();
    assert_eq!((take(&card, &both), saves(&card)), (2, is(&both)));

    // Over the save of another size nothing is laid: the one that comes gets a name of its own.
    let card = with(&[(KEY, sized(3, 512))]);
    assert_eq!((take(&card, &[(KEY, sized(4, 32768))]), saves(&card)), (1, is(&[(LARGE, sized(4, 32768)), (KEY, sized(3, 512))])));

    // Here the shared name is the other edition's. Each save goes to the one of its size, and the import can be undone.
    let card = with(&[(KEY, sized(3, 32768))]);
    let small = "save/game/battery-512.bin";
    assert_eq!((take(&card, &both), saves(&card)), (2, is(&[(small, sized(1, 512)), (KEY, sized(2, 32768))])));
    assert_eq!(carry::undo_import(&mut card.store()).unwrap().back, 1);
    assert_eq!(saves(&card), is(&[(small, sized(1, 512)), (KEY, sized(3, 32768))]));

    // Two of one size in the file, and one place for them: the second waits for a slot.
    let card = with(&[(KEY, sized(3, 512))]);
    take(&card, &[(LARGE, sized(2, 32768)), (KEY, sized(4, 32768))]);
    let waits = beside(LARGE);
    assert_eq!(saves(&card), is(&[(LARGE, sized(2, 32768)), (KEY, sized(3, 512)), (&waits[..], sized(4, 32768))]));
}

#[test]
fn a_cartridge_that_becomes_known_beside_another_edition() {
    let rom = save(1);
    let card = Card::default();
    let mut store = card.store();
    store.set_proved(KEY, &sized(1, 512), None, Some(1_000)).unwrap();
    store.set_proved(&format!("save/rom-{:08x}/battery.bin", crc32fast::hash(&rom)), &sized(2, 32768), None, Some(500)).unwrap();
    library::become_known(&mut store, &rom, "game").unwrap();
    assert_eq!((edition(&card, 512).1, edition(&card, 32768).1), (Some(sized(1, 512)), Some(sized(2, 32768))));
    // What is played since is not touched at the next start.
    store.set(LARGE, &sized(3, 32768)).unwrap();
    library::become_known(&mut store, &rom, "game").unwrap();
    assert_eq!(edition(&card, 32768).1, Some(sized(3, 32768)));
    assert!(store.get(&beside(LARGE)).unwrap().is_none());
}
