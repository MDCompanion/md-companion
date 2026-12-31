// SPDX-License-Identifier: GPL-3.0-only
//! The parts of a game's picture that are drawn over it at a size of their own (`Picture::own_sizes`), such as health and
//! speech: against the edges of what the screen shows of the picture. They keep clear of each other, of what can be pressed
//! and of the game's other words. Filter and Screen effect do not apply to them.

use crate::beside::{place, Bounds};
use crate::page::{screen_size, Brush};
use crate::play::Play;
use mdhost::{Area, Canvas, Size};
use mdpages::ui::{Album, Atlas, List, PictureId, Screen, Ui};
use widescreen::OwnPiece;

/// The distance from the edges, in the game's pixels.
const INSET: i32 = 6;

/// Where to put the pieces. `seen` is the part of the screen with the picture, and `clear` what they must not cover, both in
/// pixels of the screen. A piece takes the largest zoom up to `most` for which there is a free place. Where one has none, all
/// of them go where the game has them, by `in_picture`.
pub fn lay_out(
    pieces: &[OwnPiece],
    seen: Area,
    (most, aspect): (i32, f64),
    clear: &[Bounds],
    in_picture: impl Fn([i32; 4]) -> Bounds,
) -> Vec<Bounds> {
    let (left, top, room) = (seen.x as f32, seen.y as f32, [seen.width as f32, seen.height as f32]);
    let mut taken: Vec<Bounds> = clear.iter().map(|[x, y, w, h]| [x - left, y - top, *w, *h]).collect();
    let mut out = Vec::new();
    for piece in pieces {
        let [.., width, height] = piece.at;
        let found = (1..=most).rev().find_map(|zoom| {
            let [w, h] = [(f64::from(width * zoom) * aspect).round() as f32, (height * zoom) as f32];
            let inset = (INSET * zoom) as f32;
            let wanted = if piece.bottom { [((room[0] - w) / 2.0).floor(), room[1] - h - inset] } else { [inset; 2] };
            let [x, y] = place([w, h], room, [wanted[0], wanted[1], w, h], &taken, 0.0)?;
            Some([x, y, w, h])
        });
        let Some(at) = found else { return pieces.iter().map(|piece| in_picture(piece.at)).collect() };
        taken.push(at);
        out.push([at[0] + left, at[1] + top, at[2], at[3]]);
    }
    out
}

/// The pieces as last shown. For a game without any, nothing is made and nothing drawn.
#[derive(Default)]
pub struct OwnSized {
    ui: Option<Ui<()>>,
    screen: Option<Size>,
    /// The pieces in the atlas, with their pictures there.
    pieces: Vec<(OwnPiece, PictureId)>,
    places: Vec<Bounds>,
    brush: Brush,
    stale: bool,
}

impl OwnSized {
    fn begin(&mut self, screen: Size) {
        if self.screen != Some(screen) {
            (self.ui, self.screen) = (Some(new_ui(screen)), Some(screen));
            self.pieces.clear();
        }
    }

    /// To be called after a frame of play, or while the game is paused, with what can be pressed on the screen.
    pub fn update(&mut self, play: Option<&Play>, targets: impl FnOnce() -> Vec<Bounds>) {
        let shown = play.and_then(|play| Some((play.own_sizes()?, play.room()?)));
        let Some((pieces, screen)) = shown.filter(|(pieces, _)| !pieces.is_empty()) else {
            self.stale |= !self.places.is_empty();
            self.places.clear();
            return;
        };
        let places = play.map_or(Vec::new(), |play| play.own_size_places(&targets()));
        self.begin(screen);
        let Some(ui) = &mut self.ui else { return };
        let same = self.pieces.iter().map(|(piece, _)| piece).eq(pieces);
        if same && places == self.places {
            return;
        }
        if !same {
            let sizes = |piece: &OwnPiece| [piece.at[2], piece.at[3]];
            let fits = self.pieces.iter().map(|(piece, _)| sizes(piece)).eq(pieces.iter().map(sizes));
            if !fits && !self.pieces.is_empty() {
                ui.empty_atlas();
            }
            let before = std::mem::take(&mut self.pieces);
            self.pieces = pieces.iter().enumerate().map(|(n, piece)| {
                let [width, height] = sizes(piece).map(|side| side as usize);
                let dot = |x: usize, y: usize| piece.dots[y * width + x].to_le_bytes();
                let picture = match before.get(n).filter(|_| fits) {
                    Some((_, picture)) => {
                        ui.repaint(*picture, &dot);
                        *picture
                    }
                    None => ui.add_picture(width, height, dot),
                };
                (piece.clone(), picture)
            }).collect();
        }
        let all: Vec<(PictureId, Bounds)> = self.pieces.iter().map(|(_, picture)| *picture).zip(places.iter().copied()).collect();
        ui.show(|p| {
            p.el("div", &[], |p| {
                p.ornament(&["all"], move |pen| all.iter().for_each(|(picture, [x, y, w, h])| pen.picture(*picture, *x, *y, *w, *h)));
            });
        });
        (self.places, self.stale) = (places, true);
    }

