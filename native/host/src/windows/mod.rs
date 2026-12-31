// SPDX-License-Identifier: GPL-3.0-only
//! The host on Windows. The main thread owns the window and only passes on what happens to
//! it, because Windows keeps that thread busy for as long as a border is dragged. The program and OpenGL are on a second
//! thread, which reads a channel.
//!
//! Not there yet: choosing files and a second screen.

mod controller;
mod folder;
mod input;
mod speaker;
pub(crate) mod wgl;
mod window;

use crate::gl::{eglGetDisplay, Ptr};
use crate::picture::Graphics;
use crate::speaker::Speaker;
use crate::{note, About, Ask, Entry, Event, How, Make, Next, Program, Screen, Shell, Size, Step};
use controller::Controllers;
use std::fs::File;
use std::io;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};
use wgl::Display;
pub use window::say;
use window::Pane;

const NO_OPENGL: &str = "This PC's graphics driver has no OpenGL that MD Companion can use.";

thread_local! {
    static DESKTOP: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Only the dedicated window renderer uses Windows display scaling. Other programs on the same
/// computer can render handheld screens into memory.
pub fn in_window() -> bool {
    DESKTOP.get()
}

/// What the program's thread is told.
enum Told {
    /// The window has another size, or has to be drawn again.
    Screen,
    /// The player came to the window from another program.
    Front,
    /// A modal dialog can take the focus even when the app stays in front.
    Focus(bool),
    Input(Event),
    /// The player closes the window.
    Close,
    Woken,
    Asked(Ask),
    /// The player closed the dialog for folders, with a folder or without.
    Picked { tag: u16, place: Option<String> },
}

struct Windows(Sender<Told>);

impl Shell for Windows {
    fn ask(&self, ask: Ask) {
        let _ = self.0.send(Told::Asked(ask));
    }

    fn wake(&self) {
        let _ = self.0.send(Told::Woken);
    }

    fn give_way(&self) {
        #[link(name = "kernel32", kind = "raw-dylib")]
        extern "system" {
            fn GetCurrentThread() -> Ptr;
            fn SetThreadPriority(thread: Ptr, priority: i32) -> i32;
        }
        const BELOW_NORMAL: i32 = -1;
        // SAFETY: the handle always means the calling thread and need not be closed; a refusal changes nothing.
        unsafe { SetThreadPriority(GetCurrentThread(), BELOW_NORMAL) };
    }

    fn can_pick_bios(&self) -> bool {
        true
    }

    fn list(&self, folder: &str) -> io::Result<Vec<Entry>> {
        folder::list(folder)
    }

    fn open(&self, file: &str, how: How) -> io::Result<File> {
        match how {
            // The standard library lets other programs go on writing, renaming and deleting the file.
            How::Read => File::open(file),
            How::Write => Err(io::ErrorKind::Unsupported.into()),
        }
    }
}

/// Lets the window go when it is dropped, however the program's thread ends.
struct Farewell(Ptr);

impl Drop for Farewell {
    fn drop(&mut self) {
        window::post(self.0, window::DONE, 0);
    }
}

/// Runs the program in a window until the player closes it. An error is a sentence for the log.
pub fn run(about: About, make: Make) -> Result<(), String> {
    let (tell, heard) = channel();
    // A pointer cannot be passed to a thread, its number can.
    let handle = window::open(tell.clone())? as usize;
    let (alive, closed) = channel::<()>();
    let program = std::thread::Builder::new()
        .name("program".into())
        .spawn(move || {
            let _alive = alive;
            drive(handle as Ptr, about, make, tell, heard)
        })
        .map_err(|why| format!("no thread for the program: {why}"))?;
    window::serve(closed);
    match program.join() {
        Ok(Ok(())) => Ok(()),
        Ok(Err(why)) => {
            note(&format!("picture: {why}"));
            window::say(NO_OPENGL);
            Ok(())
        }
        Err(_) => Err("the program broke off".into()),
    }
}

/// The program's thread. An error means that there is no usable OpenGL; the program was not made then, and the window was
/// never seen.
fn drive(handle: Ptr, about: About, make: Make, tell: Sender<Told>, heard: Receiver<Told>) -> Result<(), String> {
    // Declared first and so dropped last: the window outlives the program and the picture.
    let _farewell = Farewell(handle);
    let display = Display::open(handle)?;
    DESKTOP.set(true);
    let mut program = make(about, Arc::new(Windows(tell)));
    // SAFETY: `display` lives as long as `graphics`.
    let mut graphics = Graphics::new(unsafe { eglGetDisplay(display.as_ptr()) }, None);
    let mut size = None;
    fit(handle, &mut size, program.as_mut(), &mut graphics);
    program.wake();
    window::post(handle, window::READY, 0);

    let mut frames = Frames::default();
    let mut controllers = Controllers::default();
    let mut pads = Vec::new();
    let mut sound = Vec::new();
    let mut speaker = Speaker::<speaker::Stream>::new();
    // The dialog for folders is open. It is on the main thread, so everything here goes on.
    let mut choosing = None;
    'running: loop {
        let now = Instant::now();
        let next = program.next();
        if frames.next.is_some() && !matches!(next, Next::Frames(_)) {
            speaker.close();
        }
        let time = match next {
            Next::After(wait) => Some(now + wait),
            _ => None,
        };
        let due = frames.schedule(next, size.is_some(), now).or(time);
        let retry = graphics.failing().then(|| now + Duration::from_secs(1));
        let deadline = due.into_iter().chain(retry).min();
        let first = wait(&heard, &mut controllers, program.as_mut(), deadline);

        // While a border is dragged many of these come at once, and the picture is drawn once for all of them.
        let (mut screen, mut woken, mut front) = (false, false, false);
        for told in first.into_iter().chain(heard.try_iter()) {
            match told {
                Told::Screen => screen = true,
                Told::Close | Told::Asked(Ask::Quit) => break 'running,
                Told::Woken => woken = true,
                Told::Front => front = true,
                Told::Focus(active) => controllers.focus(active, |event| program.event(event)),
                Told::Input(event) => program.event(event),
                // Only one dialog at a time. Keep its tag until the window replies.
                Told::Asked(Ask::PickFolder { tag, .. })
                    if choosing.is_none() && window::post(handle, window::PICK_FOLDER, tag.into()) =>
                {
                    choosing = Some(tag);
                }
                Told::Picked { tag, place } => {
                    if choosing == Some(tag) {
                        // A failed or cancelled choice can be retried as soon as the program gets the answer.
                        choosing = None;
                        program.event(Event::Picked { tag, place });
                    }
                }
                // Includes a failed PostMessage: the program must never be left waiting for a result.
                Told::Asked(Ask::PickFolder { tag, .. } | Ask::PickFile { tag } | Ask::SaveAs { tag, .. }) => {
                    program.event(Event::Picked { tag, place: None });
                }
                // One window, with a physical keyboard and no persistent folder permissions.
                Told::Asked(
                    Ask::SecondScreen(_) | Ask::Forget { .. } | Ask::Sixty(_) | Ask::ScreenSleep(_) | Ask::Type(_),
                ) => {}
            }
        }
        if screen {
            fit(handle, &mut size, program.as_mut(), &mut graphics);
        }
        if front {
            program.event(Event::Front);
        }
        let now = Instant::now();
        controllers.poll(now, frames.next.is_some_and(|at| now >= at), |event| program.event(event));
        if woken {
            program.event(Event::Woken);
        } else if time.is_some_and(|time| Instant::now() >= time) {
            program.event(Event::Time);
        }
        // Events above can close a menu, pause a game or change its speed.
        let now = Instant::now();
        let was_playing = frames.next.is_some();
        let playing = frames.schedule(program.next(), size.is_some(), now).is_some();
        if !playing || !was_playing {
            // A tap in a menu is not a short press in the game.
            controllers.take(&mut pads);
        }
        if !playing && was_playing {
            speaker.close();
        }
        let count = frames.due(now);
        for i in 1..=count {
            sound.clear();
            controllers.take(&mut pads);
            program.frame(&Step { pads: &pads, seen: i == count }, &mut sound);
            speaker.push(&sound);
        }
        graphics.draw(program.as_mut());
    }
    program.sleep();
    let (_, underruns, dropped) = speaker.report();
    speaker.close();
    note(&format!("sound: {underruns} underruns, {dropped} pairs dropped"));
    graphics.window(Screen::Main, None);
    Ok(())
}

