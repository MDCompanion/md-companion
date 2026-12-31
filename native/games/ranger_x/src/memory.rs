// SPDX-License-Identifier: GPL-3.0-only
//! Where the game keeps what is read here. Unless noted, the work RAM places are the same in the American, European
//! and Japanese cartridges; their code lies at different addresses and is found by its own words.

use shared::Bytes;

/// What the main program runs: `STAGE_PLAY` while a stage is played.
pub const SCENE: i32 = 0xbe04;
pub const STAGE_PLAY: i32 = 0x18;
/// Not 0 while the player's machine is lost.
pub const LOST: i32 = 0xd728;
/// The pad after the game's own control types. High byte: 6 fire left, 5 fire right, 4 special weapon, 3 to 0 right,
/// left, down, up. Low byte: 2 bike left, 1 special weapon, 0 bike right. In the types from 3 on 4 and 1 change places
/// for the choice of weapon.
pub const PAD: i32 = 0xd72a;
/// The control type in force (the options screen's, less three with a three-button pad). The Japanese copy has only the
/// second.
pub const TYPE: i32 = 0xf09c;
pub const TYPE_CHOSEN: i32 = 0xfe06;

/// The player's machine: place, health of 62, power of $F80, heat left of 192.
pub const PLAYER_X: i32 = 0xc128;
pub const PLAYER_Y: i32 = 0xc12c;
pub const HEALTH: i32 = 0xd722;
pub const FULL_HEALTH: i32 = 0x3e;
pub const POWER: i32 = 0xd6fc;
pub const FULL_POWER: i32 = 0xf80;
pub const COOL: i32 = 0xcc8c;
pub const ALL_COOL: i32 = 0xc0;
/// US cartridge only. 64 once the thrust is used up; the game counts it down a step at a time in the air, refusing the
/// thrust meanwhile, and clears it on the ground.
pub const BOOST_LOCK: i32 = 0xd6ee;
pub const LOCK_STEPS: i32 = 64;

/// The bike: comes along (1), its place, its health, and how the two stand: 0 apart, 1 standing on it, 2 going in,
/// 3 joined, 4 coming out.
pub const HAS_BIKE: i32 = 0xd6c6;
pub const BIKE_X: i32 = 0xd6ca;
pub const BIKE_HEALTH: i32 = 0xf016;
pub const BIKE_STATE: i32 = 0xd6c8;
/// The dock that stands in for the bike in some stages.
pub const HAS_DOCK: i32 = 0xe318;
pub const DOCK_X: i32 = 0xe31a;
/// 1 while joined to the bike or the dock: the only time the game changes weapons.
pub const JOINED: i32 = 0xe530;

/// Eight bytes: 1 for each weapon found. Then the chosen one, and not 0 while the next one slides in.
pub const WEAPONS: i32 = 0xdafa;
pub const WEAPON: i32 = 0xd6fa;
pub const CHANGING: i32 = 0xdaf8;
/// Not 0 while a weapon goes on by itself (the shield, the falcon); the great beam counts here until it is over.
pub const USING: i32 = 0xe534;
pub const BEAM: i32 = 5;

/// The things of a stage, a record each: kind, place across and down, which weapon.
pub const THINGS: i32 = 0x7e04;
pub const THING_SIZE: i32 = 64;
pub const THING_COUNT: i32 = 256;

/// The camera in the stage's own pixels.
pub const CAMERA_X: i32 = 0xc094;
pub const CAMERA_Y: i32 = 0xc090;

/// The first place from `from` to before `to` where the cartridge holds these words.
pub fn find(rom: &[u8], code: &[u16], from: i32, to: i32) -> Option<i32> {
    let holds = |&at: &i32| code.iter().zip(0..).all(|(&word, i)| rom.u16(at + i * 2) == i32::from(word));
    (from..to).step_by(2).find(holds)
}
