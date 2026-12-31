// SPDX-License-Identifier: GPL-3.0-only
//! The disc drive: 75 times a second it takes a command of ten digits, gives an answer of ten, and reads on by one
//! sector. From the notes on its protocol by Stéphane Dallongeville and Michel Gerritse, with the corrections made on the
//! SpritesMind forum.
//!
//! Fast forward and rewind, and the tray's motor, are not here: no public note says what the drive answers to them.

use crate::disc::{bcd, msf, Disc, Kind, LEAD, SECTOR};
use mdengine::state::keep;
use std::collections::VecDeque;
use std::io::ErrorKind;

// What the drive is doing, as the first digit of its answers.
/// Also just switched on: Sega's start-up program takes a drive for broken whose first answer is not all zeros.
const HALTING: u8 = 0;
const PLAYING: u8 = 1;
const SEEKING: u8 = 2;
const PAUSED: u8 = 4;
const STOPPED: u8 = 9;
const EMPTY: u8 = 11;
const AT_THE_END: u8 = 12;

/// Answers during the shortest seek, and more for each so many sectors: a second and a half across the whole disc. A
/// choice: no public source has measured the drive.
const SEEK: i32 = 6;
const SEEK_SECTORS: i32 = 2500;
/// It comes down so many sectors ahead of the one to play from, as the official disc emulator of the time did (its constants
/// are quoted on the SpritesMind forum). Sega's start-up program needs some of them to let the decoder begin.
const AHEAD: i32 = 4;
/// More than any disc has: 100 minutes, as far as its two digits go.
const MOST_SECTORS: i32 = 100 * 60 * 75;
/// The volume register's value that leaves the sound as it is.
const FULL: u16 = 0x400;

pub struct Drive {
    pub disc: Option<Disc>,
    doing: u8,
    /// Answers until it does `then` instead.
    wait: i32,
    then: u8,
    /// The sector that it reads next.
    pub sector: i32,
    /// The one to play from: no music is heard before it.
    from: i32,
    /// What the answers tell, and of which track.
    tells: u8,
    about: u8,
    pub command: [u8; 10],
    /// The command is complete and not yet carried out.
    pub sent: bool,
    pub answer: [u8; 10],
    /// The volume of the music, which moves towards the one asked for by one step a sample.
    volume: u16,
    pub volume_asked: u16,
    /// Samples read and not yet played.
    music: VecDeque<[i16; 2]>,
    /// The last read of the image did not work, and the player is yet to hear of it. The game sees an empty sector.
    failing: bool,
    unsaid: bool,
    /// Since the disc was put in, its file once could not be read, as when its card is out: the game has gone on from an
    /// empty sector. Not for a damaged ZIP, which reads the same every time. None of the three is part of a saved state.
    pub lost: bool,
}

keep!(Drive: doing, wait, then, sector, from, tells, about, command, sent, answer, volume, volume_asked);

/// The last digit makes the sum of all ten end in binary ones.
fn check(digits: &[u8; 10]) -> u8 {
    !digits[..9].iter().fold(0u8, |sum, digit| sum.wrapping_add(*digit)) & 15
}

/// Writes bytes into an answer as two digits each, from the third digit on.
fn put(said: &mut [u8; 10], bytes: &[u8]) {
    for (pair, byte) in said[2..].chunks_exact_mut(2).zip(bytes) {
        pair.copy_from_slice(&[byte >> 4, byte & 15]);
    }
}

impl Drive {
    pub fn new() -> Drive {
        Drive {
            disc: None,
            doing: HALTING,
            wait: 0,
            then: EMPTY,
            sector: 0,
            from: 0,
            tells: 0,
            about: 1,
            command: [0; 10],
            sent: false,
            answer: [0, 0, 0, 0, 0, 0, 0, 0, 0, 15],
            volume: FULL,
            volume_asked: FULL,
            music: VecDeque::new(),
            failing: false,
            unsaid: false,
            lost: false,
        }
    }

