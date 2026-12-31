// SPDX-License-Identifier: GPL-3.0-only
//! The games that have a module of their own, from `../games/all`. Any other cartridge runs on the plain console.

use mdprogram::rom::{classify, Facts};
use shared::Module;
use std::sync::LazyLock;

pub static GAMES: LazyLock<Vec<&Module>> = LazyLock::new(|| games::all().collect());

/// How each game is recognised, in the order of `GAMES`.
pub static FACTS: LazyLock<Vec<Facts>> = LazyLock::new(|| {
    let facts = |m: &&'static Module| Facts {
        game: m.game,
        cartridges: m.cartridges,
        tweaks: m.tweaks,
        listed: games::listed(m.game.id),
        not_wide: shared::list::not_wide(m.game.id),
    };
    GAMES.iter().map(facts).collect()
});

/// A game's title, or the id itself for a game that has no module.
pub fn title(id: &str) -> &str {
    FACTS.iter().find(|facts| facts.game.id == id).map_or(id, |facts| facts.game.title)
}

/// The module for this cartridge, if its game has one.
pub fn of(rom: &[u8]) -> Option<&'static Module> {
    classify(&FACTS, rom).ok()?.game.map(|n| GAMES[n])
}

/// Keep the disc's save id. Other editions can share that id without sharing its pages.
pub fn recognise_disc(copy: &mut mdprogram::rom::Copy, mark: &str) {
    if let Some((_, module)) = games::DISCS.iter().find(|(m, game)| *m == mark && game.game.id == copy.id) {
        copy.game = GAMES.iter().position(|game| std::ptr::eq(*game, *module));
        copy.extras = copy.game.is_some_and(|n| {
            let listed = FACTS[n].listed;
            listed.wide || listed.taps || listed.typing || listed.pages
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdprogram::settings::GameTraits;

    /// Each version of the game's files, and whether it offers View and is called "Widescreen" in the list.
    fn offers(id: &str) -> Vec<(&'static str, bool)> {
        let facts = FACTS.iter().find(|facts| facts.game.id == id).unwrap();
        let files = facts.cartridges.iter().flat_map(|cartridge| cartridge.files);
        let offers = |version| {
            let wide = GameTraits::of(facts, true, version).wide;
            assert_eq!(facts.features(true, version).contains(&"Widescreen"), wide, "{id} {version}");
            (version, wide)
        };
        files.filter_map(|file| file.version).map(offers).collect()
    }

    #[test]
    fn only_copies_with_a_wider_picture_offer_it() {
        let lemmings = [("Japan/US revision 01 (dump)", true), ("Japan/US revision 00 (dump)", false), ("Europe (dump)", false)];
        assert_eq!(offers("lemmings"), lemmings);
        let dune = offers("dune");
        assert!(!dune.is_empty() && dune.iter().all(|(_, wide)| *wide), "{dune:?}");
    }
}
