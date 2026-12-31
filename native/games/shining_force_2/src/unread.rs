// SPDX-License-Identifier: GPL-3.0-only
//! What the pages say of a copy whose tables, screens or lines of text cannot be read: what cannot be told, never that there
//! is none of it.

/// The Promotion page without anyone to show.
pub fn promotions(tables: bool) -> &'static str {
    if tables { "Everybody in the force has been promoted." } else { "Cannot tell for this copy who can still be promoted." }
}

/// The blacksmith without a customer.
pub fn smith(tables: bool) -> &'static str {
    if tables { "Only for promoted members, and nobody is promoted yet." } else { "Cannot tell for this copy what the smith can forge." }
}

/// How a battle ends, on the Goals page.
pub fn won_and_lost(tables: bool, leader: bool, hero: &str) -> String {
    let won = if leader { "their leader falls" } else { "every foe has fallen" };
    if tables {
        format!("Won when {won}, lost when {hero} falls.")
    } else {
        format!("Lost when {hero} falls. Cannot tell for this copy what wins it.")
    }
}

/// What wins, on the Battle page.
pub fn win(tables: bool, boss: &str) -> String {
    if tables { format!("defeat {boss}") } else { "cannot tell for this copy".into() }
}

/// Said in place of the foes' reach and the member's strikes.
pub fn reach(tables: bool) -> Option<&'static str> {
    (!tables).then_some("Cannot tell for this copy what the foes can reach or what is in yours.")
}

/// Said in place of the strike back.
pub fn back(tables: bool) -> Option<&'static str> {
    (!tables).then_some("Cannot tell for this copy whether it hits back.")
}

/// Whether the foes' reach and a member's strikes are not to be worked out: only a member's turn asks for them.
pub fn blind(member: bool, tables: bool) -> bool {
    member && !tables
}

/// A unit's range; none where its weapon cannot be read.
pub fn range(tables: bool, words: String) -> Option<String> {
    tables.then_some(words)
}

/// A price in a shop's list and its tone; none where it cannot be read.
pub fn price(price: Option<i32>, money: i32) -> Option<(&'static str, String)> {
    price.map(|price| (if price > money { "bad" } else { "gold" }, price.to_string()))
}

/// The Map page with no place yet. `walks`: the game's screens can be followed.
pub fn map(walks: bool) -> &'static str {
    if walks { "The map fills in as you walk." } else { "Cannot tell for this copy where the Force has walked." }
}

/// The shops' list with no shop yet. `walks` as for the map.
pub fn shops(walks: bool) -> &'static str {
    if walks { "Every shop you look in is kept here, with its prices." } else { "Cannot tell for this copy which shops you look in." }
}

/// The Log with no line to show. `hears`: lines can be read, some are kept, or no game is under way. `searched`: a word was
/// looked for in a game under way.
pub fn lines(hears: bool, searched: bool) -> &'static str {
    match (hears, searched) {
        (false, _) => "Cannot tell for this copy what people say.",
        (true, true) => "No lines found.",
        (true, false) => "What people say is kept here to read again.",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unread_tables_do_not_promote_everybody() {
        assert_eq!(promotions(false), "Cannot tell for this copy who can still be promoted.");
        assert_eq!(promotions(true), "Everybody in the force has been promoted.");
    }

    #[test]
    fn unread_tables_do_not_leave_the_smith_nobody() {
        assert_eq!(smith(false), "Cannot tell for this copy what the smith can forge.");
        assert_eq!(smith(true), "Only for promoted members, and nobody is promoted yet.");
    }

    #[test]
    fn unread_tables_do_not_name_the_way_to_win_a_goal() {
        assert_eq!(won_and_lost(false, false, "Bowie"), "Lost when Bowie falls. Cannot tell for this copy what wins it.");
        assert_eq!(won_and_lost(true, false, "Bowie"), "Won when every foe has fallen, lost when Bowie falls.");
    }

    #[test]
    fn unread_tables_do_not_name_the_way_to_win_a_battle() {
        assert_eq!(win(false, "all foes"), "cannot tell for this copy");
        assert_eq!(win(true, "all foes"), "defeat all foes");
    }

    #[test]
    fn unread_tables_give_no_all_clear() {
        assert!(blind(true, false) && !blind(true, true) && !blind(false, false));
        assert!(reach(false).is_some() && reach(true).is_none());
    }

    #[test]
    fn unread_tables_do_not_rule_out_a_strike_back() {
        assert!(back(false).is_some() && back(true).is_none());
    }

    #[test]
    fn unread_tables_give_no_range() {
        assert_eq!(range(false, "1".into()), None);
        assert_eq!(range(true, "1".into()), Some("1".into()));
    }

    #[test]
    fn an_unread_price_is_not_nothing() {
        assert_eq!(price(None, 10), None);
        assert_eq!(price(Some(20), 10), Some(("bad", "20".into())));
    }

    #[test]
    fn a_map_that_cannot_fill_says_so() {
        assert_eq!(map(false), "Cannot tell for this copy where the Force has walked.");
        assert_eq!(map(true), "The map fills in as you walk.");
    }

    #[test]
    fn shops_that_cannot_be_noted_say_so() {
        assert_eq!(shops(false), "Cannot tell for this copy which shops you look in.");
        assert_eq!(shops(true), "Every shop you look in is kept here, with its prices.");
    }

    #[test]
    fn lines_that_cannot_be_read_say_so() {
        assert_eq!(lines(false, true), "Cannot tell for this copy what people say.");
        assert_eq!(lines(true, true), "No lines found.");
        assert_eq!(lines(true, false), "What people say is kept here to read again.");
    }
}