    pub fn insert(&mut self, disc: Option<Disc>) {
        self.disc = disc;
        self.sector = 0;
        self.music.clear();
        (self.failing, self.unsaid, self.lost) = (false, false, false);
        if self.doing != HALTING {
            self.rest();
        }
    }

    /// As just switched on, with the disc and the volume as they are.
    pub fn reset(&mut self) {
        (self.doing, self.wait, self.sector, self.tells, self.sent) = (HALTING, 0, 0, 0, false);
        self.music.clear();
    }

    /// True once when reading stops working, and not again until a read has worked or a disc was put in.
    pub fn take_failure(&mut self) -> bool {
        std::mem::take(&mut self.unsaid)
    }

    /// Nothing turns, and the drive knows whether it has a disc.
    fn rest(&mut self) {
        self.doing = if self.disc.is_some() { STOPPED } else { EMPTY };
        self.wait = 0;
    }

    /// Forgets the samples that wait.
    pub fn silence(&mut self) {
        self.music.clear();
    }

    /// A sound track is playing.
    pub fn plays_music(&self) -> bool {
        let kind = self.disc.as_ref().map(|disc| disc.track_at(self.sector).kind);
        self.doing == PLAYING && kind == Some(Kind::Audio)
    }

    /// After reading a state: the drive stands on a disc, and gets there in time.
    pub fn bound(&mut self) {
        self.sector = self.sector.clamp(-LEAD, MOST_SECTORS);
        self.from = self.from.clamp(-LEAD, MOST_SECTORS);
        self.wait = self.wait.clamp(0, SEEK + MOST_SECTORS / SEEK_SECTORS);
    }

    /// One of the drive's 75 turns a second: moves on, carries out the command and prepares the answer. Gives the sector
    /// that was read.
    pub fn turn(&mut self) -> Option<[u8; SECTOR]> {
        if self.wait > 0 {
            self.wait -= 1;
            if self.wait == 0 {
                self.doing = self.then;
            }
        }
        let read = self.read();
        if std::mem::take(&mut self.sent) {
            self.obey();
        }
        self.reply();
        read
    }

    fn read(&mut self) -> Option<[u8; SECTOR]> {
        let disc = self.disc.as_mut().filter(|_| self.doing == PLAYING)?;
        if self.sector >= disc.end {
            self.doing = AT_THE_END;
            return None;
        }
        let mut sector = [0; SECTOR];
        let read = disc.read(self.sector, &mut sector);
        self.unsaid |= read.is_err() && !self.failing;
        self.failing = read.is_err();
        self.lost |= read.as_ref().is_err_and(|e| e.kind() != ErrorKind::InvalidData);
        let kind = read.unwrap_or_else(|_| disc.track_at(self.sector).kind);
        if kind == Kind::Audio && self.sector >= self.from {
            let sample = |s: &[u8]| [i16::from_le_bytes([s[0], s[1]]), i16::from_le_bytes([s[2], s[3]])];
            self.music.extend(sector.chunks_exact(4).map(sample));
        }
        self.sector += 1;
        Some(sector)
    }

    fn obey(&mut self) {
        let digits = self.command;
        let two = |n: usize| digits[n] as i32 * 10 + digits[n + 1] as i32;
        if digits[0] == 0 {
            return;
        }
        if self.disc.is_none() || self.doing == HALTING && self.wait == 0 {
            self.rest(); // it looks for a disc at the first command
        }
        let Some(disc) = &self.disc else {
            return;
        };
        match digits[0] {
            1 => {
                (self.doing, self.then, self.wait) = (HALTING, STOPPED, 1);
                self.sector = 0;
            }
            2 => (self.tells, self.about) = (digits[3], two(4) as u8),
            3 | 4 => {
                let to = ((two(2) * 60 + two(4)) * 75 + two(6) - LEAD).clamp(-LEAD, disc.end);
                self.wait = SEEK + (to - self.sector).abs() / SEEK_SECTORS;
                let (then, ahead) = if digits[0] == 3 { (PLAYING, AHEAD) } else { (PAUSED, 0) };
                (self.doing, self.then) = (SEEKING, then);
                (self.sector, self.from) = ((to - ahead).max(-LEAD), to);
            }
            6 => (self.doing, self.wait) = (PAUSED, 0),
            7 => (self.doing, self.wait) = (PLAYING, 0),
            // Over so many turns of the groove, ahead of a long seek. Sega's start-up program waits until the drive is at
            // rest there, and then plays from the exact place.
            // shortcut: it stays where it is; work out the place when a disc is found that asks for it.
            10 => (self.doing, self.then, self.wait) = (SEEKING, PAUSED, SEEK),
            _ => {}
        }
    }

