// SPDX-License-Identifier: GPL-3.0-only
//! What the look over the older desktop program's saves says of its states, with the real reader of that format.

use mdarchive::state::State;
use mdarchive::Refusal;
use mdcompanion::older;
use mdprogram::legacy::{look, Unread, Verdict};
use mdprogram::saves::Moment;
use std::fs;
use std::path::Path;

fn read(bytes: &[u8]) -> Result<Moment, Unread> {
    match State::read(bytes) {
        Ok(_) => older::moment(bytes).ok_or_else(|| Unread::Damaged("it could not be read twice".into())),
        Err(Refusal::OtherVersion(_, version)) => Err(Unread::OtherVersion(version)),
        Err(Refusal::CutShort(_)) => Err(Unread::CutShort),
        Err(Refusal::TooLarge(_)) => Err(Unread::TooLarge),
        Err(why) => Err(Unread::Damaged(why.to_string())),
    }
}

fn state(version: u32) -> Vec<u8> {
    let header = concat!(
        r#"{"machine":{"ram":{"$kind":"u8","$at":0,"$count":3},"cpu":{"opcodePc":512,"opcode":20081}},"#,
        r#""tag":"play1"}"#
    );
    [&b"SFRS"[..], &version.to_le_bytes(), &(header.len() as u32).to_le_bytes(), header.as_bytes(), &[1, 2, 3]].concat()
}

#[test]
fn states_of_the_older_program() {
    let root = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("legacy-{}", std::process::id()));
    let folder = root.join("Saves/save/game");
    fs::create_dir_all(&folder).unwrap();
    let whole = state(2);
    let longer = [&whole[..], &[0]].concat();
    let other = state(3);
    let short = &whole[..whole.len() - 1];
    let files = [("state0.bin", &whole[..]), ("state1.bin", short), ("state2.bin", &other[..]), ("state3.bin", &longer[..])];
    for (name, bytes) in files {
        fs::write(folder.join(name), bytes).unwrap();
    }
    let plan = look(&root, &root.join("not there"), &[], read).unwrap();
    let [good, short, other, long] = &plan.games["game"][..] else { panic!("{plan:?}") };
    assert_eq!((&good.verdict, good.tag.as_str(), good.copy.as_str()), (&Verdict::Fits, "play1", "@512:20081"));
    assert_eq!(short.verdict, Verdict::Unread(Unread::CutShort));
    assert_eq!(other.verdict, Verdict::Unread(Unread::OtherVersion(3)));
    assert!(matches!(long.verdict, Verdict::Unread(Unread::Damaged(_))));
    for (name, bytes) in files {
        assert_eq!(fs::read(folder.join(name)).unwrap(), bytes);
    }
}

#[cfg(windows)]
mod windows_copy {
    use super::*;
    use mdprogram::disk::Folder;
    use mdprogram::legacy::{running, windows::{discover, preview}, Running};
    use mdprogram::settings::{Settings, TIME_PLAYED};
    use mdprogram::store::{beside, Store};
    use std::path::PathBuf;

