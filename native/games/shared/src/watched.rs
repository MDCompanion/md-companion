// SPDX-License-Identifier: GPL-3.0-only
//! A game's view for its pages, read every few frames and kept in between.

use crate::View;
use mdpages::Console;

/// Frames from one read of the memory to the next.
pub(crate) const EVERY: u64 = 4;

pub struct Watched<V: View> {
    pub view: V,
    seen: Option<V::Seen>,
}

impl<V: View> Watched<V> {
    pub fn new(view: V) -> Self {
        Watched { view, seen: None }
    }

    /// To be called after every frame. True when the view was read anew.
    pub fn after_frame(&mut self, c: &Console) -> bool {
        let looks = c.frame % EVERY == EVERY - 1;
        if looks {
            self.seen = Some(self.view.read(c.rom, c.ram, c.frame));
        }
        looks
    }

    /// None before the first read.
    pub fn seen(&self) -> Option<&V::Seen> {
        self.seen.as_ref()
    }

    pub fn seen_mut(&mut self) -> Option<&mut V::Seen> {
        self.seen.as_mut()
    }
}
