// SPDX-License-Identifier: GPL-3.0-only
//! The description of a page: nested boxes, text, pictures and drawings, with style names.

use crate::letters::PictureId;
use crate::shape::Pen;
use crate::style::Sheet;
use std::ops::Range;

/// `name` when `on`, else nothing: for a style that applies only at times.
pub fn when(on: bool, name: &str) -> &str {
    if on { name } else { "" }
}

/// With separators: 1,234 and -500.
pub fn thousands(n: impl ToString) -> String {
    let digits = n.to_string();
    let mut out = String::new();
    for (i, digit) in digits.chars().enumerate() {
        if !matches!(out.as_str(), "" | "-") && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(digit);
    }
    out
}

/// Inline sizes, which follow from an element's value and not from its style, such as how far a bar is filled.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Own {
    /// Per cent of the box around it.
    pub width_percent: Option<f32>,
    pub left_percent: Option<f32>,
    /// In screen pixels.
    pub width: Option<f32>,
    pub height: Option<f32>,
}

impl Own {
    /// This percentage of the width of the box around it.
    pub fn percent(width: f32) -> Own {
        Own { width_percent: Some(width), ..Own::default() }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) enum What {
    Box,
    /// A range of the page's text.
    Words(Range<u32>),
    Picture(PictureId),
    /// Index of the page's drawing.
    Drawing(u32),
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Node {
    pub style: u32,
    /// Index of the element after the last one inside this.
    pub end: u32,
    pub what: What,
    pub own: Own,
    /// Index of the action that a press asks for; `NOTHING` for none.
    pub action: u32,
    /// It handles drags and pinches itself.
    pub grip: bool,
    /// A drawing with several things to press: `action` is the first, and `Pen::spot` says where each is.
    pub spots: bool,
    /// Decoration, which `Ui::said` leaves out.
    pub quiet: bool,
}

pub(crate) const NOTHING: u32 = u32::MAX;

pub(crate) type Drawing<'a> = Box<dyn Fn(&mut Pen) + 'a>;

/// The page being described. `A` is the type of its actions.
pub struct Page<'a, A> {
    /// None only while `part` lends it to the inner page.
    pub(crate) sheet: Option<&'a mut Sheet>,
    pub(crate) nodes: Vec<Node>,
    pub(crate) text: String,
    pub(crate) actions: Vec<A>,
    pub(crate) drawings: Vec<Drawing<'a>>,
    /// The style of the element being filled.
    pub(crate) within: u32,
}

impl<'a, A> Page<'a, A> {
    fn node(&mut self, tag: &str, names: &[&str], own: Own, what: What, action: u32, inside: impl FnOnce(&mut Self)) {
        let style = self.sheet.as_mut().map_or(0, |sheet| sheet.find(self.within, tag, names));
        let at = self.nodes.len();
        self.nodes.push(Node { style, end: 0, what, own, action, grip: false, spots: false, quiet: false });
        let outer = std::mem::replace(&mut self.within, style);
        inside(self);
        self.within = outer;
        self.nodes[at].end = self.nodes.len() as u32;
    }

    /// An element with others in it. As in HTML, `div` and `p` are boxes, `span` and `b` are inline.
    pub fn el(&mut self, tag: &str, names: &[&str], inside: impl FnOnce(&mut Self)) {
        self.node(tag, names, Own::default(), What::Box, NOTHING, inside);
    }

    /// An element with a size of its own.
    pub fn sized(&mut self, tag: &str, names: &[&str], own: Own, inside: impl FnOnce(&mut Self)) {
        self.node(tag, names, own, What::Box, NOTHING, inside);
    }

    /// An element that can be pressed, by touch or with a controller.
    pub fn press(&mut self, tag: &str, names: &[&str], action: A, inside: impl FnOnce(&mut Self)) {
        self.press_sized(tag, names, Own::default(), action, inside);
    }

