// SPDX-License-Identifier: GPL-3.0-only
//! One screen that shows a page.

use crate::input::{Gesture, Input, Lifted, Tap, Way};
use crate::letters::{Atlas, GlyphCache, PictureId};
use crate::look::{Look, RULES};
use crate::page::{Node, Page, What, NOTHING};
use crate::paint::Painter;
use crate::place::Places;
use crate::shape::{fill, Colour, List, Shape, ROUND};
use crate::style::{Flow, Sheet, SheetError};
use taffy::Size;

/// The surface pages are drawn on.
#[derive(Clone, Copy, Debug)]
pub struct Screen {
    pub width: f32,
    pub height: f32,
    /// Pixels in a layout unit, `--mm` or `--u` in the styles.
    pub unit: f32,
    /// Pixels per `px` of the styles.
    pub ratio: f32,
}

/// How far a finger may roll on what it presses, in layout units; less than any page takes for a swipe.
const ROLL: f32 = 6.0;
/// How far it must go before it moves a list.
const SLIP: f32 = 2.5;

/// The result of a touch, the wheel or the pad.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Did<A> {
    Nothing,
    /// The page must be shown again: a list or the focus moved.
    Again,
    Pressed(A),
    /// An item that handles drags itself was tapped.
    Tapped(A, Tap),
    /// An item that handles drags itself (`Page::grip`) was moved.
    Moved(A, Gesture),
    /// A finger was moved this far across the page.
    Swept([f32; 2]),
}

/// The controller's focus: the action it is on, and which of the targets with that action.
type Focus<A> = Option<(A, usize)>;

/// A list of a page, and how far it is scrolled.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Scrolled {
    pub top: f32,
    pub bottom: f32,
    /// Scroll offset in pixels, and its maximum.
    pub at: f32,
    pub hidden: f32,
}

/// How many page layouts are kept.
const KEPT: usize = 8;

pub struct Ui<A> {
    screen: Screen,
    sheet: Sheet,
    cache: GlyphCache,
    /// Layouts of the pages shown last, the newest first: a page that comes back is not laid out anew.
    pub(crate) places: Vec<Places>,
    list: List,
    input: Input,
    actions: Vec<A>,
    focus: Focus<A>,
    focus_colour: Colour,
    /// The memory of the last description, for reuse.
    spare: (Vec<Node>, String),
    /// The text written in drawings, each with the index of the drawing's element.
    written: Vec<(u32, String)>,
}

/// Access to the atlas that does not depend on the type of the pages' actions.
pub trait Album {
    fn add(&mut self, width: usize, height: usize, pixel: &dyn Fn(usize, usize) -> Colour) -> PictureId;
    /// Replaces a picture with another of the same size.
    fn repaint(&mut self, picture: PictureId, pixel: &dyn Fn(usize, usize) -> Colour);
}

impl<A: Clone + PartialEq> Album for Ui<A> {
    fn add(&mut self, width: usize, height: usize, pixel: &dyn Fn(usize, usize) -> Colour) -> PictureId {
        self.add_picture(width, height, pixel)
    }

    fn repaint(&mut self, picture: PictureId, pixel: &dyn Fn(usize, usize) -> Colour) {
        self.cache.atlas.repaint(picture, pixel);
    }
}

