// SPDX-License-Identifier: GPL-3.0-only
//! Style rules, and the style each element gets from them.
//!
//! The notation is a small subset of CSS: tags, classes, `*`, `>` and `:not(.x)` in selectors, custom properties with
//! `var()`, and `calc()` without percentages. The cascade is as on the web, by specificity and then by order. Anything
//! else is an error when the rules are read, or is listed in `Sheet::faults` when the value is first used.
//!
//! An element's style depends only on its own names and those of its ancestors, so it is computed once for each such path
//! and cached.

use crate::look::contrast;
use crate::shape::Colour;
use std::collections::HashMap;
use std::fmt;
use std::hash::{BuildHasherDefault, Hasher};
use std::rc::Rc;
use taffy::prelude::*;
use taffy::style::{GridTemplateComponent, TrackSizingFunction};
use taffy::{BoxSizing, Overflow, Point};

/// What in a style sheet could not be read.
#[derive(Debug, Clone, PartialEq)]
pub struct SheetError(pub String);

impl fmt::Display for SheetError {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(f, "style sheet: {}", self.0)
    }
}

impl std::error::Error for SheetError {}

/// How an element takes part in the layout.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Flow {
    /// In the line, with the text around it.
    Inline,
    /// In the line, but one piece with its own padding: `inline-block`.
    Piece,
    /// A box of its own.
    Block,
    /// No box: its children belong to its parent.
    Contents,
    /// Not shown.
    None,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Side {
    Start,
    Middle,
    End,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum LineHeight {
    Normal,
    Times(f32),
    Pixels(f32),
}

/// An element's computed style.
#[derive(Clone, Debug)]
pub(crate) struct Computed {
    pub place: Style,
    pub flow: Flow,
    pub colour: Colour,
    /// `colour` as the rules set it, and whether that was a fixed colour, which a look may shade.
    asked: Colour,
    fixed: bool,
    /// The nearest background behind the words that is not see-through.
    ground: Colour,
    pub back: Colour,
    pub border: Colour,
    pub round: f32,
    pub opacity: f32,
    pub scrolls: bool,
    /// A list that opens at its end, and stays as far from it while it grows: `overflow-y: auto end`.
    pub from_end: bool,
    pub clips: bool,
    /// Edge width in pixels of the game's window frame drawn as the background, 0 for none.
    pub frame: f32,
    pub size: f32,
    pub bold: bool,
    pub game_letters: bool,
    pub line: LineHeight,
    pub side: Side,
    pub wrap: bool,
    /// Width available to a single word in a game font, in screen pixels.
    pub fit_word: Option<f32>,
    /// Text that does not fit ends in an ellipsis.
    pub ellipsis: bool,
    /// `line-clamp`: the most lines, 0 for any number.
    pub lines: u16,
    pub dotted: bool,
    vars: Rc<Vars>,
}

type Vars = Vec<(String, String)>;

impl Computed {
    fn root(vars: Vars, size: f32) -> Self {
        Computed {
            place: Style { box_sizing: BoxSizing::ContentBox, display: Display::Block, ..Style::DEFAULT },
            flow: Flow::Block,
            colour: [255, 255, 255, 255],
            asked: [255; 4],
            fixed: false,
            ground: [0; 4],
            back: [0; 4],
            border: [0; 4],
            round: 0.0,
            opacity: 1.0,
            scrolls: false,
            from_end: false,
            clips: false,
            frame: 0.0,
            size,
            bold: false,
            game_letters: false,
            line: LineHeight::Normal,
            side: Side::Start,
            wrap: true,
            fit_word: None,
            ellipsis: false,
            lines: 0,
            dotted: false,
            vars: Rc::new(vars),
        }
    }

    /// The style a child begins with: text properties and custom properties are inherited, box properties are not.
    fn child(&self) -> Self {
        Computed {
            place: Style { box_sizing: BoxSizing::ContentBox, display: Display::Block, ..Style::DEFAULT },
            flow: Flow::Block,
            back: [0; 4],
            border: self.colour,
            round: 0.0,
            opacity: 1.0,
            scrolls: false,
            from_end: false,
            clips: false,
            frame: 0.0,
            ellipsis: false,
            lines: 0,
            dotted: false,
            vars: self.vars.clone(),
            ..*self
        }
    }
}

#[derive(Debug, Default, Clone)]
struct Compound {
    tag: Option<String>,
    classes: Vec<String>,
    not: Vec<String>,
    /// Followed by `>`: it must be the parent of the next one, not just an ancestor.
    parent: bool,
}

#[derive(Debug)]
struct Rule {
    /// The compounds from the outermost to the element itself.
    path: Vec<Compound>,
    weight: (u32, u32),
    sets: Rc<Vec<(String, String)>>,
}

/// One element on a path of elements.
struct Element {
    parent: Option<u32>,
    tag: String,
    classes: Vec<String>,
}

pub(crate) struct Sheet {
    rules: Vec<Rule>,
    elements: Vec<Element>,
    styles: Vec<Computed>,
    known: HashMap<(u32, u64), u32, BuildHasherDefault<Mix>>,
    /// Screen pixels per `px` of the rules.
    ratio: f32,
    /// The ground and the letters of the game's look, where the page wears one.
    look: Option<(Colour, Colour)>,
    /// Values that could not be read when an element first used them.
    pub faults: Vec<SheetError>,
}

/// A fast hasher for the style cache. Its keys come from the program, so it need not resist collisions.
#[derive(Default)]
pub(crate) struct Mix(u64);

impl Hasher for Mix {
    fn finish(&self) -> u64 {
        self.0
    }
    fn write(&mut self, bytes: &[u8]) {
        for &b in bytes {
            self.write_u64(b as u64);
        }
    }
    fn write_u32(&mut self, n: u32) {
        self.write_u64(n as u64);
    }
    fn write_u64(&mut self, n: u64) {
        self.0 = (self.0.rotate_left(5) ^ n).wrapping_mul(0x517c_c1b7_2722_0a95);
    }
}

/// The tags' default styles, as in a browser.
const TAGS: &str = "
span, b, i, u, em, small, img { display: inline; }
b { font-weight: bold; }
button { display: flex; flex-direction: column; justify-content: center; text-align: center; }
";

impl Sheet {
    /// Parses the style sheets in `texts`; the number with each is added to the class specificity of its rules. `vars` are
    /// custom properties for all elements.
    pub fn read(texts: &[(u32, &str)], vars: &[(String, String)], ratio: f32, size: f32) -> Result<Sheet, SheetError> {
        let mut rules = Vec::new();
        for (more, text) in [(0, TAGS)].iter().chain(texts) {
            read_rules(text, *more, &mut rules)?;
        }
        rules.sort_by_key(|r| r.weight);
        Ok(Sheet {
            rules,
            elements: vec![Element { parent: None, tag: String::new(), classes: Vec::new() }],
            styles: vec![Computed::root(vars.to_vec(), size)],
            known: HashMap::default(),
            ratio,
            look: None,
            faults: Vec::new(),
        })
    }

    /// For a page in a game's look: a fixed `color` is shaded where it does not read on what is behind the words, the
    /// look's `ground` or a nearer background. Call before the first style is computed.
    pub fn readable(&mut self, ground: Colour, words: Colour) {
        self.look = Some((ground, words));
        self.styles[0].ground = ground;
    }

    pub fn style(&self, id: u32) -> &Computed {
        &self.styles[id as usize]
    }

    /// The style of an element with these names inside the element of style `parent`.
    pub fn find(&mut self, parent: u32, tag: &str, names: &[&str]) -> u32 {
        let mut hash = Mix::default();
        for text in std::iter::once(&tag).chain(names) {
            // Names given one by one or in one string make the same element.
            if text.is_empty() {
                continue;
            }
            text.bytes().for_each(|b| hash.write_u64(b as u64));
            hash.write_u64(b' ' as u64);
        }
        let key = (parent, hash.finish());
        if let Some(&id) = self.known.get(&key) {
            return id;
        }
        let id = self.elements.len() as u32;
        let classes = names.iter().flat_map(|n| n.split_ascii_whitespace()).map(str::to_string).collect();
        self.elements.push(Element { parent: Some(parent), tag: tag.to_string(), classes });
        let style = self.compute(id, parent);
        self.styles.push(style);
        self.known.insert(key, id);
        id
    }

    fn matches(&self, path: &[Compound], id: u32) -> bool {
        let Some((last, outer)) = path.split_last() else { return true };
        let element = &self.elements[id as usize];
        let has = |c: &String| element.classes.contains(c);
        let fits = last.tag.as_ref().is_none_or(|t| *t == element.tag) && last.classes.iter().all(has) && !last.not.iter().any(has);
        if !fits || outer.is_empty() {
            return fits;
        }
        let only_parent = outer[outer.len() - 1].parent;
        let mut at = element.parent;
        while let Some(up) = at {
            if self.matches(outer, up) {
                return true;
            }
            if only_parent {
                return false;
            }
            at = self.elements[up as usize].parent;
        }
        false
    }

    fn compute(&mut self, id: u32, parent: u32) -> Computed {
        let sets: Vec<_> = self.rules.iter().filter(|r| self.matches(&r.path, id)).map(|r| r.sets.clone()).collect();
        let outer = self.styles[parent as usize].clone();
        let mut style = outer.child();
        let all = || sets.iter().flat_map(|s| s.iter());
        // Custom properties first, then the font size, because other values depend on them.
        for (name, value) in all().filter(|(n, _)| n.starts_with("--")) {
            let vars = Rc::make_mut(&mut style.vars);
            vars.retain(|(n, _)| n != name);
            vars.push((name.clone(), value.clone()));
        }
        let ratio = self.ratio;
        let mut faults = Vec::new();
        let mut set = |style: &mut Computed, name: &str, value: &str| {
            let done = substitute_vars(value, &style.vars, 0).and_then(|v| apply(style, &outer, ratio, name, v.trim()));
            if let Err(why) = done {
                faults.push(SheetError(format!("{name}: {value}: {why}")));
            }
        };
        for (name, value) in all().filter(|(n, _)| n == "font-size") {
            set(&mut style, name, value);
        }
        for (name, value) in all().filter(|(n, _)| n != "font-size" && !n.starts_with("--")) {
            set(&mut style, name, value);
        }
        if let Some((_, value)) = all().filter(|(n, _)| n == "color").last() {
            (style.asked, style.fixed) = (style.colour, colour(value).is_some());
        }
        if style.back[3] == 255 {
            style.ground = style.back;
        }
        if let (Some((window, words)), true) = (self.look, style.fixed) {
            // On a plate of its own the shade goes to white or black, whichever stands out more there.
            let (ground, black, white) = (style.ground, [0, 0, 0, 255], [255; 4]);
            let words = match ground {
                g if g == window => words,
                g if contrast(g, black) > contrast(g, white) => black,
                _ => white,
            };
            style.colour = crate::look::readable(style.asked, ground, words);
        }
        self.faults.extend(faults);
        style
    }
}

fn read_rules(text: &str, more: u32, rules: &mut Vec<Rule>) -> Result<(), SheetError> {
    let mut plain = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find("/*") {
        plain.push_str(&rest[..at]);
        let end = rest[at..].find("*/").ok_or_else(|| SheetError("a comment without an end".into()))?;
        rest = &rest[at + end + 2..];
    }
    plain.push_str(rest);
    for block in plain.split_inclusive('}') {
        if block.trim().is_empty() {
            continue;
        }
        let (selectors, body) = block
            .strip_suffix('}')
            .and_then(|b| b.split_once('{'))
            .ok_or_else(|| SheetError(format!("no rule: {}", block.trim())))?;
        let mut sets = Vec::new();
        for one in body.split(';').map(str::trim).filter(|s| !s.is_empty()) {
            let (name, value) = one.split_once(':').ok_or_else(|| SheetError(format!("no value: {one}")))?;
            sets.push((name.trim().to_string(), value.trim().to_string()));
        }
        let sets = Rc::new(sets);
        for selector in selectors.split(',') {
            let path = read_selector(selector).ok_or_else(|| SheetError(format!("selector: {}", selector.trim())))?;
            let classes = path.iter().map(|c| c.classes.len() + c.not.len()).sum::<usize>() as u32;
            let tags = path.iter().filter(|c| c.tag.is_some()).count() as u32;
            rules.push(Rule { path, weight: (more + classes, tags), sets: sets.clone() });
        }
    }
    Ok(())
}

fn read_selector(text: &str) -> Option<Vec<Compound>> {
    let mut path: Vec<Compound> = Vec::new();
    for part in text.split_ascii_whitespace() {
        if part == ">" {
            path.last_mut()?.parent = true;
            continue;
        }
        let mut one = Compound::default();
        let mut rest = part;
        if let Some(after) = rest.strip_prefix('*') {
            rest = after;
        }
        while !rest.is_empty() {
            let (kind, body) = if let Some(b) = rest.strip_prefix(":not(.") {
                (2, b)
            } else if let Some(b) = rest.strip_prefix('.') {
                (1, b)
            } else {
                (0, rest)
            };
            let end = body.find(|c: char| !(c.is_ascii_alphanumeric() || c == '-' || c == '_')).unwrap_or(body.len());
            let (name, after) = body.split_at(end);
            if name.is_empty() || (kind == 0 && one.tag.is_some()) {
                return None;
            }
            rest = after;
            match kind {
                0 => one.tag = Some(name.to_string()),
                1 => one.classes.push(name.to_string()),
                _ => {
                    one.not.push(name.to_string());
                    rest = rest.strip_prefix(')')?;
                }
            }
        }
        path.push(one);
    }
    (!path.is_empty() && !path[path.len() - 1].parent).then_some(path)
}

type Read<T> = Result<T, String>;

/// Replaces each `var(...)` with the value of the custom property.
fn substitute_vars(value: &str, vars: &Vars, depth: u32) -> Read<String> {
    let Some(at) = value.find("var(") else { return Ok(value.to_string()) };
    if depth > 16 {
        return Err("custom properties refer to each other in a circle".into());
    }
    let inside = &value[at + 4..];
    let mut open = 1;
    let end = inside
        .find(|c| {
            open += i32::from(c == '(') - i32::from(c == ')');
            open == 0
        })
        .ok_or("var( without )")?;
    let (name, other) = inside[..end].split_once(',').map_or((&inside[..end], None), |(n, o)| (n, Some(o)));
    let own = vars.iter().find(|(n, _)| n == name.trim()).map(|(_, v)| v.as_str());
    let found = own.or(other).ok_or_else(|| format!("{} is not set", name.trim()))?;
    substitute_vars(&format!("{}{}{}", &value[..at], found.trim(), &inside[end + 1..]), vars, depth + 1)
}

/// A number, already converted to pixels where it had a unit of length.
#[derive(Clone, Copy, PartialEq)]
enum Amount {
    Plain(f32),
    Pixels(f32),
    Percent(f32),
}

/// A parser for one value or `calc` expression: `2px`, `1.2em`, `50%`, `calc(3px * 1.5)`.
struct Sum<'a> {
    rest: &'a str,
    em: f32,
    ratio: f32,
}

