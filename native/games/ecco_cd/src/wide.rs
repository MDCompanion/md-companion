// SPDX-License-Identifier: GPL-3.0-only
//! Opening bay scenery already drawn beyond the console's picture, with the air and health meters at its edge.
//!
//! The ordinary renderer draws the picture, and `shared::ecco::hud` moves the meters.

use super::{chart, meter_on_screen, Reader};
use mdengine::game::Game;
use mdengine::genesis::Mem;
use mdengine::renderer::{Image, Renderer};
use mdengine::vdp::Vdp;
use mdpages::Console;
use shared::ecco::hud::{Hud, Meters};
use shared::View;
use std::any::Any;
use widescreen::{Asked, Picture, Spot};

/// Tile $400 unflipped, at the left.
const METERS: Meters = Meters { mark: 0x8400, columns: [10, 29], right: false };

#[derive(Default)]
pub(super) struct BayPicture {
    console: Renderer,
    asked: Asked,
    hud: Hud,
}

impl Picture for BayPicture {
    fn ask(&mut self, asked: Asked) {
        self.asked = asked;
        self.console.ask(asked);
    }

    fn spot(&self, x: i32, y: i32) -> Spot {
        Spot { x: x - self.console.left, y, display: false }
    }
}

fn bay(vdp: &Vdp, mem: &Mem, left: i32, right: i32) -> bool {
    if vdp.picture_lines != 224 || vdp.reg[17] != 0 || vdp.reg[18] != 0 {
        return false;
    }
    let Some(cd) = mem.addon().and_then(|a| (a as &dyn Any).downcast_ref::<mdcd::Cd>()) else {
        return false;
    };
    // The bay and meter readers need only the two CD banks and the chip.
    let c = Console {
        rom: &[],
        ram: &cd.unit.word,
        more: &cd.unit.program,
        vdp,
        battery: &[],
        frame: 0,
    };
    meter_on_screen(&c)
        && Reader.read(c.rom, c.ram, c.frame).is_some()
        && chart::scenery_matches(&c, left, right)
}

impl Game for BayPicture {
    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32) {
        // Check the latched scroll before the first line. The ordinary renderer
        // keeps the game's per-line colours, sprite limits and left-column mask.
        if y == 0 {
            let extra = self.asked.width.clamp(320, 400) - 320;
            let left = extra / 2;
            let right = extra - left;
            let (left, right) = if extra > 0 && bay(vdp, mem, left, right) { (left, right) } else { (0, 0) };
            if (self.console.left, self.console.right) != (left, right) {
                (self.console.left, self.console.right) = (left, right);
                self.console.allocate();
            }
            if self.hud.place(&METERS, vdp, self.asked, left, right) {
                self.console.forget();
            }
        }
        self.console.render_line(vdp, mem, y);
        let width = self.console.out_width;
        self.hud.draw(&mut self.console, vdp, self.asked.sprite_limit, y, 0, width);
    }

    fn image(&self) -> Image<'_> {
        self.console.image()
    }
}
