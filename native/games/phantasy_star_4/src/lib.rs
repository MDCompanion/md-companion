// SPDX-License-Identifier: GPL-3.0-only
//! What Phantasy Star IV adds to the console: a picture bigger than the console's, and pages for a second screen.
//! Addresses are those of the US release.

pub mod added;
pub mod game;
mod module;
pub mod pages;
pub mod wideview;

use mdengine::game::{Game, Watches};
use mdengine::genesis::Mem;
use mdengine::renderer::{Image, Renderer};
use mdengine::state::{Keep, Stream};
use mdengine::vdp::Vdp;
use wideview::WideView;
use widescreen::Seen;

pub use module::MODULE;

pub const ROM_SIZE: usize = 0x300000;

pub struct PhantasyStar4 {
    plain: Renderer,
    wide: WideView,
    /// The bigger picture is shown.
    pub widescreen: bool,
}

impl PhantasyStar4 {
    pub fn new() -> Self {
        PhantasyStar4 { plain: Renderer::new(), wide: WideView::new(), widescreen: false }
    }

    /// The bigger picture of this size, or none.
    pub fn set_widescreen(&mut self, size: Option<(i32, i32)>) {
        self.widescreen = size.is_some();
        if let Some((width, height)) = size {
            self.wide.set_size(width, height);
        }
    }

    pub fn on_world_map(&self) -> bool {
        self.widescreen && self.wide.on_world_map()
    }

    /// Where the console's own picture begins in the one shown.
    pub fn corner(&self) -> [i32; 2] {
        if self.widescreen { self.wide.corner() } else { [0, 0] }
    }

    pub fn hide_unseen(&mut self, seen: Option<Seen>) {
        self.wide.hide_unseen(seen);
    }

    /// The console's limit of sprites on a line.
    pub fn set_sprite_limit(&mut self, on: bool) {
        self.plain.set_sprite_limit(on);
        self.wide.set_sprite_limit(on);
    }
}

impl Default for PhantasyStar4 {
    fn default() -> Self {
        Self::new()
    }
}

impl Game for PhantasyStar4 {
    fn power_on(&mut self, _mem: &Mem, _watches: &mut Watches) {
        self.wide.power_on();
    }

    fn before_frame(&mut self, vdp: &mut Vdp, mem: &Mem) {
        if self.widescreen {
            self.wide.before_frame(vdp, mem);
        }
    }

    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32) {
        if self.widescreen {
            self.wide.render_line(vdp, mem, y);
        } else {
            self.plain.render_line(vdp, mem, y);
        }
    }

    fn image(&self) -> Image<'_> {
        if self.widescreen {
            self.wide.image()
        } else {
            self.plain.image()
        }
    }

    fn keep(&mut self, s: &mut Stream) {
        s.field("wide", |s| Keep::keep(&mut self.wide, s));
        if s.reading() {
            // Older states hold this too, marked as needed, so it has to be read. Nothing uses it.
            s.spare_field("journal", |s| {
                s.field("count", |s| 0u32.keep(s));
                s.field("events", |s| [0u8; 64].keep(s));
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn states_with_and_without_the_journal_open() {
        let opens = |state: Vec<u8>| {
            let mut s = Stream::to_read(state);
            Game::keep(&mut PhantasyStar4::new(), &mut s);
            s.complete()
        };
        let mut s = Stream::to_write(Vec::new());
        Game::keep(&mut PhantasyStar4::new(), &mut s);
        assert!(opens(s.into_body()));

        let mut old = Stream::to_write(Vec::new());
        old.field("wide", |s| Keep::keep(&mut WideView::new(), s));
        old.field("journal", |s| {
            s.field("count", |s| 3u32.keep(s));
            s.field("events", |s| [1u8; 64].keep(s));
        });
        assert!(opens(old.into_body()));
    }
}