impl Sum<'_> {
    fn eat(&mut self, c: char) -> bool {
        let found = self.rest.trim_start().strip_prefix(c);
        self.rest = found.unwrap_or(self.rest);
        found.is_some()
    }

    fn one(&mut self) -> Read<Amount> {
        self.rest = self.rest.trim_start();
        if let Some(r) = self.rest.strip_prefix("calc") {
            self.rest = r;
        }
        if self.eat('(') {
            let sum = self.sum()?;
            return if self.eat(')') { Ok(sum) } else { Err("( without )".into()) };
        }
        let sign = usize::from(self.rest.starts_with(['-', '+']));
        let digits = self.rest[sign..].find(|c: char| !(c.is_ascii_digit() || c == '.')).map_or(self.rest.len(), |n| n + sign);
        let number: f32 = self.rest[..digits].parse().map_err(|_| "no number".to_string())?;
        let unit = &self.rest[digits..];
        let length = unit.find(|c: char| !(c.is_ascii_alphabetic() || c == '%')).unwrap_or(unit.len());
        self.rest = &unit[length..];
        match &unit[..length] {
            "" => Ok(Amount::Plain(number)),
            "px" => Ok(Amount::Pixels(number * self.ratio)),
            // A screen pixel, for sizes that this crate computes itself.
            "dot" => Ok(Amount::Pixels(number)),
            "em" => Ok(Amount::Pixels(number * self.em)),
            "%" => Ok(Amount::Percent(number / 100.0)),
            other => Err(format!("unit {other}")),
        }
    }

    fn product(&mut self) -> Read<Amount> {
        let mut left = self.one()?;
        loop {
            let times = self.eat('*');
            if !times && !self.eat('/') {
                return Ok(left);
            }
            left = match (left, self.one()?, times) {
                (Amount::Plain(a), Amount::Plain(b), true) => Amount::Plain(a * b),
                (Amount::Pixels(a), Amount::Plain(b), true) | (Amount::Plain(b), Amount::Pixels(a), true) => Amount::Pixels(a * b),
                (Amount::Plain(a), Amount::Plain(b), false) => Amount::Plain(a / b),
                (Amount::Pixels(a), Amount::Plain(b), false) => Amount::Pixels(a / b),
                _ => return Err("this product has no meaning here".into()),
            };
        }
    }

    fn sum(&mut self) -> Read<Amount> {
        let mut left = self.product()?;
        loop {
            let plus = self.eat('+');
            if !plus && !self.eat('-') {
                return Ok(left);
            }
            let sign = if plus { 1.0 } else { -1.0 };
            left = match (left, self.product()?) {
                (Amount::Plain(a), Amount::Plain(b)) => Amount::Plain(a + sign * b),
                (Amount::Pixels(a), Amount::Pixels(b)) => Amount::Pixels(a + sign * b),
                _ => return Err("a sum of unlike things".into()),
            };
        }
    }
}

