// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, read from work RAM.

use crate::facts::*;
use shared::{Bytes, View};

/// The steps between a game's start and its end. $09-$0C and $13 load (the character choice is in $0A), $0D plays, $0E
/// leaves a stage, $10 is the game over and $0F the continue screen. All others are the title,
/// its menus, the way back from a demo ($15) or an ending ($14, $17).
const IN_GAME: [i32; 9] = [0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x10, 0x13];
const HERO_STEP: i32 = 0x0a;
pub const PLAY: i32 = 0x0d;
/// `STAGE` on the title, menus, character choice and briefing.
const STAGE_MENUS: i32 = 0x3000;

const CHARACTERS: [&str; 4] = ["Ray", "Sheena", "Brad Fang", "Browny"];

/// The game's own weapon boxes and their bits in `HELD`: box A holds either of two weapons, never both.
const BOXES: [(&str, i32); 4] = [("A", 0b00011), ("B", 0b00100), ("C", 0b01000), ("D", 0b10000)];

const US_ONLY: &str = "These panels are for the US version of Contra: Hard Corps. Probotector has different characters.";

pub struct WeaponBox {
    pub r#box: &'static str,
    pub held: bool,
}
say::fields!(WeaponBox { r#box, held });

pub struct Bombs {
    pub count: i32,
    pub held: bool,
}
say::fields!(Bombs { count, held });

pub struct Player {
    /// 1 or 2.
    pub player: i32,
    pub character: String,
    /// Lives as the game's own screen counts them: those after the one in play, so 0 on the last.
    pub lives: i32,
    /// The filled weapon boxes, the one in hand marked.
    pub weapons: Vec<WeaponBox>,
    pub bombs: Bombs,
}
say::fields!(Player { player, character, lives, weapons, bombs });

pub struct Weapons {
    pub hero: i32,
    /// The slot in hand, and the one a tap asked for that is not there yet, or -1.
    pub hand: i32,
    pub wanted: i32,
    /// Bit by slot: 0 the first gun, 1 to 4 the boxes A to D, 5 the bomb.
    pub held: i32,
    pub bombs: i32,
    /// Two players: the game takes the weaker table of harm.
    pub both: bool,
    /// What one hit takes, by slot.
    pub hits: Vec<i32>,
    pub cases: Vec<i32>,
    pub guardians: Vec<Guardian>,
    /// A tap takes a weapon: player 1 only.
    pub taps: bool,
}
say::fields!(Weapons { hero, hand, wanted, held, bombs, both, hits, cases, guardians, taps });

/// What the other pages show.
pub struct More {
    /// The heroes under the players' marks while one is chosen.
    pub choosing: Option<Vec<i32>>,
    pub weapons: Option<Weapons>,
    pub way: Option<Way>,
    /// The player asked for the ways through the game.
    pub ways: bool,
}
say::fields!(More { choosing, weapons, way, ways });

pub struct Seen {
    pub scene: &'static str,
    pub players: Option<Vec<Player>>,
    pub continues: Option<i32>,
    /// Why there are no players.
    pub note: Option<&'static str>,
    /// None for a copy that is not the US build.
    pub pages: Option<More>,
}
say::fields!(Seen { scene, players, continues, note, pages });

fn player(ram: &[u8], player: i32) -> Option<Player> {
    let base = (player - 1) * SECOND;
    let lives = ram.u8(LIVES + base);
    let (slot, owned) = (ram.u8(WEAPONS + base), ram.u8(HELD + base));
    let index = ram.u8(CHARACTER + base);
    let boxes = BOXES.iter().filter(|(_, bits)| owned & bits != 0);
    (lives != 0).then(|| Player {
        player,
        character: CHARACTERS.get(index as usize).map_or_else(|| format!("Character {}", index + 1), |name| name.to_string()),
        lives: lives - 1,
        weapons: boxes.map(|&(r#box, bits)| WeaponBox { r#box, held: bits & 1i32.wrapping_shl(slot as u32) != 0 }).collect(),
        bombs: Bombs { count: ram.u8(BOMBS + base), held: slot == BOMB_SLOT },
    })
}

pub const NO_GAME: &str = "Start a game to see each player.";

fn status(ram: &[u8]) -> Result<Vec<Player>, &'static str> {
    let (step, stage) = (ram.u16(GAME_STEP), ram.u16(STAGE));
    // Ending the game on the continue screen sets the stage back before the step changes.
    let ended = (step == 0x0f || step == 0x10) && stage == STAGE_MENUS;
    if ram.u8(DEMO) != 0 || !IN_GAME.contains(&step) || stage == 0 || ended {
        return Err(NO_GAME);
    }
    if stage == STAGE_MENUS {
        return Err("Enter a stage.");
    }
    let players: Vec<Player> = [1, 2].into_iter().filter_map(|n| player(ram, n)).collect();
    if players.is_empty() { Err("Out of lives.") } else { Ok(players) }
}

fn choosing(ram: &[u8]) -> Option<Vec<i32>> {
    let step = ram.u16(GAME_STEP);
    if ram.u8(DEMO) != 0 {
        return None;
    }
    let chooses = |n: &i32| match step {
        HERO_STEP => *n == 0 || ram.u8(PLAYERS) & 2 != 0,
        PLAY => ram.u8(CHOOSES + n * SECOND) == 3,
        _ => false,
    };
    let heroes: Vec<i32> = [0, 1].into_iter().filter(chooses).map(|n| ram.u8(CHARACTER + n * SECOND) & 3).collect();
    (!heroes.is_empty()).then_some(heroes)
}

#[derive(Default)]
pub struct Reader {
    /// The slot a tap asked for, until it is in hand.
    pub wanted: Option<i32>,
    pub ways: bool,
}

impl Reader {
    fn weapons(&self, ram: &[u8], rom: &[u8]) -> Option<Weapons> {
        // Player 1, or player 2 where they play on alone.
        let base = [0, SECOND].into_iter().find(|b| ram.u8(LIVES + b) > 0)?;
        let hero = ram.u8(CHARACTER + base) & 3;
        let both = ram.u8(PLAYERS) & 3 == 3;
        let hand = ram.u8(WEAPONS + base);
        let (cases, guardians) = in_picture(ram);
        Some(Weapons {
            hero,
            hand,
            wanted: self.wanted.filter(|&slot| slot != hand).unwrap_or(-1),
            held: ram.u8(HELD + base),
            bombs: ram.u8(BOMBS + base),
            both,
            hits: HEROES[hero as usize].weapons.iter().chain([&BOMB]).map(|w| hit_of(rom, w, both)).collect(),
            cases,
            guardians,
            taps: base == 0,
        })
    }
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let other = |note| Seen { scene: "other", players: None, continues: None, note: Some(note), pages: None };
        if !is_us(rom) {
            return other(US_ONLY);
        }
        let seen = match status(ram) {
            Ok(players) => Seen {
                scene: "play",
                players: Some(players),
                continues: Some((ram.u16(CONTINUES) - 1).max(0)),
                note: None,
                pages: None,
            },
            Err(note) => other(note),
        };
        let weapons = seen.players.is_some().then(|| self.weapons(ram, rom)).flatten();
        let way = if ram.u8(DEMO) != 0 { None } else { way_of(ram) };
        Seen { pages: Some(More { choosing: choosing(ram), weapons, way, ways: self.ways }), ..seen }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stage_shows_the_player_and_the_way() {
        let mut ram = vec![0; 0x10000];
        let mut set = |at: i32, value: u8| ram[at as usize] = value;
        set(GAME_STEP + 1, PLAY as u8);
        set(STAGE, 0x13);
        set(LIVES, 3);
        set(WEAPONS, 1);
        set(HELD, 0b101010);
        set(CONTINUES + 1, 6);
        let players = status(&ram).unwrap_or_else(|note| panic!("{note}"));
        assert_eq!((players.len(), players[0].lives), (1, 2));
        let boxes: Vec<_> = players[0].weapons.iter().map(|w| (w.r#box, w.held)).collect();
        assert_eq!(boxes, [("A", true), ("C", false)]);
        assert_eq!(way_of(&ram).map(|w| (w.part, w.first)), Some(("research", Some("highway"))));
        ram[DEMO as usize] = 1;
        assert!(status(&ram).is_err());
    }
}