impl<A: Clone + PartialEq> Ui<A> {
    /// A screen for pages with the rules `styles`. `dress` is used only with a look: the sizes of text and of headings in
    /// layout units, and the game's own rules.
    pub fn new(screen: Screen, look: Option<Look>, styles: &[&str], dress: (f32, f32, &str)) -> Result<Self, SheetError> {
        let mut vars = vec![("--mm".to_string(), format!("{}dot", screen.unit)), ("--u".to_string(), format!("{}dot", screen.unit))];
        let mut texts: Vec<(u32, &str)> = styles.iter().map(|s| (0, *s)).collect();
        if let Some(look) = &look {
            vars.extend(look.vars(screen.unit, dress.0, dress.1));
            // The look's rules outrank the pages' own.
            texts.extend([(2, RULES), (2, dress.2)]);
        }
        let focus_colour = look.as_ref().map_or([255; 4], |l| l.text);
        let mut sheet = Sheet::read(&texts, &vars, screen.ratio, 4.5 * screen.unit)?;
        if let Some(look) = &look {
            sheet.readable(look.back, look.text);
        }
        Ok(Ui {
            screen,
            sheet,
            cache: GlyphCache::new(look),
            places: Vec::new(),
            list: List::default(),
            input: Input::default(),
            actions: Vec::new(),
            focus: None,
            focus_colour,
            spare: Default::default(),
            written: Vec::new(),
        })
    }

    /// Puts a picture in the atlas, to be used on any page from now on.
    pub fn add_picture(&mut self, width: usize, height: usize, pixel: impl Fn(usize, usize) -> Colour) -> PictureId {
        self.cache.picture(width, height, pixel)
    }

    /// Describes a page, lays it out and turns it into shapes, which `list` returns. The first time is slowest, because
    /// styles and glyphs are cached then: show a page once while a game loads, and it opens at once later.
    pub fn show<'a>(&'a mut self, describe: impl FnOnce(&mut Page<'a, A>)) {
        let Ui { screen, sheet, cache, places, list, input, actions, focus, focus_colour, spare, written } = self;
        let (mut nodes, mut text) = std::mem::take(spare);
        nodes.clear();
        text.clear();
        actions.clear();
        // The page borrows the styles only while it is described.
        let mut page = Page { sheet: Some(sheet), nodes, text, actions: std::mem::take(actions), drawings: Vec::new(), within: 0 };
        describe(&mut page);
        let Page { sheet: Some(sheet), mut nodes, mut text, actions: asked, drawings, .. } = page else {
            unreachable!("a part gives the styles back")
        };
        *actions = asked;
        match places.iter().position(|p| p.fits(&nodes)) {
            Some(at) => places[..=at].rotate_right(1),
            None => {
                places.truncate(KEPT - 1);
                places.insert(0, Places::new());
            }
        }
        let places = &mut places[0];
        places.update(&mut nodes, &mut text, sheet, cache, Size { width: screen.width, height: screen.height });
        *spare = (nodes, text);
        list.clear();
        written.clear();
        input.start();
        let all = [0, 0, screen.width as i32, screen.height as i32];
        if !places.boxes.is_empty() {
            Painter { places, sheet, cache, written, drawings: &drawings, list, input, ratio: screen.ratio }.draw(0, [0.0; 2], all, 1.0);
        }
        if let Some(target) = focused(input, actions, focus).map(|t| input.targets[t]) {
            let [x, y, w, h] = target.rect;
            let thick = (1.4 * screen.ratio).ceil();
            let to = [x - thick, y - thick, w + 2.0 * thick, h + 2.0 * thick];
            let clip = [target.clip[0] - thick as i32, target.clip[1], target.clip[2] + thick as i32, target.clip[3]];
            list.push(clip, Shape { kind: ROUND, thick, ..fill(to, *focus_colour) });
        }
        list.cull(all);
    }

    pub fn screen(&self) -> Screen {
        self.screen
    }

    pub fn list(&self) -> &List {
        &self.list
    }

    pub fn atlas(&self) -> &Atlas {
        &self.cache.atlas
    }

    /// The shapes, and the atlas they use, for drawing.
    pub fn drawn(&mut self) -> (&List, &mut Atlas) {
        (&self.list, &mut self.cache.atlas)
    }

    /// Whether something did not fit in the atlas, and so is not drawn.
    pub fn is_full(&self) -> bool {
        self.cache.atlas.full
    }

    /// Empties the atlas. Every picture must be added again; glyphs are made again as they are used.
    pub fn empty_atlas(&mut self) {
        self.cache = GlyphCache::new(self.cache.look.take());
        self.places.clear();
    }

