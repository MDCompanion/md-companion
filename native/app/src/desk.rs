// SPDX-License-Identifier: GPL-3.0-only
//! The program as the menus see it (`mdmenus::Program`): facts, settings and layouts. What the player chooses is queued
//! in `queue`, and the program acts on it once the menus have handled the press.

use crate::clock;
use mdmenus::{Chosen, Facts, Local, Program};
use mdprogram::keys::{Keymap, Places, KEPT_KEYS, KEPT_PAD};
use mdprogram::settings::Settings;
use std::collections::VecDeque;

pub struct Desk {
    pub facts: Facts,
    pub settings: Settings,
    keys: Keymap,
    pub pad: Keymap,
    pub queue: VecDeque<Chosen>,
}

impl Desk {
    pub fn new(facts: Facts, settings: Settings) -> Desk {
        let mut desk = Desk {
            facts,
            settings,
            keys: Keymap::keys(false, &Places::new()),
            pad: Keymap::pad(false, &Places::new()),
            queue: VecDeque::new(),
        };
        desk.read_buttons(&(Places::new(), Places::new()));
        desk
    }

    /// Reads the layouts for the current game again, with the player's changes.
    /// `own`: where the game puts actions on the keyboard and on the controller.
    pub fn read_buttons(&mut self, (keys, pad): &(Places, Places)) {
        self.keys = Keymap::keys(self.facts.game.six_button, keys);
        self.keys.load(self.settings.raw(KEPT_KEYS));
        self.pad = Keymap::pad_on(self.facts.device.starting, pad);
        self.pad.load(self.settings.raw(KEPT_PAD));
    }

    pub fn get(&self, key: &str) -> String {
        self.settings.get(key, &self.facts.game.traits, self.facts.device.starting)
    }
}

impl Program for Desk {
    fn facts(&self) -> &Facts {
        &self.facts
    }
    fn settings(&self) -> &Settings {
        &self.settings
    }
    fn settings_mut(&mut self) -> &mut Settings {
        &mut self.settings
    }
    fn maps(&self) -> (&Keymap, &Keymap) {
        (&self.keys, &self.pad)
    }
    fn maps_mut(&mut self) -> (&mut Keymap, &mut Keymap) {
        (&mut self.keys, &mut self.pad)
    }
    fn now(&self) -> u64 {
        mdprogram::disk::now()
    }
    fn local(&self, ms: u64) -> Local {
        clock::local(ms)
    }
    fn chosen(&mut self, what: Chosen) {
        self.queue.push_back(what);
    }
}