/// Splits at spaces that are not inside brackets.
fn words(value: &str) -> Vec<&str> {
    let mut depth = 0;
    value
        .split(|c: char| {
            depth += i32::from(c == '(') - i32::from(c == ')');
            depth == 0 && c.is_ascii_whitespace()
        })
        .filter(|w| !w.is_empty())
        .collect()
}

pub(crate) fn colour(text: &str) -> Option<Colour> {
    if let Some(hex) = text.strip_prefix('#') {
        let n = u32::from_str_radix(hex, 16).ok()?;
        return match hex.len() {
            6 => Some([(n >> 16) as u8, (n >> 8) as u8, n as u8, 255]),
            3 => Some([(n >> 8 & 15) as u8 * 17, (n >> 4 & 15) as u8 * 17, (n & 15) as u8 * 17, 255]),
            _ => None,
        };
    }
    if text == "transparent" || text == "none" {
        return Some([0; 4]);
    }
    let parts = text.strip_prefix("rgba(").or(text.strip_prefix("rgb("))?.strip_suffix(')')?;
    let numbers: Vec<f32> = parts.split(',').map(|p| p.trim().parse().ok()).collect::<Option<_>>()?;
    match numbers[..] {
        [r, g, b] => Some([r as u8, g as u8, b as u8, 255]),
        [r, g, b, a] => Some([r as u8, g as u8, b as u8, (a * 255.0).round() as u8]),
        _ => None,
    }
}

