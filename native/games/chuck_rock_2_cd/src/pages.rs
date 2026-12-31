// SPDX-License-Identifier: GPL-3.0-only
//! Read the display from the console, independently of the width of the picture.

use crate::{card, playfield, status, BOTTLE, CORNERS, FACE, FACE_TILE, FIGURES, SCORE};
use mdengine::vdp::Vdp;
use mdpages::console::{colour, tile};
use mdpages::ui::{contrast, Land, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::pages::{Follows, Pages, Row, Squares, THEME};
use std::sync::Arc;
use widescreen::Sprite;

pub(super) static PAGES: Pages = Pages {
    rows: &[Row {
        hint: "Game uses the stone letters once a stage card has shown them. Standard keeps the app's lettering.",
        ..THEME
    }],
    // The face and bottle sit at the bottom corners.
    squares: Squares { left: false, top: true },
    open: |with| with.show(Status { current: None, look: None, changed: true }),
    earlier: None,
};

#[derive(Default)]
pub(super) struct Status {
    current: Option<Display>,
    look: Option<Look>,
    changed: bool,
}

struct Display {
    sprites: [Sprite; 11],
    palette: [u16; 16],
    patterns: Vec<u8>,
    score: Option<Arc<Land>>,
    lives: Arc<Land>,
    bottle: Arc<Land>,
}

// Keep the gaps and the relative height of the figures. The sprite check already
// requires unflipped tiles in palette line three. No conversion to a number.
fn picture(v: &Vdp, sprites: &[Sprite]) -> Option<Arc<Land>> {
    let left = sprites.iter().map(|s| s.x).min()?;
    let top = sprites.iter().map(|s| s.y).min()?;
    let width = (sprites.iter().map(|s| s.x + s.width()).max()? - left) as usize;
    let height = (sprites.iter().map(|s| s.y + s.height()).max()? - top) as usize;
    let mut pixels = vec![[0; 4]; width * height];
    for s in sprites {
        let mut visible = false;
        let mut first = (s.attr & 0x7ff) as u16;
        for col in (0..s.width()).step_by(8) {
            for row in (0..s.height()).step_by(8) {
                let x = (s.x - left + col) as usize;
                let y = (s.y - top + row) as usize;
                for (i, ink) in tile(&v.vram[..], first).into_iter().enumerate() {
                    if ink != 0 {
                        let word = v.cram[48 + usize::from(ink)];
                        visible |= word & 0xeee != 0;
                        pixels[(y + i / 8) * width + x + i % 8] = colour(word);
                    }
                }
                first += 1;
            }
        }
        if !visible {
            return None;
        }
    }
    Land::from_picture(width, height, |x, y| pixels[y * width + x]).map(Arc::new)
}

impl Display {
    fn read(v: &Vdp, sprites: [Sprite; 11], palette: [u16; 16], patterns: &[u8]) -> Option<Self> {
        // The pause word takes the score's place. Never carry the last score over it.
        let score = if sprites[0].size == 0 { None } else { Some(picture(v, &sprites[..FACE])?) };
        Some(Self {
            score,
            lives: picture(v, &sprites[FACE..BOTTLE])?,
            bottle: picture(v, &sprites[BOTTLE..])?,
            sprites,
            palette,
            patterns: patterns.to_vec(),
        })
    }
}

impl Follows for Status {}

impl Game for Status {
    type Ask = ();

    const STYLE: Style = Style {
        sheets: &["
            .chuck { display: flex; flex-direction: column; justify-content: center; height: 100%;
                color: #eef7ff; text-align: center; font-size: calc(6 * var(--mm)); line-height: 1.25; }
            .chuck .pair { display: flex; margin-top: calc(5 * var(--mm)); }
            .chuck .half { width: 50%; }
            .chuck .score { width: 100%; height: calc(19 * var(--mm)); }
            .chuck .icon { width: 100%; height: calc(34 * var(--mm)); }
        "],
        letters: [5.2, 5.2],
        look: &["
            .look .chuck { color: var(--gs-text); font-size: calc(10 * var(--mm)); }
            .look .push, .look .slot { border: 1px solid var(--gs-text); }
            .look .push.go, .look .slot.go { border: 4px solid var(--gs-text); }
            .look .said { white-space: normal; line-clamp: 3; }
        "],
    };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _: &mut Kept) {
        let v = c.vdp;
        if c.frame % 32 == 0 {
            if let Some(new) = card(v) {
                if self.look.as_ref().is_none_or(|old| contrast(new.text, new.back) > contrast(old.text, old.back)) {
                    self.look = Some(new);
                    self.changed = true;
                }
            }
        }

        let Some(sprites) = playfield(v).then(|| status(v)).flatten() else {
            self.changed |= self.current.take().is_some();
            return;
        };
        let palette = std::array::from_fn(|i| v.cram[48 + i]);
        // A bottle can change in place. Compare the patterns too, before reusing any drawing.
        let patterns = &v.vram[FACE_TILE as usize * 32..(*FIGURES.end() as usize + 4) * 32];
        if self.current.as_ref().is_some_and(|old| {
            old.sprites == sprites && old.palette == palette && old.patterns.as_slice() == patterns
        }) {
            return;
        }
        let display = Display::read(v, sprites, palette, patterns);
        self.changed |= self.current.is_some() || display.is_some();
        self.current = display;
    }

    fn set_state(&mut self, _: &str, _: u64) {
        self.changed |= self.current.take().is_some();
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn status_shown(&self, _: &str) -> u8 {
        self.current.as_ref().map_or(0, |now| if now.score.is_some() { CORNERS | SCORE } else { CORNERS })
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("status", "Status")]
    }

    fn page<'a>(&'a self, _: &str, _: Room<'a>, p: &mut Page<'a, Act<()>>) {
        p.el("div", &["chuck"], |p| {
            let Some(display) = &self.current else {
                return p.say("div", &[], "Status unavailable");
            };
            if let Some(score) = &display.score {
                p.say("div", &[], "Score");
                show(p, "score", score);
            } else {
                p.say("div", &[], "Paused");
            }
            p.el("div", &["pair"], |p| {
                for (label, art) in [("Lives", &display.lives), ("Bottle", &display.bottle)] {
                    p.el("div", &["half"], |p| {
                        p.say("div", &[], label);
                        show(p, "icon", art);
                    });
                }
            });
        });
    }

    fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
        None
    }
}

fn show<'a>(p: &mut Page<'a, Act<()>>, class: &str, art: &'a Arc<Land>) {
    p.drawing(&[class], move |pen| {
        let (w, h) = (art.width() as f32, art.height() as f32);
        let k = (pen.width / w).min(pen.height / h).floor().max(1.0);
        let x = ((pen.width - w * k) / 2.0).round();
        let y = ((pen.height - h * k) / 2.0).round();
        pen.land(art, None, [x, y, w * k, h * k], [0; 4]);
    });
}