    /// Style values that could not be read, each once.
    pub fn faults(&self) -> &[SheetError] {
        &self.sheet.faults
    }

    /// The contents of the page last shown, a line for each item in order: words, pictures with what is written on them,
    /// and what can be pressed with its contents.
    pub fn said(&self) -> String {
        let Some(places) = self.places.first() else { return String::new() };
        let (nodes, text) = (places.nodes(), places.text());
        let mut out = String::new();
        let mut pressed: Vec<u32> = Vec::new();
        let mut i = 0;
        while let Some(node) = nodes.get(i) {
            pressed.retain(|&end| (i as u32) < end);
            let mut line = |depth: usize, words: &str| {
                out.extend(std::iter::repeat_n("  ", depth));
                out.push_str(words);
                out.push('\n');
            };
            if !matches!(node.what, What::Words(_)) && self.sheet.style(node.style).flow == Flow::None {
                i = node.end as usize;
                continue;
            }
            if node.action != NOTHING {
                line(pressed.len(), "press");
                pressed.push(node.end);
            }
            match &node.what {
                What::Words(at) => {
                    let words: Vec<&str> = text[at.start as usize..at.end as usize].split_whitespace().collect();
                    if !words.is_empty() {
                        line(pressed.len(), &format!("words {}", quoted(&words.join(" "))));
                    }
                }
                What::Drawing(_) if node.quiet => {}
                What::Box => {}
                What::Picture(_) => line(pressed.len(), "picture"),
                What::Drawing(_) => {
                    line(pressed.len(), "picture");
                    self.written.iter().filter(|w| w.0 == i as u32).for_each(|w| line(pressed.len(), &format!("drawn {}", quoted(&w.1))));
                }
            }
            i += 1;
        }
        out
    }

    pub fn finger_down(&mut self, number: u32, x: f32, y: f32, seconds: f64) {
        self.focus = None;
        self.input.down(number, [x, y], seconds);
    }

    pub fn finger_move(&mut self, number: u32, x: f32, y: f32, seconds: f64) -> Did<A> {
        let slop = 1.5 * self.screen.unit;
        if let Some((action, gesture)) = self.input.gripped(number, [x, y], slop) {
            return Did::Moved(self.actions[action as usize].clone(), gesture);
        }
        if self.input.moved(number, [x, y], seconds, SLIP * self.screen.unit) { Did::Again } else { Did::Nothing }
    }

    pub fn finger_up(&mut self, number: u32, x: f32, y: f32, seconds: f64) -> Did<A> {
        match self.input.up(number, [x, y], seconds, ROLL * self.screen.unit) {
            Lifted::Nothing => Did::Nothing,
            Lifted::Pressed(action) => Did::Pressed(self.actions[action as usize].clone()),
            Lifted::Tapped(action, tap) => Did::Tapped(self.actions[action as usize].clone(), tap),
            Lifted::Swept(by) => Did::Swept(by),
        }
    }

    /// The touch was cancelled: nothing is pressed.
    pub fn touch_cancel(&mut self) {
        self.input.cancel();
    }

    /// Turns the wheel by `steps`, above 0 for up.
    pub fn wheel(&mut self, x: f32, y: f32, steps: f32) -> Did<A> {
        match self.input.wheel([x, y], steps, 12.0 * self.screen.unit) {
            Ok((action, gesture)) => Did::Moved(self.actions[action as usize].clone(), gesture),
            Err(moved) => if moved { Did::Again } else { Did::Nothing },
        }
    }

    // One finger only, for pages with nothing on them that is dragged.

    pub fn touch_down(&mut self, x: f32, y: f32, seconds: f64) {
        self.finger_down(0, x, y, seconds);
    }

    /// True when the page must be shown again.
    pub fn touch_move(&mut self, x: f32, y: f32, seconds: f64) -> bool {
        self.finger_move(0, x, y, seconds) == Did::Again
    }

