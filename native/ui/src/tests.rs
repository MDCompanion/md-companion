// SPDX-License-Identifier: GPL-3.0-only
//! Redraws, touch and pad on a small made-up page.

use crate::look::Look;
use crate::memory::Canvas;
use crate::{when, Atlas, Own, Page, Screen, Shape, Ui, Way, FILL};

const SCREEN: Screen = Screen { width: 640.0, height: 480.0, unit: 4.0, ratio: 1.0 };
const STYLE: &str = "
.page { width: 100%; height: 100%; display: flex; flex-direction: column; background: #10131a; color: #dfe4ec; font-size: calc(var(--mm) * 4.5); }
.tabs { flex: none; display: flex; gap: 8px; }
.tabs button { border: 1px solid currentColor; border-radius: 4px; padding: 4px; }
.member { flex: none; display: flex; align-items: center; gap: 8px; }
.bar { width: 200px; height: 8px; background: #252b38; }
.bar .left { height: 8px; background: #6aa3ff; }
.star { width: 14px; height: 14px; }
.items, .goals { flex: 1; min-height: 0; overflow: auto; }
.row { height: 40px; border-top: 1px solid #252b38; }
.on { background: #192a44; font-weight: 600; }
";

#[derive(Clone, Copy, PartialEq, Debug)]
enum Ask {
    Tab(bool),
    Item(usize),
}

struct Sample {
    ui: Ui<Ask>,
    hp: u32,
    goals: bool,
}

impl Sample {
    fn new() -> Sample {
        let ui = Ui::new(SCREEN, None, &[STYLE], (0.0, 0.0, "")).unwrap();
        let mut sample = Sample { ui, hp: 80, goals: false };
        sample.show();
        assert_eq!(sample.ui.faults(), []);
        sample
    }

    fn show(&mut self) -> Vec<Shape> {
        let (hp, goals) = (self.hp, self.goals);
        self.ui.show(|p| page(p, hp, goals));
        self.ui.list().shapes.clone()
    }

    /// Without the kept layouts, as if no page had been shown before.
    fn show_anew(&mut self) -> Vec<Shape> {
        self.ui.places.clear();
        self.show()
    }

    /// Scroll offset of the list of items.
    fn scrolled(&self) -> f32 {
        self.ui.scrolled(|ask| matches!(ask, Ask::Item(_))).unwrap().at
    }
}

fn page(p: &mut Page<Ask>, hp: u32, goals: bool) {
    p.el("div", &["page"], |p| {
        p.el("div", &["tabs"], |p| {
            for (name, tab) in [("Items", false), ("Goals", true)] {
                p.button(&[when(tab == goals, "on")], Ask::Tab(tab), |p| p.text(name));
            }
        });
        p.el("div", &["member"], |p| {
            p.drawing(&["star"], |pen| pen.circle(7.0, 7.0, 6.0, 0.0, pen.colour));
            p.say("b", &[], &format!("{hp} of 99"));
            p.el("div", &["bar"], |p| p.sized("div", &["left"], Own::percent(hp as f32), |_| {}));
        });
        if goals {
            p.el("div", &["goals"], |p| {
                p.say("p", &[], "Cross the river before nightfall, then ask at the ferry who has the key to the old tower and what it opens.");
            });
        } else {
            p.el("div", &["items"], |p| {
                (0..20).for_each(|n| p.press("div", &["row"], Ask::Item(n), |p| p.text(&format!("Item {n}"))));
            });
        }
    });
}

#[test]
fn a_page_kept_up_to_date_is_the_page_made_anew() {
    let mut sample = Sample::new();
    for (hp, goals) in [(79, false), (9, false), (9, true), (50, true), (50, false), (80, true)] {
        let before = sample.show();
        (sample.hp, sample.goals) = (hp, goals);
        let kept = sample.show();
        assert_ne!(kept, before);
        assert_eq!(kept, sample.show_anew());
    }
}

#[test]
fn drawing_only_what_changed_gives_the_same_picture() {
    let (width, height) = (SCREEN.width as i32, SCREEN.height as i32);
    let mut sample = Sample::new();
    let mut kept = Canvas::new(width as usize, height as usize);
    kept.draw(sample.ui.list(), sample.ui.atlas());
    for turn in 0..6 {
        let (ground, before) = (sample.ui.list().ground, sample.ui.list().shapes.clone());
        let number = matches!(turn, 0 | 1 | 5);
        match turn {
            2 => sample.goals = true,
            3 => assert!(sample.ui.step(Way::Down)),
            4 => assert!(sample.ui.step(Way::Right)),
            _ => sample.hp -= 7,
        }
        sample.show();
        let part = sample.ui.list().changed(ground, &before, [0, 0, width, height]);
        // A new number changes some of the page, but only a small part.
        let share = (part[2] - part[0]) * (part[3] - part[1]);
        assert!(share > 0 && (!number || share < width * height / 20), "{turn} {part:?}");
        kept.draw_part(sample.ui.list(), sample.ui.atlas(), part);
        let mut whole = Canvas::new(width as usize, height as usize);
        whole.draw(sample.ui.list(), sample.ui.atlas());
        assert!(kept.pixels == whole.pixels, "{turn}");
    }
}

#[test]
fn a_finger_presses_or_scrolls_and_a_glide_ends_with_its_list() {
    let mut sample = Sample::new();
    let [x, y, ..] = sample.ui.rect(&Ask::Item(2)).unwrap();
    sample.ui.touch_down(x + 9.0, y + 9.0, 0.0);
    assert_eq!(sample.ui.touch_up(x + 11.0, y + 10.0, 0.1), Some(Ask::Item(2)));
    // A thumb rolls on what it presses. It does not press what it leaves, nor a row of a list that it moved.
    let mut drag = |[from_x, from_y]: [f32; 2], [to_x, to_y]: [f32; 2]| {
        sample.ui.touch_down(from_x, from_y, 0.0);
        sample.ui.touch_move(to_x, to_y, 0.05);
        let pressed = sample.ui.touch_up(to_x, to_y, 0.2);
        sample.show();
        pressed
    };
    let unit = SCREEN.unit;
    assert_eq!(drag([x + 9.0, y + 9.0], [x + 9.0 + 3.0 * unit, y + 10.0]), Some(Ask::Item(2)));
    assert_eq!(drag([x + 9.0, y + 9.0], [x - 9.0, y + 9.0]), None);
    assert_eq!(drag([x + 9.0, y + 9.0], [x + 9.0, y + 9.0 - 3.0 * unit]), None);
    drag([x + 9.0, y + 9.0], [x + 9.0, y + 99.0]);
    // Nor one of a list that is at its end already.
    assert_eq!(drag([x + 9.0, y + 9.0], [x + 9.0, y + 9.0 + 3.0 * unit]), None);
    let fling = |sample: &mut Sample| {
        sample.ui.touch_down(300.0, 400.0, 0.0);
        assert!(!sample.ui.touch_move(300.0, 396.0, 0.01));
        assert!(sample.ui.touch_move(300.0, 300.0, 0.02));
        assert_eq!(sample.ui.touch_up(300.0, 300.0, 0.03), None);
    };
    fling(&mut sample);
    assert!(sample.ui.tick(0.016));
    sample.show();
    let at = sample.scrolled();
    assert!(at > 96.0, "{at}");
    // Another page has a list of its own in the same place.
    let other = |p: &mut Page<Ask>| p.el("div", &["page"], |p| p.el("div", &["goals"], |p| {
        (0..20).for_each(|n| p.press("div", &["row"], Ask::Item(n), |_| {}));
    }));
    sample.ui.show(other);
    assert!(!sample.ui.tick(0.016));
    sample.ui.show(other);
    assert_eq!(sample.scrolled(), 0.0);
    // The finger is still down while the page changes to one without a list.
    sample.show();
    sample.ui.touch_down(300.0, 300.0, 1.0);
    sample.ui.show(|p| p.el("div", &["page"], |_| {}));
    assert!(!sample.ui.touch_move(300.0, 200.0, 1.01));
}

#[test]
fn the_pad_alone_reaches_everything() {
    let mut sample = Sample::new();
    let mut seen = Vec::new();
    for way in [Way::Right].into_iter().chain([Way::Down; 40]) {
        sample.ui.step(way);
        sample.show();
        seen.extend(sample.ui.focused().filter(|ask| !seen.contains(ask)));
    }
    assert!((0..20).all(|n| seen.contains(&Ask::Item(n))) && seen.len() > 20, "{seen:?}");
}

#[test]
fn what_finds_no_room_in_the_atlas_is_not_drawn() {
    let mut sample = Sample::new();
    let whole = sample.show();
    sample.ui.empty_atlas();
    while !sample.ui.is_full() {
        sample.ui.add_picture(Atlas::SIDE, 8, |_, _| [0; 4]);
    }
    let letters = |shapes: &[Shape]| shapes.iter().filter(|s| s.kind == FILL && s.from != Atlas::WHITE).count();
    let left = sample.show();
    assert!(letters(&whole) > 0);
    assert_eq!((letters(&left), left.len()), (0, whole.len() - letters(&whole)));
    // An empty atlas has room again.
    sample.ui.empty_atlas();
    assert_eq!(sample.show(), whole);
}

#[test]
fn a_frame_keeps_clear_of_words_at_the_sides() {
    // A made-up look: a frame whose outer four pixels show, and one full letter, H.
    let frame: String = (0..24usize * 24)
        .map(|n| if (n % 24).min(n / 24).min(23 - n % 24).min(23 - n / 24) < 4 { "02" } else { "00" })
        .collect();
    let look = Look::read(&format!("text #ffffff\nback #000000\npalette - #000000 #ffffff\nframe {frame}\nletter 72 ffffffffffffff00")).unwrap();
    let style = "
button { width: 400px; height: 200px; padding: 8px; border: 0; frame: 16px; font-family: game; font-size: 40px; }
.page { display: flex; flex-direction: column; }
.near { text-align: left; }
";
    let mut ui: Ui<Ask> = Ui::new(SCREEN, Some(look), &[style], (5.0, 5.0, "")).unwrap();
    // One element holds both: only the first element of a page is laid out.
    ui.show(|p| {
        p.el("div", &["page"], |p| {
            p.button(&["near"], Ask::Item(0), |p| p.text("H"));
            p.button(&[], Ask::Item(1), |p| p.text("H"));
        });
    });
    // The size of the frame's top left corner tile: 8 of the game's pixels at the frame's scale.
    let corner = |item: usize| {
        let [x, y, ..] = ui.rect(&Ask::Item(item)).unwrap();
        ui.list().shapes.iter().find(|s| s.from != Atlas::WHITE && s.to[0] == x && s.to[1] == y).unwrap().to[2]
    };
    assert_eq!((corner(0), corner(1)), (8.0, 16.0));
}

#[test]
fn a_box_is_as_high_as_its_lines() {
    let style = "
.card { box-sizing: border-box; display: flex; flex-direction: column; padding: 4px; border: 1px solid #2f3545; font-size: 19.968px; line-height: 1.2; }
.hint { flex: none; padding: 2px 12px 0; }
";
    let mut ui: Ui<Ask> = Ui::new(Screen { width: 1920.0, height: 1080.0, unit: 6.75, ratio: 2.25 }, None, &[style], (0.0, 0.0, "")).unwrap();
    for width in (0..4000).map(|n| 700.0 + n as f32 * 0.3) {
        let words = "Hidden: the game only. Beside the game: a column of panels. On the second screen: panels, saves and Tweaks on the smaller screen.";
        ui.show(|p| p.sized("div", &["card"], Own { width: Some(width), ..Own::default() }, |p| p.press("div", &["hint"], Ask::Item(0), |p| p.text(words))));
        let [_, top, _, high] = ui.rect(&Ask::Item(0)).unwrap();
        let letters = ui.list().shapes.iter().filter(|s| s.kind == FILL && s.from != Atlas::WHITE);
        let lowest = letters.map(|s| s.to[1] + s.to[3]).fold(0.0, f32::max);
        assert!(lowest <= top + high + 20.0, "{width}: letters to {lowest}, the box from {top} for {high}");
    }
}

#[test]
fn a_letter_wider_than_sixteen_dots_is_one_glyph() {
    let wide = |letter: u32, advance: u8, row: &str| format!("\nwide {letter} {advance} {}", row.repeat(16));
    let text = format!("text #ffffff\nback #000000\npalette - #000000 #ffffff\nframe {}", "01".repeat(24 * 24));
    let look = Look::read(&(text + &wide(77, 16, "ffff") + &wide(77, 8, "fc00") + &wide(65, 16, "fffc"))).unwrap();
    let mut cache = crate::letters::GlyphCache::new(Some(look));
    let set = cache.set(true, false, 40.0);
    for (letter, advance, across) in [('M', 48.0, 64.0), ('m', 48.0, 64.0), ('A', 32.0, 32.0)] {
        let index = cache.find(set, letter);
        let glyph = cache.glyph(set, index);
        assert_eq!((glyph.advance, glyph.size), (advance, [across, 32.0]));
    }
}
