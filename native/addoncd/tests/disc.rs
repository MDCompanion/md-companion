// SPDX-License-Identifier: GPL-3.0-only
//! Disc images made up here.

use mdcd::disc::{Disc, Kind, Source, SECTOR};
use std::io::{self, Cursor};

/// `count` sectors, each filled with its own number.
fn sectors(count: usize, size: usize) -> Vec<u8> {
    (0..count).flat_map(|n| vec![n as u8 + 1; size]).collect()
}

fn wav(count: usize) -> Vec<u8> {
    let data = sectors(count, SECTOR);
    let mut file = b"RIFF\0\0\0\0WAVELIST\x02\0\0\0xxfmt \x10\0\0\0\x01\0\x02\0\x44\xac\0\0\x10\xb1\x02\0\x04\0\x10\0data".to_vec();
    file.extend((data.len() as u32).to_le_bytes());
    file.extend(data);
    file
}

fn open(sheet: &str, files: &[(&str, Vec<u8>)]) -> io::Result<Disc> {
    Disc::from_cue(sheet, |name| {
        let (_, data) = files.iter().find(|(own, _)| *own == name).ok_or(io::ErrorKind::NotFound)?;
        Ok(Box::new(Cursor::new(data.clone())) as Box<dyn Source>)
    })
}

/// What a sector holds: its kind, its header and a byte of its data.
fn at(disc: &mut Disc, sector: i32) -> (Kind, [u8; 4], u8) {
    let mut to = [0; SECTOR];
    let kind = disc.read(sector, &mut to).unwrap();
    (kind, to[12..16].try_into().unwrap(), to[100])
}

#[test]
fn one_file_with_data_and_two_sound_tracks() {
    let sheet = "\u{feff}FILE \"a game.bin\" BINARY\r\n  TRACK 01 MODE1/2352\r\n    INDEX 01 00:00:00\r\n  TRACK 02 AUDIO\r\n    \
                 INDEX 00 00:00:04\r\n    INDEX 01 00:00:06\r\n  TRACK 03 AUDIO\r\n    PREGAP 00:00:03\r\n    INDEX 01 00:00:09\r\n";
    let mut disc = open(sheet, &[("a game.bin", sectors(12, SECTOR))]).unwrap();
    let starts: Vec<_> = disc.tracks().iter().map(|t| (t.number, t.gap, t.start)).collect();
    // The gap of track 3 is in no file, so that everything after it lies three sectors later than in the file.
    assert_eq!((starts, disc.end), (vec![(1, 0, 0), (2, 4, 6), (3, 9, 12)], 15));
    assert_eq!(at(&mut disc, 3), (Kind::Data(1), [4; 4], 4));
    assert_eq!(at(&mut disc, 4), (Kind::Audio, [5; 4], 5));
    assert_eq!(at(&mut disc, 10), (Kind::Audio, [0; 4], 0));
    assert_eq!(at(&mut disc, 14), (Kind::Audio, [12; 4], 12));
}

#[test]
fn an_iso_with_wav_files() {
    let sheet = "FILE \"d.iso\" BINARY\nTRACK 01 MODE1/2048\nINDEX 01 00:00:00\nFILE \"2.wav\" WAVE\nTRACK 02 AUDIO\nINDEX 00 00:00:00\n\
                 INDEX 01 00:00:02\n";
    let mut disc = open(sheet, &[("d.iso", sectors(80, 2048)), ("2.wav", wav(5))]).unwrap();
    assert_eq!((disc.tracks()[1].start, disc.end), (82, 85));
    // The header is made here: sector 76 is at 2 seconds, 1 second and 1 sector.
    assert_eq!(at(&mut disc, 76), (Kind::Data(1), [0, 3, 1, 1], 77));
    assert_eq!(at(&mut disc, 81), (Kind::Audio, [2; 4], 2));
    assert_eq!(at(&mut disc, -1), (Kind::Data(1), [0, 1, 0x74, 1], 0));
}