    fn reply(&mut self) {
        let mut said = [0; 10];
        said[0] = self.doing;
        match &self.disc {
            // It does not know yet where it is.
            Some(_) if self.doing == SEEKING => said[1] = 15,
            Some(_) if self.doing == HALTING => {}
            Some(disc) => {
                let (track, tracks) = (disc.track_at(self.sector), disc.tracks());
                said[1] = self.tells & 15;
                match self.tells {
                    0 => put(&mut said, &msf(self.sector + LEAD)),
                    1 => put(&mut said, &msf((self.sector - track.start).abs())),
                    2 => put(&mut said, &[bcd(track.number)]),
                    3 => put(&mut said, &msf(disc.end + LEAD)),
                    4 => put(&mut said, &[bcd(tracks[0].number), bcd(tracks[tracks.len() - 1].number)]),
                    5 => {
                        if let Some(track) = tracks.iter().find(|track| track.number == self.about) {
                            put(&mut said, &msf(track.start + LEAD));
                            said[6] |= if track.kind == Kind::Audio { 0 } else { 8 };
                        }
                        said[8] = self.about % 10;
                    }
                    _ => {}
                }
            }
            None => {}
        }
        said[9] = check(&said);
        self.answer = said;
    }

    /// The next sample of a sound track, at 44,100 a second.
    pub fn sample(&mut self) -> [f32; 2] {
        self.volume = (self.volume as i32 + (self.volume_asked as i32 - self.volume as i32).signum()) as u16;
        let volume = self.volume as f32 / FULL as f32;
        self.music.pop_front().unwrap_or_default().map(|sample| sample as f32 * volume)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{self, Cursor, Read, Seek, SeekFrom};
    use std::sync::{Arc, Mutex};

    /// A made-up image of empty sectors that can be told to fail.
    struct Faulty(Cursor<Vec<u8>>, Arc<Mutex<Option<ErrorKind>>>);

    impl Read for Faulty {
        fn read(&mut self, to: &mut [u8]) -> io::Result<usize> {
            if let Some(kind) = *self.1.lock().unwrap() {
                return Err(kind.into());
            }
            self.0.read(to)
        }
    }

    impl Seek for Faulty {
        fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
            self.0.seek(to)
        }
    }

    #[test]
    fn a_read_that_fails_is_told_once_until_one_works() {
        let broken = Arc::new(Mutex::new(None));
        let image = Faulty(Cursor::new(vec![0; 8 * 2048]), broken.clone());
        let mut drive = Drive::new();
        drive.insert(Some(Disc::from_image(Box::new(image)).unwrap()));
        drive.doing = PLAYING;
        let (damaged, out) = (Some(ErrorKind::InvalidData), Some(ErrorKind::Other));
        // Only a file that cannot be read counts as lost, and it stays so when reading works again.
        for (fails, told, lost) in [
            (damaged, true, false),
            (damaged, false, false),
            (None, false, false),
            (out, true, true),
            (None, false, true),
        ] {
            *broken.lock().unwrap() = fails;
            assert!(drive.read().is_some());
            assert_eq!((drive.take_failure(), drive.lost), (told, lost));
        }
        // Past the end nothing is read.
        drive.sector = 8;
        assert!(drive.read().is_none() && !drive.take_failure());
        let disc = drive.disc.take();
        drive.insert(disc);
        assert!(!drive.lost);
    }
}
