// SPDX-License-Identifier: GPL-3.0-only
//! Ecco: The Tides of Time (Mega-CD, Europe). A map of each level, a chart of the opening reef, and wider scenery there
//! with the air and health meters at its edge.

pub mod added;
mod chart;
mod level;
mod pages;
mod reef;

use mdengine::game::Game;
use mdengine::genesis::Mem;
use mdengine::renderer::{Image, Renderer};
use mdengine::vdp::Vdp;
use shared::ecco::hud::{Hud, Meters};
use shared::facts::{self, Table};
use shared::{Module, View};
use std::any::Any;
use widescreen::{Asked, Picture, Spot};

pub const DISC_MARK: &str = "649F77311DF74D66B33E90829020FDD7D9F23E32";

/// Tile $43C unflipped, at the right.
const METERS: Meters = Meters { mark: 0x843c, columns: [250, 269], right: true };
/// A second of the console's pictures.
const STEADY: u32 = 50;

pub static MODULE: Module = Module {
    game: &facts::Game {
        id: "cd-f5b26c7d",
        title: "Ecco: The Tides of Time",
        six_button: false,
        speed_steps: false,
        tall_table: false,
        button_names: Table(&[]),
        touch_names: Table(&[]),
        right_stick: Table(&[]),
        title_buttons: &[],
        buttons_help: None,
        pad: Table(&[]),
        keys: Table(&[]),
        settings: Table(&[("view", "original")]),
        save: None,
        no_save: false,
        eeprom: None,
    },
    cartridges: &[],
    tweaks: &[],
    picture: || Box::new(DiscPicture::default()),
    view: || Box::new(Nothing),
    pages: Some(&shared::pages::Pages {
        rows: &[shared::pages::THEME],
        squares: shared::pages::Squares { left: false, top: false },
        open: |with| {
            let pages = pages::Pages::new(with.screen.ratio);
            with.show(pages)
        },
        earlier: None,
    }),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

struct Nothing;

impl View for Nothing {
    type Seen = ();
    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}

#[derive(Default)]
struct DiscPicture {
    console: Renderer,
    asked: Asked,
    hud: Hud,
    /// For how many pictures in a row the whole right margin has been drawn.
    whole: u32,
    extra: i32,
    visible: Option<(i32, i32)>,
}

impl Picture for DiscPicture {
    fn ask(&mut self, asked: Asked) {
        self.extra = (asked.width.max(320) - 320).min(80);
        self.asked = asked;
        self.console.ask(asked);
    }

    fn spot(&self, x: i32, y: i32) -> Spot {
        Spot { x: x - self.console.left, y, display: false }
    }

    fn sides(&self) -> [i32; 2] {
        let Some((left, right)) = self.visible else { return [0; 2] };
        // Zoom cuts the padded picture. Count only scenery inside the part left on screen.
        let r = &self.console;
        let cut = ((r.out_width - self.asked.seen_width).max(0) + 1) / 2;
        [left.min((r.left - cut).max(0)), right.min((r.right - cut).max(0))]
    }
}

impl Game for DiscPicture {
    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32) {
        let r = &mut self.console;
        if y == 0 {
            // The VDP has latched this picture's scroll. Keep the frame centred
            // at the requested width while either edge is still being filled.
            let asked = (self.extra / 2, self.extra - self.extra / 2);
            let visible = if self.extra > 0 {
                mem.addon().and_then(|a| (a as &dyn Any).downcast_ref::<mdcd::Cd>())
                    .and_then(|cd| reef::margins(vdp, &cd.unit.word, &cd.unit.program, asked))
            } else { None };
            let margins = if visible.is_some() { asked } else { (0, 0) };
            if (r.left, r.right) != margins {
                (r.left, r.right) = margins;
                if visible.is_some() {
                    (r.width, r.picture_height) = (320, 224);
                }
                r.allocate();
            } else if visible != self.visible {
                // The map can change even when the VDP has not redrawn a row.
                r.forget();
            }
            self.visible = visible;
            // The meters move only when the whole right margin is drawn: the drawn part can end at any column as Ecco
            // swims, and they would creep along with it or stand on the black. They go back at once, and out again
            // only after a second, so that they do not jump to and fro while the edge is being filled.
            let whole = visible.is_some_and(|v| v.1 == r.right);
            self.whole = if whole { self.whole.saturating_add(1) } else { 0 };
            let right = if self.whole > STEADY { r.right } else { 0 };
            if self.hud.place(&METERS, vdp, self.asked, r.left, right) {
                r.forget();
            }
        }
        let Some((left, right)) = self.visible else {
            return r.render_line(vdp, mem, y);
        };
        if y == 0 { r.begin(vdp); }
        if !r.up_to_date(vdp, y) {
            debug_assert!((0..=r.left).contains(&left) && (0..=r.right).contains(&right));
            r.console_row(vdp, y, y, r.left - left, r.left + r.width + right, true, true);
        }
        self.hud.draw(r, vdp, self.asked.sprite_limit, y, r.left - left, r.left + r.width + right);
    }

    fn image(&self) -> Image<'_> {
        self.console.image()
    }
}
