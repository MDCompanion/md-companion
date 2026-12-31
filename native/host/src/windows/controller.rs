// SPDX-License-Identifier: GPL-3.0-only
//! XInput gives a snapshot. The shared host turns it into menu edges and a sample for the next frame.

use crate::pad::{self, Axes, Change, Pads};
use crate::{Event, Pad};
use std::time::{Duration, Instant};

// XINPUT_STATE, including the inline XINPUT_GAMEPAD.
#[repr(C)]
#[derive(Default)]
struct State {
    packet: u32,
    buttons: u16,
    triggers: [u8; 2],
    sticks: [i16; 4],
}
const _: () = assert!(size_of::<State>() == 16);

#[link(name = "xinput1_4", kind = "raw-dylib")]
extern "system" {
    fn XInputGetState(index: u32, state: *mut State) -> u32;
}

impl State {
    fn read(index: u32) -> Option<Self> {
        let mut state = Self::default();
        // SAFETY: the index is in 0..4 and state holds the complete XINPUT_STATE.
        let ok = unsafe { XInputGetState(index, &mut state) == 0 };
        ok.then_some(state)
    }

    // XInput Back is the standard pad's Select. Its face buttons have A at the bottom.
    fn buttons(&self) -> u32 {
        let bits = u32::from(self.buttons);
        // D-pad, shoulders and face buttons each have the same order as the host's bits.
        let mut out = (bits & 0x030f) | ((bits >> 12) * pad::A);
        for (bit, button) in [(0x10, pad::START), (0x20, pad::SELECT), (0x40, pad::L3), (0x80, pad::R3)] {
            if bits & bit != 0 {
                out |= button;
            }
        }
        out
    }

    fn axes(&self) -> Axes {
        // XInput points up, the host points down. Negate after conversion, including for -32768.
        let [x, y, rx, ry] = self.sticks.map(|v| f32::from(v) / if v < 0 { 32768.0 } else { 32767.0 });
        Axes {
            sticks: [x, -y, rx, -ry],
            triggers: self.triggers.map(|v| f32::from(v) / 255.0),
            hat: [0.0; 2],
        }
    }
}

#[derive(Default)]
struct Slot {
    connected: bool,
    buttons: u32,
    /// Already down when Windows handed us the controller. Held, but never a new tap.
    initial: u32,
}

impl Slot {
    fn sample(&mut self, id: i32, state: Option<State>, pads: &mut Pads, returning: bool, mut send: impl FnMut(Event)) {
        let Some(state) = state else {
            if self.connected {
                *self = Self::default();
                send(Event::LetGo(Some(id)));
                if let Some(change) = pads.gone(id) {
                    change.events().for_each(&mut send);
                }
                send(Event::Controller { pad: id, name: None });
            }
            return;
        };
        let connected = !self.connected;
        if connected {
            self.connected = true;
            send(Event::Controller { pad: id, name: Some(format!("XInput {}", id + 1)) });
        }
        let buttons = state.buttons();
        let axes = state.axes();
        // Never send a held button into a menu or binding capture as a new press.
        let mut report = |change: Change| {
            if returning || connected {
                self.initial |= change.down;
            } else {
                // A real re-press before the next frame is still a tap.
                self.initial &= !change.down;
                change.events().for_each(&mut send);
            }
        };
        let released = self.buttons & !buttons;
        let pressed = buttons & !self.buttons;
        self.buttons = buttons;
        if released != 0 {
            report(pads.key(id, released, false));
        }
        if pressed != 0 {
            report(pads.key(id, pressed, true));
        }
        // Pads owns the thresholds for triggers and both sticks. Keep the continuous axes as well.
        report(pads.axes(id, &axes));
        if connected && !returning {
            send(Event::LetGo(None));
        }
    }
}

#[derive(Default)]
pub(super) struct Controllers {
    slots: [Slot; 4],
    pads: Pads,
    next: Option<Instant>,
    probe: Option<Instant>,
}

impl Controllers {
    pub fn focus(&mut self, active: bool, mut send: impl FnMut(Event)) {
        if active {
            self.scan(Instant::now(), true, State::read, send);
        } else {
            self.next = None;
            self.probe = None;
            // The key and pointer releases arrive on the same channel after this focus message.
            send(Event::LetGo(None));
            for slot in &mut self.slots {
                slot.buttons = 0;
                slot.initial = 0;
            }
            while let Some(change) = self.pads.clear() {
                change.events().for_each(&mut send);
            }
        }
    }

    pub fn wait(&self, now: Instant) -> Option<Duration> {
        self.next.map(|at| at.saturating_duration_since(now))
    }

    /// Also sample at frame time. Querying empty slots can be slow, so probe those separately.
    pub fn poll(&mut self, now: Instant, frame: bool, send: impl FnMut(Event)) {
        let Some(at) = self.next else { return };
        if now < at && !frame {
            return;
        }
        self.scan(now, false, State::read, send);
    }

