// SPDX-License-Identifier: GPL-3.0-only
//! Text helpers: bold words and keys within a sentence, dates, numbers and the names of buttons.

use crate::facts::{Game, Local, Program};
use mdprogram::keys::{key_name, pad_name, Keymap, ACTIONS};
use mdui::thousands;

const STRONG: char = '\u{1}';
const KEY: char = '\u{2}';

pub fn strong(words: &str) -> String {
    format!("{STRONG}{words}{STRONG}")
}

/// A game's own text, whose bold words stand in `<b>`.
pub fn marked(text: &str) -> String {
    let mark = STRONG.to_string();
    text.replace("<b>", &mark).replace("</b>", &mark)
}

pub fn key(name: &str) -> String {
    format!("{KEY}{name}{KEY}")
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Span<'t> {
    Plain(&'t str),
    Strong(&'t str),
    Key(&'t str),
}

/// The pieces of a sentence made with `strong` and `key`.
pub fn spans(text: &str) -> impl Iterator<Item = Span<'_>> {
    let mut rest = text;
    std::iter::from_fn(move || {
        let mark = rest.chars().next()?;
        if mark == STRONG || mark == KEY {
            let (inside, after) = rest[1..].split_once(mark).unwrap_or((&rest[1..], ""));
            rest = after;
            return Some(if mark == KEY { Span::Key(inside) } else { Span::Strong(inside) });
        }
        let end = rest.find([STRONG, KEY]).unwrap_or(rest.len());
        let (plain, after) = rest.split_at(end);
        rest = after;
        Some(Span::Plain(plain))
    })
}

const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/// Days since a fixed day, for telling yesterday from the day before.
fn day_number(at: Local) -> i64 {
    let (year, month) = if at.month > 2 { (at.year, at.month) } else { (at.year - 1, at.month + 12) };
    let year = i64::from(year);
    365 * year + year.div_euclid(4) - year.div_euclid(100) + year.div_euclid(400) + i64::from((153 * (month - 3) + 2) / 5 + at.day)
}

fn days_ago(at: Local, now: Local) -> i64 {
    day_number(now) - day_number(at)
}

fn month(at: Local) -> &'static str {
    MONTHS[(at.month.clamp(1, 12) - 1) as usize]
}

/// "Today 14:05", "Yesterday 09:30", "3 Nov 21:10", with the year if it is not this one.
pub fn saved_when(program: &dyn Program, ms: u64) -> String {
    let (at, now) = (program.local(ms), program.local(program.now()));
    let time = format!("{:02}:{:02}", at.hour, at.minute);
    match days_ago(at, now) {
        0 => format!("Today {time}"),
        1 => format!("Yesterday {time}"),
        _ if at.year == now.year => format!("{} {} {time}", at.day, month(at)),
        _ => format!("{} {} {} {time}", at.day, month(at), at.year),
    }
}

/// The same for the narrow cells of a second screen: "14:05", "Yesterday 09:30", "3 Nov 21:10", "3 Nov 2025".
pub fn saved_short(program: &dyn Program, ms: u64) -> String {
    let (at, now) = (program.local(ms), program.local(program.now()));
    let time = format!("{:02}:{:02}", at.hour, at.minute);
    match days_ago(at, now) {
        0 => time,
        1 => format!("Yesterday {time}"),
        _ if at.year == now.year => format!("{} {} {time}", at.day, month(at)),
        _ => format!("{} {} {}", at.day, month(at), at.year),
    }
}

/// "1 game file", "1,234 game files"
pub fn many(n: usize, one: &str) -> String {
    format!("{} {one}{}", thousands(n), if n == 1 { "" } else { "s" })
}

/// The controller button of an action, or "".
pub fn pad_for(action: &str, map: &Keymap, duo_letters: bool) -> String {
    map.codes(action).next().map_or_else(String::new, |code| pad_name(code, duo_letters))
}

pub fn keys_for(action: &str, map: &Keymap) -> Vec<String> {
    map.codes(action).map(key_name).collect()
}

/// The direction of the right stick that also does this action, or "".
pub fn stick_for(action: &str, game: &Game) -> String {
    let way = game.right_stick.iter().find(|(_, button)| *button == action);
    way.map_or_else(String::new, |(way, _)| format!("Right stick {way}"))
}

/// What a button does in this game, if the game says so.
pub fn does_here<'g>(button: &str, game: &'g Game) -> Option<&'g str> {
    game.button_names.iter().find(|(b, _)| *b == button).map(|(_, does)| does.as_str())
}

/// Whether the game itself knows a button of this name.
pub fn has_letter(action: &str, game: &Game) -> bool {
    !["X", "Y", "Z", "Mode"].contains(&action) || game.six_button && !game.app_buttons.contains(&action)
}

/// "Use item (MD C)" where the game names it, with the Mega Drive's button, else the action's own name. A game on the
/// three-button pad has no X, Y, Z or Mode, so what the app puts there stands with its own words; so does what the app
/// itself does on one of them in any game.
pub fn action_name(action: &str, game: &Game) -> String {
    match does_here(action, game) {
        Some(does) if !has_letter(action, game) => does.into(),
        Some(does) => format!("{does} (MD {action})"),
        None => ACTIONS.iter().find(|(a, _)| *a == action).map_or(action, |(_, name)| name).into(),
    }
}
