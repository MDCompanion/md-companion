// SPDX-License-Identifier: GPL-3.0-only
//! Drawing helpers that the pages share, and the actions of everything that can be pressed.

use crate::rows::Block;
use crate::words::{spans, Span};
use mdui::{when, Page, Pen};

/// What a touch or a click lands on.
#[derive(Clone, Debug, PartialEq)]
pub enum Act {
    /// A card, which blocks presses on what is under it.
    Card,
    /// Beside the menu.
    Outside,
    Text,
    Back,
    Close,
    Tab(usize),
    Foot(usize),
    Row(usize),
    Step(usize, bool),
    Cell(usize, usize),
    Drawing(usize, usize),
    Game(usize),
    Category(&'static str),
    Letter(char),
    Key(usize, usize),
    Search,
    CloseSearch,
    Sort,
    Add,
    ListMenu,
    /// A line of a page outside a game, or of a dialog.
    Line(usize),
}

pub type Out<'a> = Page<'a, Act>;

/// A sentence with its bold words and keys.
pub fn sentence(p: &mut Out, text: &str) {
    for span in spans(text) {
        match span {
            Span::Plain(words) => p.text(words),
            Span::Strong(words) => p.say("b", &[], words),
            Span::Key(words) => p.say("span", &["key"], words),
        }
    }
}

pub fn blocks(p: &mut Out, text: &[Block]) {
    for block in text {
        match block {
            Block::Words(words) => p.el("p", &[], |p| sentence(p, words)),
            Block::Small(words) => p.el("p", &["small"], |p| sentence(p, words)),
            Block::Table(lines, with_keys) => p.el("div", &["table"], |p| {
                for (n, [what, keys, button]) in lines.iter().enumerate() {
                    p.el("div", &["tr", when(n == 0, "th"), when(!with_keys, "two")], |p| {
                        p.el("div", &["what"], |p| p.text(what));
                        if *with_keys {
                            p.el("div", &[], |p| sentence(p, keys));
                        }
                        p.el("div", &[], |p| p.text(button));
                    });
                }
            }),
        }
    }
}

/// The legend: buttons with what they do, or text alone.
pub fn controls(p: &mut Out, controls: &[(Vec<String>, String)]) {
    for (n, (buttons, does)) in controls.iter().enumerate() {
        p.el("div", &["does"], |p| {
            for button in buttons {
                p.say("div", &["kbd"], button);
            }
            if buttons.is_empty() && n > 0 {
                p.say("div", &[], "·");
            }
            p.say("div", &[], does);
        });
    }
}

#[derive(Clone, Copy)]
pub enum Icon {
    Search,
    Lines,
    Cross,
    Tick,
}

pub fn icon(pen: &mut Pen, icon: Icon) {
    let side = pen.width.min(pen.height);
    let thick = side * 0.12;
    let at = |n: f32| n * side;
    let colour = pen.colour;
    match icon {
        Icon::Search => {
            pen.circle(at(0.4), at(0.4), at(0.33), thick, colour);
            pen.line([at(0.64), at(0.64)], [at(0.9), at(0.9)], thick, colour);
        }
        Icon::Lines => [0.25, 0.5, 0.75].map(|y| pen.line([at(0.12), at(y)], [at(0.88), at(y)], thick, colour)).into_iter().collect(),
        Icon::Cross => {
            pen.line([at(0.2), at(0.2)], [at(0.8), at(0.8)], thick, colour);
            pen.line([at(0.8), at(0.2)], [at(0.2), at(0.8)], thick, colour);
        }
        Icon::Tick => {
            pen.line([at(0.1), at(0.5)], [at(0.38), at(0.8)], thick, colour);
            pen.line([at(0.38), at(0.8)], [at(0.9), at(0.2)], thick, colour);
        }
    }
}
