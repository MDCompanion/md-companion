// SPDX-License-Identifier: GPL-3.0-only
//! The host on Linux, for handhelds without a window system: one thread that polls the file descriptors of KMS, the
//! input devices and the signals.

mod folder;
mod input;
mod panels;
mod speaker;
mod sys;

use crate::pace::{monotonic, Pace};
use crate::pad::Pad;
use crate::picture::Graphics;
use crate::speaker::Speaker;
use crate::{note, About, Ask, Entry, Event, How, Make, Next, Screen, Shell, Step};
use input::{Action, Input};
use panels::Panels;
use speaker::Stream;
use std::fs::File;
use std::io::{self, Read, Write};
use std::os::fd::{AsRawFd, FromRawFd};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use sys::*;

struct Linux {
    asked: Mutex<Vec<Ask>>,
    woken: AtomicBool,
    /// An `eventfd` that ends the poll.
    bell: File,
    /// Where `Ask::SaveAs` puts a file, as nothing here lets the player choose a place.
    files: PathBuf,
}

impl Linux {
    fn ring(&self) {
        let _ = (&self.bell).write(&1u64.to_ne_bytes());
    }

    fn asked(&self) -> Vec<Ask> {
        core::mem::take(&mut *self.asked.lock().unwrap_or_else(|e| e.into_inner()))
    }
}

impl Shell for Linux {
    fn ask(&self, ask: Ask) {
        self.asked.lock().unwrap_or_else(|e| e.into_inner()).push(ask);
        self.ring();
    }

    fn wake(&self) {
        self.woken.store(true, Ordering::Release);
        self.ring();
    }

    fn give_way(&self) {
        // SAFETY: 0 is the calling thread, 10 the priority of background work.
        unsafe { setpriority(0, 0, 10) };
    }

    fn list(&self, folder: &str) -> io::Result<Vec<Entry>> {
        folder::list(folder)
    }

    fn open(&self, file: &str, how: How) -> io::Result<File> {
        if how == How::Write { File::create(file) } else { File::open(file) }
    }
}

/// A `signalfd` for the signals that ask the program to end. Create it before the first thread, so that they are blocked
/// in all threads.
fn end_signals() -> io::Result<File> {
    let mut signals = Signals([0; 128]);
    // SAFETY: an all-zero sigset_t is an empty set, and nothing else owns the new file descriptor.
    unsafe {
        for signal in [SIGTERM, SIGINT, SIGHUP] {
            sigaddset(&mut signals, signal);
        }
        pthread_sigmask(SIG_BLOCK, &signals, core::ptr::null_mut());
        owned(signalfd(-1, &signals, NONBLOCK | CLOEXEC))
    }
}

/// # Safety
/// `fd` is an open file descriptor that nothing else closes, or negative after an error.
unsafe fn owned(fd: i32) -> io::Result<File> {
    if fd < 0 { Err(io::Error::last_os_error()) } else { Ok(File::from_raw_fd(fd)) }
}