    /// The action that was pressed.
    pub fn touch_up(&mut self, x: f32, y: f32, seconds: f64) -> Option<A> {
        match self.finger_up(0, x, y, seconds) {
            Did::Pressed(action) => Some(action),
            _ => None,
        }
    }

    /// Advances flung lists; true while the page must be shown again.
    pub fn tick(&mut self, seconds: f32) -> bool {
        self.input.tick(seconds)
    }

    /// The action of the target at a point.
    pub fn under(&self, x: f32, y: f32) -> Option<&A> {
        self.input.at([x, y]).map(|t| &self.actions[self.input.targets[t].action as usize])
    }

    fn target(&self, action: &A) -> Option<usize> {
        self.input.targets.iter().position(|t| self.actions[t.action as usize] == *action)
    }

    /// Rectangle of the target with this action: left, top, width and height.
    pub fn rect(&self, action: &A) -> Option<[f32; 4]> {
        self.target(action).map(|t| self.input.targets[t].rect)
    }

    /// Scrolls until the target with this action is visible, for pages that handle the focus themselves. True when the page
    /// must be shown again.
    pub fn reveal(&mut self, action: &A) -> bool {
        self.target(action).is_some_and(|t| self.input.reveal(t))
    }

    fn list_with(&self, of: impl Fn(&A) -> bool) -> Option<usize> {
        self.input.targets.iter().filter(|t| of(&self.actions[t.action as usize])).find_map(|t| t.area)
    }

    /// The list with a target whose action matches.
    pub fn scrolled(&self, of: impl Fn(&A) -> bool) -> Option<Scrolled> {
        let area = self.list_with(of)?;
        let a = &self.input.areas[area];
        Some(Scrolled { top: a.rect[1], bottom: a.rect[3], at: self.input.scrolled(area), hidden: a.hidden })
    }

    /// Scrolls that list by so many pixels; true when it moved and the page must be shown again.
    pub fn scroll(&mut self, of: impl Fn(&A) -> bool, by: f32) -> bool {
        self.list_with(of).is_some_and(|area| self.input.scroll(area, by))
    }

    /// Moves the focus; true when the page must be shown again.
    pub fn step(&mut self, way: Way) -> bool {
        let from = focused(&self.input, &self.actions, &self.focus);
        let next = self.input.next(from, way);
        // A long list is scrolled through even where nothing in it can be pressed.
        let far = |t: usize| {
            let t = &self.input.targets[t];
            t.rect[1] >= t.clip[3] as f32 + 2.0 * t.rect[3] || t.rect[1] + 3.0 * t.rect[3] < t.clip[1] as f32
        };
        match next {
            Some(to) if !far(to) || from.is_none() => {
                let action = self.input.targets[to].action;
                let same = |t: &&crate::input::Target| self.actions[t.action as usize] == self.actions[action as usize];
                let nth = self.input.targets[..to].iter().filter(same).count();
                self.focus = Some((self.actions[action as usize].clone(), nth));
                self.input.reveal(to);
                true
            }
            _ => matches!(way, Way::Up | Way::Down) && self.input.page(from, way == Way::Down),
        }
    }

    /// The action that has the focus.
    pub fn focused(&self) -> Option<A> {
        focused(&self.input, &self.actions, &self.focus).map(|t| self.actions[self.input.targets[t].action as usize].clone())
    }
}

/// Quotes text, with a backslash before a quote or a backslash in it.
fn quoted(words: &str) -> String {
    format!("\"{}\"", words.replace('\\', "\\\\").replace('"', "\\\""))
}

fn focused<A: PartialEq>(input: &Input, actions: &[A], focus: &Focus<A>) -> Option<usize> {
    let (action, nth) = focus.as_ref()?;
    let all = input.targets.iter().enumerate().filter(|(_, t)| actions[t.action as usize] == *action);
    all.map(|(i, _)| i).nth(*nth)
}