    // All paths, bytes and preferences below are invented. Discovery may see
    // only this fixture's private, newly created parent, never the user's folders.
    fn setup(label: &str) -> (PathBuf, PathBuf, Store) {
        let private = Path::new(env!("CARGO_TARGET_TMPDIR"));
        fs::create_dir_all(private).unwrap();
        let parent = private.join(format!("desktop-copy-{label}-{}-{}",
            std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir(&parent).unwrap();
        let root = parent.join("older");
        let data = parent.join("trial/MD Companion data");
        fs::create_dir_all(root.join("Mine/save/trial")).unwrap();
        fs::create_dir_all(root.join("Prefs")).unwrap();
        fs::create_dir_all(data.join("own")).unwrap();
        fs::write(root.join("mdcompanion.cfg"),
            "[folders]\nsaves = Mine\nsettings = Prefs\n[defaults]\nvolume = 0.25\nfilter = bilinear\n").unwrap();
        let store = Store::new(Box::new(Folder::new(data.join("saves"))), Box::new(Folder::new(data.join("own"))));
        (root, data, store)
    }

    fn picture() -> Vec<u8> {
        let mut bytes = Vec::new();
        let mut encoder = png::Encoder::new(&mut bytes, 2, 2);
        encoder.set_color(png::ColorType::Rgba);
        encoder.write_header().unwrap().write_image_data(&[0; 16]).unwrap();
        bytes
    }

    #[test]
    fn copy_keeps_active_and_full_slots_pairs_picture_and_retries_without_replacing() {
        let (root, data, mut store) = setup("full");
        let file = root.join("Mine/save/trial/state0.bin");
        let original = state(2);
        let image = picture();
        fs::write(&file, &original).unwrap();
        fs::write(file.with_file_name("thumb0.png"), &image).unwrap();
        fs::write(file.with_file_name("battery.bin"), [2; 128]).unwrap();
        let time = fs::metadata(&file).unwrap().modified().unwrap();
        for n in 0..mdprogram::saves::SLOTS {
            let mut other = original.clone();
            *other.last_mut().unwrap() = 10 + n;
            store.set(&format!("save/trial/state{n}.bin"), &other).unwrap();
        }
        store.set("save/trial/battery.bin", &[1; 128]).unwrap();
        assert_eq!(discover(&data).as_deref(), Some(root.as_path()));
        let offer = preview(&root, &data, &store, read, false).unwrap();
        assert_eq!(offer.summary.waiting, 3);
        let dated = offer.plan.games["trial"].iter().find(|f| f.key.ends_with("state0.bin")).unwrap().time;
        let result = offer.copy(&data, &mut store, read, false, |_| {}).unwrap();
        assert_eq!(result.summary.waiting, 3);
        for n in 0..mdprogram::saves::SLOTS {
            let saved = store.get(&format!("save/trial/state{n}.bin")).unwrap().unwrap();
            assert_eq!(saved.bytes.last(), Some(&(10 + n)));
        }
        assert_eq!(store.get("save/trial/battery.bin").unwrap().unwrap().bytes, vec![1; 128]);
        assert_eq!(store.get(&beside("save/trial/battery.bin")).unwrap().unwrap().bytes, vec![2; 128]);
        let saved = store.get(&beside("save/trial/state0.bin")).unwrap().unwrap();
        assert_eq!((saved.bytes, saved.time), (original.clone(), dated));
        assert_eq!(store.get(&beside("save/trial/thumb0.png")).unwrap().unwrap().bytes, image);
        let again = preview(&root, &data, &store, read, false).unwrap();
        assert_eq!(again.copy(&data, &mut store, read, false, |_| {}).unwrap().summary.same, 3);
        assert_eq!(fs::read(&file).unwrap(), original);
        assert_eq!(fs::metadata(&file).unwrap().modified().unwrap(), time);
    }

    #[test]
    fn changed_or_running_source_invalidates_consent_and_uncertain_requires_yes() {
        let (root, data, mut store) = setup("locked");
        let file = root.join("Mine/save/trial/battery.bin");
        fs::write(&file, [5; 128]).unwrap();
        let previewed = preview(&root, &data, &store, read, true).unwrap();
        fs::write(&file, [7; 128]).unwrap();
        assert!(previewed.copy(&data, &mut store, read, true, |_| {}).is_err());
        let previewed = preview(&root, &data, &store, read, true).unwrap();
        fs::create_dir_all(root.join("Settings/Chromium")).unwrap();
        fs::write(root.join("Settings/Chromium/lockfile"), b"open").unwrap();
        assert_eq!(running(&root), Running::Open);
        assert!(previewed.copy(&data, &mut store, read, true, |_| {}).is_err());
        assert!(preview(&root, &data, &store, read, false).is_err());
        assert!(store.get("save/trial/battery.bin").unwrap().is_none());
        let (other, data, mut store) = setup("unknown");
        let alone = other.join("separate");
        fs::create_dir_all(alone.join("save/trial")).unwrap();
        fs::write(alone.join("save/trial/battery.bin"), [3; 128]).unwrap();
        let offer = preview(&alone, &data, &store, read, false).unwrap();
        assert_eq!(offer.running, Running::Unknown);
        assert!(offer.copy(&data, &mut store, read, false, |_| {}).is_err());
        assert!(store.get("save/trial/battery.bin").unwrap().is_none());
        let offer = preview(&alone, &data, &store, read, false).unwrap();
        assert_eq!(offer.copy(&data, &mut store, read, true, |_| {}).unwrap().summary.added, 1);
    }

    #[test]
    fn mixed_copy_skips_ambiguous_and_wrong_sizes_and_keeps_new_choices_and_clears() {
        let (root, data, mut store) = setup("mixed");
        for (id, size) in [("trial", 128), ("shining-force-2", 8192), ("short", 127)] {
            let folder = root.join("Mine/save").join(id);
            fs::create_dir_all(&folder).unwrap();
            fs::write(folder.join("battery.bin"), vec![7; size]).unwrap();
        }
        fs::write(root.join("Prefs/settings.json"), serde_json::to_vec(&serde_json::json!({
            "sfp.volume":"1", "sfp.pad":r#"{"A":["1"],"B":["2"],"save":[""]}"#,
            "sfp.keys":r#"{"menu":["KeyM"]}"#, "device.romFolder":"never", "device.savesFolder":"never"
        })).unwrap()).unwrap();
        fs::write(root.join("Mine/records.json"), br#"{"psc.timePlayed":"{\"trial\":19,\"other\":4}"}"#).unwrap();
        let offer = preview(&root, &data, &store, read, true).unwrap();
        let mut settings = Settings::default();
        settings.set_raw("sfp.volume", Some("0"));
        settings.set_raw("sfp.pad", Some(r#"{"A":[""],"B":["4"]}"#));
        settings.set_raw(TIME_PLAYED, Some(r#"{"trial":24}"#));
        let result = offer.copy(&data, &mut store, read, false, |_| {}).unwrap().finish(&mut settings);
        assert_eq!((result.added, result.skipped), (1, 2));
        assert_eq!(settings.raw("sfp.volume"), Some("0"));
        assert_eq!(settings.raw("sfp.filter"), Some("bilinear"));
        assert_eq!(settings.raw("sfp.keys"), Some(r#"{"menu":["KeyM"]}"#));
        assert_eq!(settings.raw("sfp.pad"), Some(r#"{"A":[""],"B":["4"],"save":[""]}"#));
        assert!(settings.raw("device.romFolder").is_none() && settings.raw("device.savesFolder").is_none());
        assert_eq!(settings.time_played()["trial"], 24.0);
        assert_eq!(settings.time_played()["other"], 4.0);
        assert!(store.get("save/shining-force-2/battery.bin").unwrap().is_none());
        assert!(store.get("save/short/battery.bin").unwrap().is_none());
        assert_eq!(store.get("save/trial/battery.bin").unwrap().unwrap().bytes, vec![7; 128]);
        let manual = preview(&root, &data, &store, read, false).unwrap();
        assert!(!manual.has_preferences());
    }

    #[test]
    fn interrupted_and_nested_sources_are_held_and_a_partial_destination_can_resume() {
        let (root, data, mut store) = setup("interrupted");
        fs::write(root.join("Mine/save/trial/battery.bin"), [6; 128]).unwrap();
        fs::write(root.join("Mine/save/trial/state0.bin"), state(2)).unwrap();
        // A stopped copy already added the first file. It must survive unchanged.
        store.bring("save/trial/battery.bin", &[6; 128], Some(123456789)).unwrap();
        let offer = preview(&root, &data, &store, read, false).unwrap();
        let result = offer.copy(&data, &mut store, read, false, |_| {}).unwrap();
        assert_eq!((result.summary.same, result.summary.added), (1, 1));
        assert_eq!(store.get("save/trial/battery.bin").unwrap().unwrap().time, 123456789);
        assert!(preview(&root, &root.join("Mine"), &store, read, false).is_err());
        fs::create_dir_all(root.join("Settings/import")).unwrap();
        fs::write(root.join("Settings/import/list"), br#"{"state":"copying"}"#).unwrap();
        assert!(preview(&root, &data, &store, read, false).is_err());
        assert_eq!(fs::read(root.join("Mine/save/trial/state0.bin")).unwrap(), state(2));
    }
}