    /// As `press`, with a size of its own.
    pub fn press_sized(&mut self, tag: &str, names: &[&str], own: Own, action: A, inside: impl FnOnce(&mut Self)) {
        self.actions.push(action);
        self.node(tag, names, own, What::Box, self.actions.len() as u32 - 1, inside);
    }

    pub fn button(&mut self, names: &[&str], action: A, inside: impl FnOnce(&mut Self)) {
        self.press("button", names, action, inside);
    }

    /// A part of the page with its own type of actions, which `means` converts.
    pub fn part<B>(&mut self, write: impl FnOnce(&mut Page<'a, B>), means: impl Fn(B) -> A) {
        let from = self.nodes.len();
        let mut part = Page {
            sheet: self.sheet.take(),
            nodes: std::mem::take(&mut self.nodes),
            text: std::mem::take(&mut self.text),
            actions: Vec::new(),
            drawings: std::mem::take(&mut self.drawings),
            within: self.within,
        };
        write(&mut part);
        let before = self.actions.len() as u32;
        part.nodes[from..].iter_mut().filter(|n| n.action != NOTHING).for_each(|n| n.action += before);
        self.actions.extend(part.actions.into_iter().map(means));
        (self.sheet, self.nodes, self.text, self.drawings) = (part.sheet, part.nodes, part.text, part.drawings);
    }

    /// Text directly in the element being filled.
    pub fn text(&mut self, words: &str) {
        if words.is_empty() {
            return;
        }
        let from = self.text.len() as u32;
        self.text.push_str(words);
        let what = What::Words(from..self.text.len() as u32);
        self.nodes.push(Node { style: self.within, end: self.nodes.len() as u32 + 1, what, own: Own::default(), action: NOTHING, grip: false, spots: false, quiet: false });
    }

    /// An element that holds only text.
    pub fn say(&mut self, tag: &str, names: &[&str], words: &str) {
        self.el(tag, names, |p| p.text(words));
    }

    /// A picture of `width` by `height` screen pixels. In a line of text it is centred on the letters.
    pub fn picture(&mut self, names: &[&str], picture: PictureId, width: f32, height: f32) {
        let own = Own { width: Some(width), height: Some(height), ..Own::default() };
        self.node("img", names, own, What::Picture(picture), NOTHING, |_| {});
    }

    /// A custom drawing, as large as its style says.
    pub fn drawing(&mut self, names: &[&str], draw: impl Fn(&mut Pen) + 'a) {
        self.drawings.push(Box::new(draw));
        let what = What::Drawing(self.drawings.len() as u32 - 1);
        self.node("canvas", names, Own::default(), what, NOTHING, |_| {});
    }

    /// A drawing that is only decoration, such as a star before a goal.
    pub fn ornament(&mut self, names: &[&str], draw: impl Fn(&mut Pen) + 'a) {
        let at = self.nodes.len();
        self.drawing(names, draw);
        self.nodes[at].quiet = true;
    }

    /// A drawing with several things to press: `Pen::spot` places each of `actions` by its index.
    pub fn board(&mut self, names: &[&str], actions: impl IntoIterator<Item = A>, draw: impl Fn(&mut Pen) + 'a) {
        let (at, first) = (self.nodes.len(), self.actions.len() as u32);
        self.actions.extend(actions);
        self.drawing(names, draw);
        let own = &mut self.nodes[at];
        (own.action, own.spots) = (first, true);
    }

    /// A drawing that is dragged and pinched: `Did::Moved` and `Did::Tapped` report it with this action.
    pub fn grip(&mut self, names: &[&str], action: A, draw: impl Fn(&mut Pen) + 'a) {
        let at = self.nodes.len();
        self.actions.push(action);
        self.drawing(names, draw);
        let own = &mut self.nodes[at];
        (own.action, own.grip) = (self.actions.len() as u32 - 1, true);
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_minus_is_no_digit() {
        assert_eq!([-1234, -500, 0, 999, 1000].map(super::thousands), ["-1,234", "-500", "0", "999", "1,000"]);
    }
}