/// The four sides from one to four values, in the order top, right, bottom, left.
fn sides<T: Copy>(all: &[T]) -> Read<[T; 4]> {
    match *all {
        [a] => Ok([a; 4]),
        [a, b] => Ok([a, b, a, b]),
        [a, b, c] => Ok([a, b, c, b]),
        [a, b, c, d] => Ok([a, b, c, d]),
        _ => Err("one to four values".into()),
    }
}

fn apply(style: &mut Computed, outer: &Computed, ratio: f32, name: &str, value: &str) -> Read<()> {
    // `em` is the parent's font size for `font-size` itself, and the element's own for everything else.
    let em = if name == "font-size" { outer.size } else { style.size };
    let amount = |text: &str| -> Read<Amount> {
        let mut sum = Sum { rest: text, em, ratio };
        let found = sum.sum()?;
        if sum.rest.trim().is_empty() { Ok(found) } else { Err(format!("{} left over", sum.rest)) }
    };
    let pixels = |text: &str| match amount(text)? {
        Amount::Pixels(p) => Ok(p),
        Amount::Plain(0.0) => Ok(0.0),
        _ => Err("a length is wanted".to_string()),
    };
    let number = |text: &str| match amount(text)? {
        Amount::Plain(n) => Ok(n),
        _ => Err("a plain number is wanted".to_string()),
    };
    // A border line is a whole number of pixels, and at least one.
    let line = |text: &str| pixels(text).map(|p| if p > 0.0 { p.floor().max(1.0) } else { 0.0 });
    let size = |text: &str| -> Read<Dimension> {
        Ok(match text {
            "auto" => auto(),
            "max-content" => Dimension::max_content(),
            _ => match amount(text)? {
                Amount::Percent(p) => percent(p),
                Amount::Pixels(p) => length(p),
                Amount::Plain(0.0) => length(0.0),
                _ => return Err("a length is wanted".into()),
            },
        })
    };
    let bound = |text: &str| -> Read<LengthPercentageAuto> {
        Ok(match text {
            "auto" | "none" => auto(),
            _ => match amount(text)? {
                Amount::Percent(p) => percent(p),
                Amount::Pixels(p) => length(p),
                Amount::Plain(0.0) => length(0.0),
                _ => return Err("a length is wanted".into()),
            },
        })
    };
    let shade = |text: &str| colour(text).ok_or_else(|| "a colour is wanted".to_string());
    let place = &mut style.place;
    match name {
        "display" => {
            (style.flow, place.display) = match value {
                "block" => (Flow::Block, Display::Block),
                "flex" => (Flow::Block, Display::Flex),
                "grid" => (Flow::Block, Display::Grid),
                "inline" => (Flow::Inline, Display::Block),
                "inline-block" => (Flow::Piece, Display::Block),
                "contents" => (Flow::Contents, Display::Block),
                "none" => (Flow::None, Display::None),
                _ => return Err("not known".into()),
            }
        }
        "position" => {
            place.position = match value {
                "relative" => Position::Relative,
                "absolute" => Position::Absolute,
                "static" => Position::Static,
                _ => return Err("not known".into()),
            }
        }
        "top" => place.inset.top = bound(value)?,
        "bottom" => place.inset.bottom = bound(value)?,
        "left" => place.inset.left = bound(value)?,
        "right" => place.inset.right = bound(value)?,
        "inset" => {
            let [top, right, bottom, left] = sides(&words(value).into_iter().map(bound).collect::<Read<Vec<_>>>()?)?;
            place.inset = Rect { left, right, top, bottom };
        }
        "box-sizing" => {
            place.box_sizing = match value {
                "border-box" => BoxSizing::BorderBox,
                "content-box" => BoxSizing::ContentBox,
                _ => return Err("not known".into()),
            }
        }
        "width" => place.size.width = size(value)?,
        "height" => place.size.height = size(value)?,
        "min-width" => place.min_size.width = bound(value)?,
        "min-height" => place.min_size.height = bound(value)?,
        "max-width" => place.max_size.width = bound(value)?,
        "max-height" => place.max_size.height = bound(value)?,
        "margin" => {
            let [top, right, bottom, left] = sides(&words(value).into_iter().map(bound).collect::<Read<Vec<_>>>()?)?;
            place.margin = Rect { left, right, top, bottom };
        }
        "margin-top" => place.margin.top = bound(value)?,
        "margin-bottom" => place.margin.bottom = bound(value)?,
        "margin-left" => place.margin.left = bound(value)?,
        "margin-right" => place.margin.right = bound(value)?,
        "padding" => {
            let all = words(value).into_iter().map(pixels).collect::<Read<Vec<_>>>()?;
            let [top, right, bottom, left] = sides(&all)?.map(length);
            place.padding = Rect { left, right, top, bottom };
        }
        "padding-inline" => (place.padding.left, place.padding.right) = (length(pixels(value)?), length(pixels(value)?)),
        "padding-top" => place.padding.top = length(pixels(value)?),
        "padding-bottom" => place.padding.bottom = length(pixels(value)?),
        "padding-left" => place.padding.left = length(pixels(value)?),
        "padding-right" => place.padding.right = length(pixels(value)?),
        "border" | "border-top" | "border-bottom" | "border-left" | "border-right" => {
            let mut width = 0.0;
            for part in words(value) {
                match part {
                    "none" => width = 0.0,
                    "solid" => {}
                    // All four sides share one colour: a page that needs two uses a second box.
                    _ => match colour(part) {
                        Some(c) => style.border = c,
                        None if part == "currentColor" => style.border = style.colour,
                        None => width = line(part)?,
                    },
                }
            }
            let wide = length(width);
            match name {
                "border-top" => place.border.top = wide,
                "border-bottom" => place.border.bottom = wide,
                "border-left" => place.border.left = wide,
                "border-right" => place.border.right = wide,
                _ => place.border = Rect { left: wide, right: wide, top: wide, bottom: wide },
            }
        }
        "border-color" | "border-top-color" => style.border = shade(value)?,
        "border-radius" => style.round = pixels(value)?,
        "background" => style.back = shade(value)?,
        "color" => style.colour = shade(value)?,
        "opacity" => style.opacity = number(value)?,
        "frame" => style.frame = if value == "none" { 0.0 } else { pixels(value)? },
        "gap" => {
            let all = words(value).into_iter().map(pixels).collect::<Read<Vec<_>>>()?;
            let (rows, columns) = match all[..] {
                [both] => (both, both),
                [rows, columns] => (rows, columns),
                _ => return Err("one or two values".into()),
            };
            place.gap = Size { width: length(columns), height: length(rows) };
        }
        "column-gap" => place.gap.width = length(pixels(value)?),
        "row-gap" => place.gap.height = length(pixels(value)?),
        "align-items" => place.align_items = items(value)?,
        "align-self" => place.align_self = Some(items(value)?),
        "align-content" => place.align_content = content(value)?,
        "justify-content" => place.justify_content = content(value)?,
        "flex-direction" => {
            place.flex_direction = match value {
                "row" => FlexDirection::Row,
                "column" => FlexDirection::Column,
                "row-reverse" => FlexDirection::RowReverse,
                "column-reverse" => FlexDirection::ColumnReverse,
                _ => return Err("not known".into()),
            }
        }
        "flex-wrap" => {
            place.flex_wrap = match value {
                "wrap" => FlexWrap::Wrap,
                "nowrap" => FlexWrap::NoWrap,
                _ => return Err("not known".into()),
            }
        }
        "flex-basis" => place.flex_basis = size(value)?,
        "flex" => {
            let (grow, shrink, basis) = match words(value)[..] {
                ["none"] => (0.0, 0.0, auto()),
                ["auto"] => (1.0, 1.0, auto()),
                [grow] => (number(grow)?, 1.0, length(0.0)),
                [grow, shrink, basis] => (number(grow)?, number(shrink)?, size(basis)?),
                _ => return Err("one or three values".into()),
            };
            (place.flex_grow, place.flex_shrink, place.flex_basis) = (grow, shrink, basis);
        }
        "grid-template-columns" => {
            let mut tracks = Vec::new();
            for word in words(value) {
                match word.strip_prefix("repeat(").and_then(|r| r.strip_suffix(')')).and_then(|r| r.split_once(',')) {
                    Some((count, each)) => {
                        let count = count.trim().parse::<usize>().map_err(|_| "how many columns".to_string())?;
                        let one = words(each).into_iter().map(|w| track(w, &pixels)).collect::<Read<Vec<_>>>()?;
                        (0..count).for_each(|_| tracks.extend(one.iter().cloned()));
                    }
                    None => tracks.push(track(word, &pixels)?),
                }
            }
            place.grid_template_columns = tracks.into_iter().map(GridTemplateComponent::Single).collect();
        }
        "grid-column" => {
            place.grid_column = match value.split_once('/') {
                Some((from, to)) => {
                    let read = |t: &str| t.trim().parse::<i16>().map_err(|_| "a line's number".to_string());
                    Line { start: line_at(read(from)?), end: line_at(read(to)?) }
                }
                None => return Err("two lines are wanted".into()),
            }
        }
        "overflow" | "overflow-y" => {
            let mut all = words(value);
            style.from_end = all.last() == Some(&"end");
            all.truncate(all.len() - usize::from(style.from_end));
            let down = *all.last().ok_or("empty")?;
            style.clips = down != "visible";
            style.scrolls = down == "auto";
            let how = if style.clips { Overflow::Hidden } else { Overflow::Visible };
            place.overflow = Point { x: how, y: how };
        }
        "font-size" => {
            style.size = match amount(value)? {
                Amount::Pixels(p) => p,
                Amount::Percent(p) => p * outer.size,
                Amount::Plain(_) => return Err("a length is wanted".into()),
            }
        }
        "font-weight" => {
            style.bold = match value {
                "bold" => true,
                "normal" => false,
                _ => number(value)? >= 600.0,
            }
        }
        "font-family" => {
            style.game_letters = match value {
                "game" => true,
                "plain" => false,
                _ => return Err("game or plain".into()),
            }
        }
        "line-height" => {
            style.line = match value {
                "normal" => LineHeight::Normal,
                _ => match amount(value)? {
                    Amount::Plain(n) => LineHeight::Times(n),
                    Amount::Pixels(p) => LineHeight::Pixels(p),
                    Amount::Percent(p) => LineHeight::Pixels(p * style.size),
                },
            }
        }
        "text-align" => {
            style.side = match value {
                "left" | "start" => Side::Start,
                "center" => Side::Middle,
                "right" | "end" => Side::End,
                _ => return Err("not known".into()),
            }
        }
        "fit-word" => style.fit_word = Some(pixels(value)?),
        "white-space" => {
            style.wrap = match value {
                "normal" => true,
                "nowrap" => false,
                _ => return Err("not known".into()),
            }
        }
        "text-overflow" => {
            style.ellipsis = match value {
                "ellipsis" => true,
                "clip" => false,
                _ => return Err("not known".into()),
            }
        }
        "line-clamp" => {
            style.lines = number(value)? as u16;
            style.ellipsis = true;
        }
        "text-decoration" => {
            style.dotted = match value {
                "underline dotted" => true,
                "none" => false,
                _ => return Err("only a dotted line".into()),
            }
        }
        _ => return Err("this property is not known".into()),
    }
    Ok(())
}