    pub fn stale(&self) -> bool {
        self.stale
    }

    pub fn drawn(&mut self) -> Option<(&List, &mut Atlas)> {
        self.stale = false;
        let shows = !self.places.is_empty();
        self.ui.as_mut().filter(|_| shows).map(Ui::drawn)
    }

    pub fn draw(&mut self, canvas: &mut dyn Canvas) {
        let mut brush = std::mem::take(&mut self.brush);
        if let Some(drawn) = self.drawn() {
            brush.over(drawn, canvas);
        }
        self.brush = brush;
    }

    /// Prepares what the first piece needs, for a game that has some.
    pub fn ready(&mut self, screen: Size, canvas: &dyn Canvas) {
        self.begin(screen);
        if let Some(ui) = &mut self.ui {
            self.brush.ready(ui.drawn().1, canvas);
        }
    }
}

fn new_ui(screen: Size) -> Ui<()> {
    let view = screen_size(screen);
    let style = format!(".all {{ width: {}dot; height: {}dot; }}", view.width, view.height);
    let screen = Screen { width: view.width, height: view.height, unit: 3.0 * view.ratio, ratio: view.ratio };
    Ui::new(screen, None, &[&style], (0.0, 0.0, "")).expect("the styles are our own")
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Area = Area { x: 0, y: 0, width: 1920, height: 1080 };

    fn pieces() -> Vec<OwnPiece> {
        let piece = |at: [i32; 4], bottom| OwnPiece { at, dots: Vec::new(), bottom };
        vec![piece([16, 8, 160, 28], false), piece([40, 140, 240, 64], true)]
    }

    /// The console's picture in the middle of a wide one at 4x.
    fn in_picture([x, y, w, h]: [i32; 4]) -> Bounds {
        [320 + x * 4, 92 + y * 4, w * 4, h * 4].map(|n| n as f32)
    }

    fn apart(a: &Bounds, b: &Bounds) -> bool {
        a[0] + a[2] <= b[0] || b[0] + b[2] <= a[0] || a[1] + a[3] <= b[1] || b[1] + b[3] <= a[1]
    }

    #[test]
    fn only_a_game_with_such_pieces_has_the_setting() {
        let with = crate::games::GAMES.iter().filter(|module| (module.picture)().own_sizes().is_some());
        assert_eq!(with.map(|module| module.game.id).collect::<Vec<_>>(), ["crusader-of-centy"]);
    }

    #[test]
    fn they_stand_at_the_edges_of_what_is_seen() {
        let at = lay_out(&pieces(), SCREEN, (5, 1.0), &[], in_picture);
        assert_eq!(at, [[30.0, 30.0, 800.0, 140.0], [360.0, 730.0, 1200.0, 320.0]]);
        // A picture with black beside it, and pixels as on a TV.
        let seen = Area { x: 100, y: 20, width: 1720, height: 1040 };
        let at = lay_out(&pieces(), seen, (5, 32.0 / 35.0), &[], in_picture);
        assert_eq!(at, [[130.0, 50.0, 731.0, 140.0], [411.0, 710.0, 1097.0, 320.0]]);
    }

    #[test]
    fn they_cover_neither_each_other_nor_a_button() {
        // Start of the on-screen controls at the bottom, and a button in the corner.
        let buttons = [[840.0, 920.0, 240.0, 140.0], [20.0, 20.0, 110.0, 110.0]];
        let clear = |at: &[Bounds]| at.iter().all(|a| buttons.iter().all(|b| apart(a, b))) && apart(&at[0], &at[1]);
        let at = lay_out(&pieces(), SCREEN, (5, 1.0), &buttons, in_picture);
        assert!(clear(&at) && at[0][2] == 800.0 && at[1][2] == 1200.0, "{at:?}");
        // A low screen: the speech gets smaller, the status stays as it is.
        let at = lay_out(&pieces(), Area { height: 480, ..SCREEN }, (5, 1.0), &buttons[1..], in_picture);
        assert!(clear(&at) && at[0][2] == 800.0 && at[1][2] == 960.0, "{at:?}");
    }

    #[test]
    fn without_a_free_place_they_stay_where_the_game_has_them() {
        let everywhere = [[0.0, 0.0, 1920.0, 1080.0]];
        let at = lay_out(&pieces(), SCREEN, (5, 1.0), &everywhere, in_picture);
        assert_eq!(at, pieces().iter().map(|piece| in_picture(piece.at)).collect::<Vec<_>>());
    }
}
