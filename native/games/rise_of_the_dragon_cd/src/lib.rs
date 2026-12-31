// SPDX-License-Identifier: GPL-3.0-only
//! Rise of the Dragon (US Sega CD): the case, what is carried and worn, and the way about, with the game's clock.

pub mod added;
mod alphabet;
mod hand;
mod look;
mod now;
mod pages;
mod picture;
mod story;
#[cfg(test)]
mod tests;
mod times;

use mdpages::ui::{Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Kind, Room, Style};
use shared::facts::{self, Table};
use shared::pages::{Follows, Pages, Row, Squares};
use shared::{Module, View};

use alphabet::Alphabet;
use now::{Link, Watch};

pub const DISC_MARK: &str = "2C56496FB537D48A4AC4DA2FC864F5F2A7A59FA9";

pub static MODULE: Module = Module {
    game: &facts::Game {
        id: "cd-8f36df0e",
        title: "Rise of the Dragon",
        six_button: false,
        speed_steps: false,
        tall_table: false,
        button_names: Table(&[("A", "Open or close your inventory"), ("B", "Inspect what you point at"), ("C", "Use, take, talk or leave"), ("Start", "Pause or resume")]),
        touch_names: Table(&[]),
        right_stick: Table(&[]),
        title_buttons: &[],
        buttons_help: Some("On the station map, <b>B</b> shows how long the trip will take and <b>C</b> starts it."),
        pad: Table(&[]),
        keys: Table(&[]),
        settings: Table(&[]),
        save: None,
        no_save: false,
        eeprom: None,
    },
    cartridges: &[],
    tweaks: &[],
    picture: || Box::new(picture::OwnPicture::default()),
    view: || Box::new(Reader),
    pages: Some(&Pages {
        rows: &[shared::pages::THEME, STILL_TO_DO, APPOINTMENTS],
        squares: Squares { left: false, top: false },
        open: |with| {
            let asked = asked(&with.kept);
            let letters = Alphabet::open(with.disc);
            with.show(Companion(Watch::default(), asked, None, letters))
        },
        earlier: None,
    }),
    hands: Some(&hand::HANDS),
    slow_down: None,
    at_title: |_| None,
};

const STILL_TO_DO: Row = Row {
    name: "still-to-do",
    label: "Still to do",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "off",
    hint: "Case lists unfinished business and Places repeats it under each place. Off, your notes, files and countdowns stay.",
};

const APPOINTMENTS: Row = Row {
    name: "appointments-messages",
    label: "Appointments and messages",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "off",
    hint: "Case lists a meeting you agreed to and a waiting videophone message, and Places repeats each under its place.",
};

/// The player's choices for `STILL_TO_DO` and `APPOINTMENTS`.
fn asked(kept: &Kept) -> [bool; 2] {
    [STILL_TO_DO, APPOINTMENTS].map(|row| kept.is_on(row.name, false))
}

struct Reader;

impl View for Reader {
    type Seen = ();
    fn read(&mut self, _: &[u8], _: &[u8], _: u64) {}
}

/// The second field is what `asked` gave, the third the last whole look read, the fourth the letters for it.
#[derive(Default)]
struct Companion(Watch, [bool; 2], Option<look::Art>, Alphabet);

impl Companion {
    /// Takes over a look just read, or keeps the last one, with the letters as soon as they are whole.
    fn wear(&mut self, read: Option<look::Art>) {
        let Some(mut art) = read.or_else(|| self.2.clone()) else { return };
        if let Some(letters) = &self.3.whole {
            art.look.letters.clone_from(letters);
        }
        self.0.changed |= self.2.as_ref() != Some(&art);
        self.2 = Some(art);
    }
}

impl Follows for Companion {}

impl Game for Companion {
    type Ask = Link;

    const STYLE: Style = Style { sheets: &[pages::SHEET], letters: [5.2, 6.4], look: &[pages::LOOK] };

    fn look(&self) -> Option<&Look> {
        self.2.as_ref().map(|art| &art.look)
    }

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.0.after_frame(c, kept);
        let asked = asked(kept);
        self.0.changed |= asked != self.1;
        self.1 = asked;
        // The game draws its date box and icon only in some places: the last whole reading stays.
        if c.frame % 30 == 0 {
            self.3.follow(c.ram);
            self.wear(look::read(&c.vdp.vram[..], &c.vdp.cram));
        }
    }

    fn state(&mut self) -> String {
        self.0.state()
    }

    fn set_state(&mut self, state: &str, _: u64) {
        self.0.set_state(state);
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.0.changed)
    }

    /// Every page begins with the date and the time, once a case is read.
    fn status_shown(&self, _: &str) -> u8 {
        if self.0.now.is_some() { picture::DATE } else { 0 }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![
            Entry::new("case", "Case"),
            Entry::new("files", "Files"),
            Entry::new("things", "Things"),
            Entry::new("places", "Places"),
            Entry::new("place", "Place").kind(Kind::Detail),
        ]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<Link>>) {
        let [todo, dates] = self.1;
        let art = self.2.as_ref().filter(|_| room.look.is_some());
        pages::page(p, self.0.now.as_ref(), art, |p, now| match id {
            "files" => pages::files(p, now, todo),
            "things" => pages::things(p, now),
            "places" => pages::places(p, now, &now.places, todo, dates),
            "place" => match self.0.selection.and_then(|link| now.destination(link)) {
                Some(place) => pages::places(p, now, std::slice::from_ref(place), todo, dates),
                None => p.text("This link is no longer current. Choose Back to return."),
            },
            _ => pages::case(p, now, todo, dates),
        });
    }

    fn ask(&mut self, link: Link, _: &mut Kept) -> Option<&'static str> {
        self.0.now.as_ref()?.destination(link)?;
        self.0.selection = Some(link);
        Some("place")
    }
}