/// A controller can operate a menu that would otherwise sleep indefinitely. A poll with no edges
/// must not keep restarting the program's timer or request another picture.
fn wait(
    heard: &Receiver<Told>,
    controllers: &mut Controllers,
    program: &mut dyn Program,
    until: Option<Instant>,
) -> Option<Told> {
    loop {
        let now = Instant::now();
        let left = until.map(|at| at.saturating_duration_since(now));
        let Some(delay) = left.into_iter().chain(controllers.wait(now)).min() else {
            return heard.recv().ok();
        };
        if let Ok(told) = heard.recv_timeout(delay) {
            return Some(told);
        }
        let now = Instant::now();
        if until.is_some_and(|at| now >= at) {
            return None;
        }
        let mut changed = false;
        controllers.poll(now, false, |event| {
            changed = true;
            program.event(event);
        });
        if changed {
            return None;
        }
    }
}

/// Tells the program the window's size if it is a new one, and has the window drawn again. The size is read here and not
/// sent, so that the last one always counts.
fn fit(handle: Ptr, known: &mut Option<Size>, program: &mut dyn Program, graphics: &mut Graphics) {
    // Keep the app's layout while minimised, but suspend the frame clock.
    let Some(size) = window::size(handle) else {
        *known = None;
        return;
    };
    if known.replace(size) != Some(size) {
        program.event(Event::Screen { screen: Screen::Main, size: Some(size) });
    }
    graphics.window(Screen::Main, Some(Box::new(Pane { handle, size })));
}

