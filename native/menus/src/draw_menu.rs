// SPDX-License-Identifier: GPL-3.0-only
//! Draws the menu.

use crate::draw::{blocks, controls, Act, Out};
use crate::layouts::{Fill, Layout, Spaces};
use crate::menu::{drawn_layouts, Menu, Zone};
use crate::rows::{Cell, Kind, Page, PageId, Row, RowId, TABS};
use mdprogram::saves::Place;
use mdui::{when, Own, PictureId};

pub struct Shown<'a> {
    pub menu: &'a Menu,
    pub page: &'a Page,
    pub row_gap: Option<f32>,
    /// The buttons that change the tab on the input device in use.
    pub tab_keys: Option<[&'static str; 2]>,
    pub controls: Vec<(Vec<String>, String)>,
    pub pictures: &'a dyn Fn(Place) -> Option<PictureId>,
    /// Size in pixels of a saved state's picture.
    pub shot: (f32, f32),
    /// Screen pixels per CSS `px`.
    pub ratio: f32,
    /// For the drawings on the Layout page: screen size, whether the panels are on the left, and what the places show.
    pub layout: Option<(i32, i32, bool, [Option<Fill>; 2])>,
    pub panels: &'a [(String, String)],
}

impl Shown<'_> {
    pub fn draw(&self, p: &mut Out) {
        let id = self.menu.id();
        let question = id == PageId::Confirm;
        let wide = matches!(id, PageId::GameButtons | PageId::Shortcuts | PageId::AllControls | PageId::Help | PageId::Welcome | PageId::Licence(_));
        p.press("div", &["over"], Act::Outside, |p| {
            p.press("div", &["card", if question { "question" } else { "paged" }, when(wide, "wide")], Act::Card, |p| {
                self.head(p);
                // The page's name as a class gives each page its own scroll offset.
                let own = format!("{id:?}");
                p.el("div", &["scroll", &own], |p| {
                    if !self.page.text.is_empty() {
                        let on = self.menu.zone() == Zone::Text;
                        p.press("div", &["text", when(on, "on")], Act::Text, |p| blocks(p, &self.page.text));
                    }
                    let focused = self.menu.focused(self.page).filter(|_| self.menu.zone() == Zone::Rows);
                    for (n, row) in self.page.rows.iter().enumerate() {
                        self.row(p, n, row, focused == Some(n));
                    }
                    self.below(p);
                });
                if self.row_gap.is_some() {
                    p.sized("div", &["rowspace"], Own { height: self.row_gap, ..Own::default() }, |_| {});
                }
                if !question {
                    let hint = self.menu.help(self.page);
                    if !hint.is_empty() {
                        let compact = matches!(id, PageId::Game | PageId::Display | PageId::Advanced);
                        p.el("div", &["hint", when(compact, "compact")], |p| p.text(&hint));
                    }
                }
                self.leave(p);
            });
        });
    }

    fn head(&self, p: &mut Out) {
        p.el("div", &["head"], |p| {
            match self.menu.at_tab() {
                Some(now) => {
                    let key = |p: &mut Out, n: usize| {
                        if let Some(keys) = self.tab_keys {
                            p.say("div", &["kbd"], keys[n]);
                        }
                    };
                    key(p, 0);
                    p.el("div", &["tabs"], |p| {
                        for (n, (_, name, _)) in TABS.iter().enumerate() {
                            let on = n == now && self.menu.zone() == Zone::Tabs;
                            p.press("div", &["tab", when(n == now, "now"), when(on, "on")], Act::Tab(n), |p| {
                                p.text(name);
                                if n == now {
                                    p.el("div", &["line"], |_| {});
                                }
                            });
                        }
                    });
                    key(p, 1);
                    p.press("div", &["back"], Act::Close, |p| p.text("×"));
                }
                None => {
                    if self.menu.id() != PageId::Confirm {
                        p.press("div", &["back"], Act::Back, |p| p.text("‹"));
                    }
                    p.say("div", &["title"], &self.page.title);
                }
            };
        });
    }

    fn row(&self, p: &mut Out, n: usize, row: &Row, on: bool) {
        if let Some(group) = &row.group {
            if let Kind::Bind(cells) = &row.kind {
                p.el("div", &["group"], |p| {
                    p.say("div", &["words"], &group.to_uppercase());
                    p.el("div", &["cells"], |p| {
                        if cells.iter().any(|c| !c.pad) {
                            p.say("div", &["keycells"], "KEYBOARD");
                        }
                        p.say("div", &["padcells"], "CONTROLLER");
                    });
                });
            } else if matches!(self.menu.id(), PageId::Tweaks | PageId::Controls) {
                p.say("div", &["context"], group);
            } else if n > 0 {
                p.el("div", &["divider"], |_| {});
            }
        }
        let kind = match row.kind {
            Kind::Choice(..) => "setting",
            Kind::Bind(_) => "binding",
            _ => "",
        };
        let names = ["item", when(on, "on"), when(row.greyed, "grey"), kind];
        p.press("div", &names, Act::Row(n), |p| {
            if let Some(place) = row.picture {
                self.shot(p, place);
            }
            p.el("div", &["label", when(!row.tag.is_empty(), "tagged")], |p| {
                p.say("div", &[], &row.label);
                if !row.tag.is_empty() {
                    p.say("div", &["tag"], &row.tag);
                }
            });
            match &row.kind {
                Kind::Choice(choices, at) => p.el("div", &["choice"], |p| {
                    p.press("div", &["arrow", when(*at == 0, "end")], Act::Step(n, false), |p| p.text("‹"));
                    p.say("div", &["val"], choices.get(*at).map_or("", |(_, words)| words));
                    p.press("div", &["arrow", when(*at + 1 >= choices.len(), "end")], Act::Step(n, true), |p| p.text("›"));
                }),
                Kind::Bind(cells) => self.cells(p, n, cells, on.then(|| self.menu.focused_cell(row))),
                _ => {
                    if !row.detail.is_empty() {
                        p.say("div", &["detail"], &row.detail);
                    }
                    if matches!(row.kind, Kind::Open(_)) {
                        p.say("div", &["more"], "›");
                    }
                }
            }
        });
        if row.id == RowId::Layout {
            self.layouts(p, n, row);
        }
    }

    fn shot(&self, p: &mut Out, place: Place) {
        let (width, height) = self.shot;
        match (self.pictures)(place) {
            Some(picture) => p.picture(&["shot"], picture, width, height),
            None => p.sized("div", &["shot", "empty"], Own { width: Some(width), height: Some(height), ..Own::default() }, |_| {}),
        }
    }

    fn cells(&self, p: &mut Out, row: usize, cells: &[Cell], at: Option<usize>) {
        p.el("div", &["cells"], |p| {
            for pad in [false, true] {
                if !pad && !cells.iter().any(|c| !c.pad) {
                    continue;
                }
                p.el("div", &[if pad { "padcells" } else { "keycells" }], |p| {
                    for (n, cell) in cells.iter().enumerate().filter(|(_, c)| c.pad == pad) {
                        let names = ["cell", when(cell.fixed.is_some(), "fixed"), when(at == Some(n), "at"), when(cell.waiting, "waits")];
                        p.press("div", &names, Act::Cell(row, n), |p| p.text(&cell.words));
                    }
                });
            }
        });
    }

    /// A scaled drawing of each layout this screen offers.
    fn layouts(&self, p: &mut Out, row: usize, of: &Row) {
        let (Some((width, height, left, fills)), Kind::Choice(_, now)) = (&self.layout, &of.kind) else { return };
        let all = drawn_layouts(of);
        let scale = 168.0 * self.ratio / *width as f32;
        p.el("div", &["lays"], |p| {
            for (n, layout) in all.iter().enumerate() {
                p.press("div", &["lay", when(n == *now, "now")], Act::Drawing(row, n), |p| {
                    let spaces = layout.spaces(*width, *height, *left);
                    p.el("div", &["screen"], |p| {
                        if *left {
                            self.places(p, &spaces, fills, scale);
                        }
                        let (area, zoom) = (spaces.game, spaces.zoom());
                        p.sized("div", &["place", "play"], sized(area.width, area.height, scale), |p| {
                            p.say("div", &[], "Game");
                            p.say("div", &[], &format!("{} x {}", area.width / zoom as i32, area.height / zoom as i32));
                            p.say("div", &[], &format!("{zoom}x"));
                        });
                        if !*left {
                            self.places(p, &spaces, fills, scale);
                        }
                    });
                    p.say("div", &["name"], if *layout == Layout::Alone && n > 0 { "Beside the game" } else { layout.name() });
                });
            }
        });
    }

    fn panel<'n>(&'n self, id: &'n str) -> &'n str {
        self.panels.iter().find(|(panel, _)| panel == id).map_or(id, |(_, title)| title)
    }

    fn places(&self, p: &mut Out, spaces: &Spaces, fills: &[Option<Fill>; 2], scale: f32) {
        if spaces.places.is_empty() {
            return;
        }
        p.el("div", &[], |p| {
            for (n, (area, fill)) in spaces.places.iter().zip(fills).enumerate() {
                let Some(fill) = fill else { continue };
                // The lower place also takes the room of an empty one above it.
                let height = if n > 0 && fills[0].is_none() { area.y + area.height } else { area.height };
                p.sized("div", &["place"], sized(area.width, height, scale), |p| match fill {
                    Fill::Pinned(panel) => {
                        p.say("div", &[], self.panel(panel));
                        p.say("div", &[], "pinned");
                    }
                    Fill::InTurn(panels) => {
                        p.say("div", &[], &panels.iter().map(|panel| self.panel(panel)).collect::<Vec<_>>().join(" / "));
                        p.say("div", &[], "cycles");
                    }
                });
            }
        });
    }

    fn below(&self, p: &mut Out) {
        let Some((heading, buttons)) = &self.page.below else { return };
        p.el("div", &["below"], |p| {
            p.say("b", &[], heading);
            p.el("div", &["columns"], |p| {
                for half in buttons.chunks(buttons.len().div_ceil(2)) {
                    p.el("div", &["column"], |p| {
                        for (button, does) in half {
                            p.el("div", &["pair"], |p| {
                                p.say("div", &["kbd"], button);
                                p.say("div", &[], does);
                            });
                        }
                    });
                }
            });
        });
    }

    fn leave(&self, p: &mut Out) {
        if self.page.leave.is_empty() && self.controls.is_empty() {
            return;
        }
        p.el("div", &["leave"], |p| {
            for (n, row) in self.page.leave.iter().enumerate() {
                let on = self.menu.zone() == Zone::Foot && self.menu.foot() == n;
                p.press("div", &["leavebtn", when(on, "on")], Act::Foot(n), |p| p.text(&row.label));
            }
            p.el("div", &["legend"], |p| controls(p, &self.controls));
        });
    }
}

fn sized(width: i32, height: i32, scale: f32) -> Own {
    Own { width: Some((width as f32 * scale).round()), height: Some((height as f32 * scale).round()), ..Own::default() }
}
