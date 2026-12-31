// SPDX-License-Identifier: GPL-3.0-only
//! Every game with code of its own. `build.rs` makes the list from the dependencies in `Cargo.toml`.

use shared::added::Reviewed;
use shared::facts::Listed;
use shared::Module;

static ALL: &[&Module] = include!(concat!(env!("OUT_DIR"), "/games.rs"));
static ADDED: &[(&Module, &Reviewed)] = include!(concat!(env!("OUT_DIR"), "/added.rs"));

/// Disc marks identify the exact editions recognised by their modules.
pub static DISCS: &[(&str, &Module)] = &[
    (silpheed::DISC_MARK, &silpheed::MODULE),
    (shining_force_cd::DISC_MARK, &shining_force_cd::MODULE),
    (sonic_cd::DISC_MARK, &sonic_cd::MODULE),
    (eye_of_the_beholder::DISC_MARK, &eye_of_the_beholder::MODULE),
    (ecco_cd::DISC_MARK, &ecco_cd::MODULE),
    (chuck_rock_2_cd::DISC_MARK, &chuck_rock_2_cd::MODULE),
    (final_fight_cd::DISC_MARK, &final_fight_cd::MODULE),
    (lunar_the_silver_star_cd::DISC_MARK, &lunar_the_silver_star_cd::MODULE),
    (rise_of_the_dragon_cd::DISC_MARK, &rise_of_the_dragon_cd::MODULE),
    (eternal_champions_cd::DISC_MARK, &eternal_champions_cd::MODULE),
    (batman_returns_cd::DISC_MARK, &batman_returns_cd::MODULE),
    (ecco_tides_cd::DISC_MARK, &ecco_tides_cd::MODULE),
];

pub fn all() -> impl Iterator<Item = &'static Module> {
    ALL.iter().copied()
}

/// What the game does by itself; None for one that is not reviewed.
pub fn added(module: &'static Module) -> Option<&'static Reviewed> {
    ADDED.iter().find(|(of, _)| std::ptr::eq(*of, module)).map(|(_, reviewed)| *reviewed)
}

/// The entry in `shared/src/list.rs`. Panics when there is none.
pub fn listed(id: &str) -> &'static Listed {
    shared::list::LIST.iter().find(|l| l.id == id).unwrap_or_else(|| panic!("{id} has no entry in games/shared/src/list.rs"))
}