/// The window has no vsync timestamps. Keep deadlines relative to the first frame, so an early wake,
/// a slow swap or a resize never restarts a frame's wait.
#[derive(Default)]
struct Frames {
    interval: Duration,
    next: Option<Instant>,
}

impl Frames {
    fn schedule(&mut self, next: Next, visible: bool, now: Instant) -> Option<Instant> {
        match next {
            Next::Frames(rate) if visible => {
                let interval = Duration::from_secs_f64(1.0 / rate);
                if self.interval != interval || self.next.is_none() {
                    self.interval = interval;
                    self.next = Some(now);
                }
            }
            _ => self.next = None,
        }
        self.next
    }

    fn due(&mut self, now: Instant) -> u32 {
        let Some(at) = &mut self.next else { return 0 };
        let mut count = 0;
        while *at <= now && count < 3 {
            *at += self.interval;
            count += 1;
        }
        // As on the handheld, do not replay a long stall.
        if *at <= now {
            *at = now + self.interval;
        }
        count
    }
}

#[test]
fn frame_deadlines_survive_events_but_not_a_pause() {
    let mut frames = Frames::default();
    let now = Instant::now();
    let rate = Next::Frames(50.0);
    frames.schedule(rate, true, now);
    assert_eq!(frames.due(now), 1);
    let early = now + Duration::from_millis(15);
    assert_eq!(frames.schedule(rate, true, early), Some(now + Duration::from_millis(20)));
    assert_eq!(frames.due(early), 0);
    let late = now + Duration::from_secs(1);
    assert_eq!(frames.due(late), 3);
    assert_eq!(frames.due(late), 0);
    assert_eq!(frames.schedule(rate, false, late), None);
    assert_eq!(frames.schedule(rate, true, late), Some(late));
    assert_eq!(frames.schedule(Next::Event, true, late), None);
    assert_eq!(frames.due(late), 0);
}