#[test]
fn an_image_by_itself() {
    let mut raw = sectors(3, SECTOR);
    raw[..16].copy_from_slice(&[0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 2, 0, 1]);
    assert_eq!(Disc::from_image(Box::new(Cursor::new(raw))).unwrap().end, 3);
    assert_eq!(Disc::from_image(Box::new(Cursor::new(sectors(5, 2048)))).unwrap().end, 5);
}

#[test]
fn cue_compatibility_keeps_tracks_beside_the_sheet() {
    for name in [r#""../other.bin""#, r#""a\..\other.bin""#, "/a/../other.bin", r"E:\..\other.bin",
                 r"E:other.bin", "/a/", r#""missing.bin"#, r#""""#] {
        let mut called = false;
        let sheet = format!("FILE {name} BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:00");
        let result = Disc::from_cue(&sheet, |_| {
            called = true;
            Err(io::ErrorKind::NotFound.into())
        });
        assert!(result.is_err() && !called, "{name}");
    }
    let sheet = "FILE \".\\music\\track one.bin\" BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:00";
    assert_eq!(open(sheet, &[("music/track one.bin", sectors(1, SECTOR))]).unwrap().end, 1);
    for name in ["/other.bin", "/audio/other.bin", r"E:\old set\other.bin"] {
        let sheet = format!("FILE \"{name}\" BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:00");
        assert_eq!(open(&sheet, &[("other.bin", sectors(1, SECTOR))]).unwrap().end, 1);
    }
}

#[test]
fn cue_compatibility_uses_only_complete_sectors() {
    assert_eq!(Disc::from_image(Box::new(Cursor::new(vec![0; 2049]))).unwrap().end, 1);
    assert!(Disc::from_image(Box::new(Cursor::new(vec![0; 2047]))).is_err());
    let sheet = "FILE a WAVE\nTRACK 01 AUDIO\nINDEX 01 00:00:00";
    let mut cut = wav(2);
    cut.pop();
    let mut disc = open(sheet, &[("a", cut)]).unwrap();
    assert_eq!(disc.end, 1);
    assert_eq!(at(&mut disc, 0).2, 1);
    assert_eq!(at(&mut disc, 1).2, 0);
    let mut stream = wav(1);
    let samples = stream.len() - SECTOR;
    stream[samples - 4..samples].fill(0xff);
    assert_eq!(open(sheet, &[("a", stream)]).unwrap().end, 1);
    assert!(open(sheet, &[("a", wav(0))]).is_err());
}

#[test]
fn bad_sheets_are_refused_and_say_why() {
    let file = [("a", sectors(3, SECTOR))];
    for (sheet, why) in [
        ("", "no tracks"),
        ("TRACK 01 AUDIO", "out of place"),
        ("FILE \"a\" MP3", "MP3 files"),
        ("FILE \"a\" WAVE\nTRACK 01 AUDIO\nINDEX 01 00:00:00", "WAV"),
        ("FILE \"a\" BINARY\nTRACK 01 CDG", "CDG tracks"),
        ("FILE \"a\" BINARY\nTRACK 01 AUDIO", "no INDEX 01"),
        ("FILE \"a\" BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:99", "not a time"),
        ("FILE a BINARY\nTRACK 01 AUDIO\nINDEX 01 00:x:00:00", "not a time"),
        ("FILE a BINARY\nTRACK 00 AUDIO\nINDEX 01 00:00:00", "out of order"),
        ("FILE a BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:00\nINDEX 01 00:00:01", "out of place"),
        ("FILE a BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:00\nPREGAP 00:00:02", "out of place"),
        ("FILE a BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:00\nFILE a BINARY", "no tracks"),
        ("FILE \"a\" BINARY\nTRACK 01 AUDIO\nINDEX 01 00:01:00", "too short"),
        ("FILE \"a\" BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:02\nTRACK 02 AUDIO\nINDEX 01 00:00:01", "too short"),
    ] {
        let error = open(sheet, &file).err().map(|error| error.to_string()).unwrap_or_default();
        assert!(error.contains(why), "{sheet:?}: {error}");
    }
}