/// Runs the program on a handheld's panels until the player or the system ends it. An error is a sentence for the log.
/// `about.two_screens` is set here.
pub fn run(mut about: About, make: Make) -> Result<(), String> {
    let failed = |why: io::Error| format!("the system gave no way to be woken: {why}");
    let mut signals = end_signals().map_err(failed)?;
    // SAFETY: nothing else owns the new file descriptor.
    let bell = unsafe { owned(eventfd(0, NONBLOCK | CLOEXEC)) }.map_err(failed)?;
    // Above the priority of ordinary processes, for steady frames.
    // SAFETY: 0 is this thread; a refusal changes nothing.
    unsafe { setpriority(0, 0, -8) };

    let mut panels = Panels::open()?;
    about.two_screens = panels.count() > 1;
    let shell = Arc::new(Linux {
        asked: Mutex::default(),
        woken: AtomicBool::new(false),
        bell,
        files: about.files.clone().unwrap_or_else(|| about.data.clone()),
    });
    let mut program = make(about, shell.clone());
    // SAFETY: the pointer is the GBM device of `panels`, which lives as long as `graphics`.
    let mut graphics = Graphics::new(unsafe { crate::gl::eglGetDisplay(panels.display()) }, Some(XRGB8888 as i32));
    let mut touch_screens = Vec::new();
    for screen in [Screen::Main, Screen::Second] {
        if let Some(window) = panels.window(screen as usize) {
            touch_screens.push((screen, window.size()));
            program.event(Event::Screen { screen, size: Some(window.size()) });
            graphics.window(screen, Some(window));
        }
    }
    let mut input = Input::new(touch_screens);
    let mut speaker = Speaker::<Stream>::new();
    let mut pace = Pace::default();
    pace.period(panels.period);
    let mut pads: Vec<Pad> = Vec::new();
    let mut sound: Vec<[i16; 2]> = Vec::with_capacity(4096);
    let (mut playing, mut leave) = (false, false);
    let mut looped = monotonic();
    // When the game last resumed, the frames since then, the late frames before it, and the time the frames took.
    let mut played = (Instant::now(), 0u32, 0u32, Duration::ZERO);
    input.open_new(&mut |action| {
        if let Action::Event(event) = action {
            program.event(event);
        }
    });
    program.wake();

    while !leave {
        let next = program.next();
        if playing != matches!(next, Next::Frames(_)) {
            playing = !playing;
            pace.stop();
            if playing {
                // Presses made in a menu are not meant for the game.
                input.pads.take(&mut pads);
                played = (Instant::now(), 0, pace.late, Duration::ZERO);
            } else {
                let (since, frames, late, spent) = played;
                let (_, underruns, dropped) = speaker.report();
                note(&format!(
                    "played {:.0} s: {frames} frames, {:.2} ms each with their pictures, {} late; sound ran dry {underruns} times, {dropped} pairs not heard since the start",
                    since.elapsed().as_secs_f32(),
                    spent.as_secs_f32() * 1000.0 / frames.max(1) as f32,
                    pace.late - late,
                ));
                speaker.pause();
            }
        }
        let mut until = None;
        let mut time = None;
        match next {
            Next::Frames(rate) => {
                pace.rate(rate);
                panels.ask_tick();
                until = panels.left();
            }
            Next::After(wait) => {
                time = Some(Instant::now() + wait);
                until = Some(wait);
            }
            Next::Event => {}
        }
        if graphics.failing() {
            until = Some(until.unwrap_or(Duration::MAX).min(Duration::from_secs(1)));
        }

        let fds = [signals.as_raw_fd(), shell.bell.as_raw_fd(), panels.fd()].into_iter().chain(input.fds());
        let mut polls: Vec<Poll> = fds.map(|fd| Poll { fd, events: POLLIN, happened: 0 }).collect();
        let millis = until.map_or(-1, |u| u.as_micros().div_ceil(1000).min(1 << 30) as i32);
        // SAFETY: the list is as long as it says.
        unsafe { poll(polls.as_mut_ptr(), polls.len() as _, millis) };

        let now = monotonic();
        if playing && now - looped > 1_000_000_000 {
            // The system had stopped the program, as it does while the lid is closed.
            pace.stop();
            speaker.pause();
        }
        looped = now;
        let mut some = [0u8; 256];
        leave = signals.read(&mut some).is_ok();
        let _ = (&shell.bell).read(&mut some);
        let tick = panels.tick();
        let count = tick.filter(|_| playing).map_or(0, |(at, _)| pace.tick(at));
        if count > 0 {
            // Requested before the work, so that a long frame does not miss the vsync after it.
            panels.ask_tick();
        }
        if let (1, Some((_, deadline))) = (count, tick) {
            if let Some(wait) = pace.wait(monotonic(), deadline) {
                std::thread::sleep(wait);
            }
        }

        let begun = Instant::now();
        let mut nothing = true;
        input.read(&mut |action| match action {
            Action::Event(event) => {
                nothing = false;
                program.event(event);
            }
            Action::Leave => leave = true,
        });
        for ask in shell.asked() {
            match ask {
                Ask::Quit => leave = true,
                Ask::SecondScreen(on) if panels.count() > 1 && on != graphics.has(Screen::Second) => {
                    let window = if on { panels.window(Screen::Second as usize) } else { None };
                    let size = window.as_ref().map(|window| window.size());
                    graphics.window(Screen::Second, window);
                    program.event(Event::Screen { screen: Screen::Second, size });
                }
                Ask::PickFolder { tag, .. } | Ask::PickFile { tag } => program.event(Event::Picked { tag, place: None }),
                Ask::SaveAs { tag, name, .. } => {
                    // A backup made earlier on the same day has the same name. It stays.
                    let (stem, end) = name.rsplit_once('.').unwrap_or((name.as_str(), "txt"));
                    let free = (2..).map(|n| format!("{stem}-{n}.{end}"));
                    let place = std::iter::once(name.clone()).chain(free).map(|name| shell.files.join(name)).find(|place| !place.exists());
                    let place = place.and_then(|place| place.to_str().map(String::from));
                    program.event(Event::Picked { tag, place });
                }
                Ask::SecondScreen(_) | Ask::Forget { .. } | Ask::Sixty(_) | Ask::ScreenSleep(_) | Ask::Type(_) => {}
            }
        }
        if shell.woken.swap(false, Ordering::Acquire) {
            nothing = false;
            program.event(Event::Woken);
        }
        if nothing && time.is_some_and(|time| Instant::now() >= time) {
            program.event(Event::Time);
        }

        if count > 0 {
            input.pads.take(&mut pads);
            // An event may have opened a menu.
            if matches!(program.next(), Next::Frames(_)) {
                for i in 1..=count {
                    sound.clear();
                    program.frame(&Step { pads: &pads, seen: i == count }, &mut sound);
                    speaker.push(&sound);
                }
            }
        }
        // If a page flip has completed meanwhile, the panel is free for the next one.
        panels.read();
        graphics.draw(program.as_mut());
        if count > 0 {
            let spent = begun.elapsed();
            pace.worked(spent.as_nanos() as i64);
            played.1 += count;
            played.3 += spent;
        }
    }
    // Saves first: the system kills the program after five seconds.
    program.sleep();
    speaker.close();
    graphics.window(Screen::Second, None);
    graphics.window(Screen::Main, None);
    Ok(())
}