    fn scan(
        &mut self,
        now: Instant,
        returning: bool,
        mut read: impl FnMut(u32) -> Option<State>,
        mut send: impl FnMut(Event),
    ) {
        let probe = returning || self.probe.is_none_or(|at| now >= at);
        if probe {
            self.probe = Some(now + Duration::from_secs(1));
        }
        self.next = self.probe;
        for (index, slot) in self.slots.iter_mut().enumerate() {
            if !slot.connected && !probe {
                continue;
            }
            slot.sample(index as i32, read(index as u32), &mut self.pads, returning, &mut send);
            if slot.connected {
                self.next = Some(now + Duration::from_millis(8));
            }
        }
        if returning {
            // Empty frames during focus loss must not count as a real release. Start the shared
            // wait again only once every controller's actual state is available for the next frame.
            send(Event::LetGo(None));
        }
    }

    pub fn take(&mut self, out: &mut Vec<Pad>) {
        self.pads.take(out);
        for pad in out {
            // Pads also records every down edge in pressed. Discard just the silent ones,
            // preserving short presses from other controllers when one is plugged in.
            pad.pressed &= !std::mem::take(&mut self.slots[pad.device as usize].initial);
        }
    }
}

#[test]
fn physical_positions_are_independent_of_the_game_layout() {
    let button = |buttons| State { buttons, ..State::default() }.buttons();
    assert_eq!(button(0x4000), pad::X);
    assert_eq!(button(0x1000), pad::A);
    assert_eq!(button(0x2000), pad::B);
    assert_eq!(button(0x8000), pad::Y);
    assert_eq!(button(0x0120), pad::SELECT | pad::L1);
    assert_eq!(button(0x0210), pad::START | pad::R1);
}

#[test]
fn focus_and_unplug_release_stick_edges_and_buttons_without_losing_the_real_sample_on_return() {
    let mut input = Controllers::default();
    let mut events = Vec::new();
    let mut frame = Vec::new();
    let state = || State { buttons: 0x0080, triggers: [0, 255], sticks: [0, 0, i16::MAX, i16::MIN], ..State::default() };
    let neutral = |id: u32| (id == 0).then(State::default);
    input.scan(Instant::now(), true, neutral, |e| events.push(e));
    assert!(matches!(events.first(), Some(Event::Controller { pad: 0, name: Some(_) })));
    input.slots[0].sample(0, Some(state()), &mut input.pads, false, |e| events.push(e));
    let lost = events.len();
    input.focus(false, |e| events.push(e));
    assert!(matches!(events.get(lost), Some(Event::LetGo(None))));
    input.take(&mut frame);
    assert!(frame.is_empty());
    input.scan(Instant::now(), true, neutral, |e| events.push(e));
    input.slots[0].sample(0, Some(state()), &mut input.pads, false, |e| events.push(e));
    input.take(&mut frame);
    let held = pad::R3 | pad::R2 | ((pad::RIGHT | pad::DOWN) * pad::RIGHT_STICK);
    assert_eq!(frame[0].held, held);
    assert_eq!(frame[0].sticks, [0.0, 0.0, 1.0, 1.0]);
    let unplug = events.len();
    input.slots[0].sample(0, None, &mut input.pads, false, |e| events.push(e));
    assert!(matches!(events.get(unplug), Some(Event::LetGo(Some(0)))));
    assert!(matches!(events.last(), Some(Event::Controller { pad: 0, name: None })));
    input.take(&mut frame);
    assert!(frame.is_empty());
    for edge in [true, false] {
        let mut bits = Vec::new();
        for event in &events {
            if let Event::Button { button, down, .. } = event {
                if *down == edge {
                    bits.push(*button);
                }
            }
        }
        assert_eq!(bits.len(), 8);
        for sample in bits.chunks_exact(4) {
            assert_eq!(sample.iter().fold(0, |all, bit| all | *bit), held);
        }
    }
}

#[test]
fn a_chord_held_through_empty_frames_or_connection_is_a_snapshot_not_a_press() {
    let mut input = Controllers::default();
    let mut events = Vec::new();
    let mut frame = Vec::new();
    let held = |id: u32| (id == 0).then(|| State { buttons: 0x0220, sticks: [0, 0, i16::MAX, 0], ..State::default() });
    let now = Instant::now();
    input.scan(now, false, held, |e| events.push(e));
    assert!(matches!(events.as_slice(), [Event::Controller { name: Some(_), .. }, Event::LetGo(None)]));
    input.focus(false, |e| events.push(e));
    input.take(&mut frame);
    assert!(frame.is_empty());
    events.clear();
    input.scan(now, true, held, |e| events.push(e));
    input.scan(now, false, held, |e| events.push(e));
    assert!(matches!(events.as_slice(), [Event::LetGo(None)]));
    input.take(&mut frame);
    assert_eq!(frame[0].held, pad::SELECT | pad::R1 | (pad::RIGHT * pad::RIGHT_STICK));
    assert_eq!(frame[0].pressed, 0);
    assert_eq!(frame[0].sticks[2], 1.0);
    input.scan(now, false, |_| Some(State::default()), |_| {});
    events.clear();
    input.scan(now, false, held, |e| events.push(e));
    assert_eq!(events.len(), 3);
    assert!(events.iter().all(|e| matches!(e, Event::Button { down: true, .. })));
}