fn line_at(n: i16) -> taffy::style::GridPlacement {
    taffy::style_helpers::line(n)
}

fn items(value: &str) -> Read<AlignItems> {
    Ok(match value {
        "center" => AlignItems::CENTER,
        "stretch" => AlignItems::STRETCH,
        "start" | "flex-start" => AlignItems::START,
        "end" | "flex-end" => AlignItems::END,
        "baseline" => AlignItems::BASELINE,
        _ => return Err("not known".into()),
    })
}

fn content(value: &str) -> Read<AlignContent> {
    Ok(match value {
        "center" => AlignContent::CENTER,
        "start" | "flex-start" => AlignContent::START,
        "end" | "flex-end" => AlignContent::END,
        "space-between" => AlignContent::SPACE_BETWEEN,
        "space-around" => AlignContent::SPACE_AROUND,
        "stretch" => AlignContent::STRETCH,
        _ => return Err("not known".into()),
    })
}

/// One column of `grid-template-columns`.
fn track(word: &str, pixels: &dyn Fn(&str) -> Read<f32>) -> Read<TrackSizingFunction> {
    if let Some(parts) = word.strip_suffix("fr") {
        return Ok(fr(parts.parse::<f32>().map_err(|_| "how many parts".to_string())?));
    }
    if let Some((least, most)) = word.strip_prefix("minmax(").and_then(|r| r.strip_suffix(')')).and_then(|r| r.split_once(',')) {
        let parts = most.trim().strip_suffix("fr").and_then(|p| p.parse::<f32>().ok()).ok_or("minmax ends in fr")?;
        return Ok(minmax(length(pixels(least.trim())?), fr(parts)));
    }
    Ok(match word {
        "auto" => auto(),
        "max-content" => max_content(),
        "min-content" => min_content(),
        _ => length(pixels(word)?),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sheet(text: &str) -> Sheet {
        Sheet::read(&[(0, text)], &[("--u".into(), "8dot".into())], 2.0, 10.0).unwrap()
    }

    #[test]
    fn the_heavier_rule_wins_then_the_later() {
        let mut s = sheet(".a .b { color: #010101; } .b { color: #020202; } .c > .b { opacity: 0.5; } .b { opacity: 0.2; }");
        let a = s.find(0, "div", &["a"]);
        let b = s.find(a, "span", &["b"]);
        assert_eq!(s.style(b).colour, [1, 1, 1, 255]);
        assert_eq!(s.style(b).opacity, 0.2);
        let c = s.find(a, "div", &["c"]);
        let inner = s.find(c, "div", &["b"]);
        assert_eq!(s.style(inner).opacity, 0.5);
        assert_eq!(s.find(a, "span", &["b"]), b);
    }

    #[test]
    fn sums_units_and_custom_properties() {
        let mut s = sheet(".a { --v: calc(var(--u) * 2); font-size: 2em; padding: calc(var(--v) + 1px) 0.5em; }");
        let a = s.find(0, "div", &["a"]);
        assert!(s.faults.is_empty(), "{:?}", s.faults);
        assert_eq!(s.style(a).size, 20.0);
        assert_eq!(s.style(a).place.padding.top, length(18.0));
        assert_eq!(s.style(a).place.padding.left, length(10.0));
    }

    #[test]
    fn a_colour_with_a_meaning_is_shaded_only_where_a_look_needs_it() {
        let (black, white, green) = ([0, 0, 0, 255], [255; 4], [0x5d, 0xff, 0x8a, 255]);
        let rules = ".ready { color: #5dff8a; } .plate { color: #5dff8a; background: #000; }
            .dark { background: #000; } .glass { background: rgba(0, 0, 0, 0.5); }";
        let found = |look: Option<(Colour, Colour)>, name: &str| {
            let mut s = sheet(rules);
            if let Some((ground, words)) = look {
                s.readable(ground, words);
            }
            let id = s.find(0, "div", &[name]);
            s.style(id).colour
        };
        assert_eq!(found(None, "ready"), green);
        assert_eq!(found(Some((black, white)), "ready"), green);
        assert_eq!(found(Some((white, black)), "plate"), green);
        let [r, g, b, _] = found(Some((white, black)), "ready");
        assert!(g < green[1] && g > r && g > b);
        assert!(crate::look::contrast([r, g, b, 255], white) >= 4.5);
        // Words in an element inside a plate stand on it, also when their colour comes from outside it; a see-through
        // background is no plate.
        let inside = |outer: &str, plate: &str, inner: &str| {
            let mut s = sheet(rules);
            s.readable(white, black);
            let outer = s.find(0, "div", &[outer]);
            let plate = s.find(outer, "div", &[plate]);
            let id = s.find(plate, "span", &[inner]);
            s.style(id).colour
        };
        assert_eq!(inside("", "dark", "ready"), green);
        assert_eq!(inside("ready", "dark", ""), green);
        assert_eq!(inside("", "glass", "ready"), [r, g, b, 255]);
    }

    #[test]
    fn what_it_does_not_know_it_names() {
        assert!(Sheet::read(&[(0, "a:hover { color: #fff; }")], &[], 1.0, 10.0).is_err());
        assert!(Sheet::read(&[(0, ".a:has(.b) { color: #fff; }")], &[], 1.0, 10.0).is_err());
        let mut s = sheet(".a { float: left; } .b { width: calc(50% + 2px); } .c { color: var(--none); }");
        for name in ["a", "b", "c"] {
            s.find(0, "div", &[name]);
        }
        assert_eq!(s.faults.len(), 3);
    }
}
