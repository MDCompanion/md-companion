// SPDX-License-Identifier: GPL-3.0-only
//! The interface between a program and the device it runs on. The host calls the one `Program` always on the same
//! thread, and only for an event or a frame that is due, so that the CPU sleeps while there is nothing to do.

use std::fs::File;
use std::io;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

#[cfg(target_os = "android")]
pub mod android;
#[cfg(any(target_os = "android", target_os = "linux", target_os = "windows"))]
mod gl;
pub mod keys;
#[cfg(target_os = "linux")]
pub mod linux;
pub mod look;
pub mod pace;
pub mod pad;
#[cfg(any(target_os = "android", target_os = "linux", target_os = "windows"))]
// With its one window Windows does not ask which screens there are.
#[cfg_attr(target_os = "windows", allow(dead_code))]
mod picture;
pub mod screens;
pub mod sleep;
pub mod sound;
#[cfg(any(target_os = "android", target_os = "linux", target_os = "windows"))]
mod speaker;
pub mod stopped;
pub mod update;
#[cfg(target_os = "windows")]
pub mod windows;
pub mod words;

pub use look::Look;
pub use pad::Pad;

/// Writes a line to the device's log.
pub fn note(text: &str) {
    #[cfg(target_os = "android")]
    android::note(text);
    #[cfg(not(target_os = "android"))]
    {
        use std::io::Write;
        // `eprintln!` would end the program when the log's disk is full.
        let _ = writeln!(std::io::stderr(), "{text}");
    }
}

/// Whether the device's detailed log is on. Only Android has one.
pub fn measured() -> bool {
    #[cfg(target_os = "android")]
    let on = android::measured();
    #[cfg(not(target_os = "android"))]
    let on = false;
    on
}

/// Sample rate of the program's sound. A *pair* is one sample for the left and one for the right channel.
pub const RATE: u32 = 48_000;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Screen {
    /// The larger screen, with the game.
    Main,
    /// The other screen, on a device with two.
    Second,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Size {
    pub width: i32,
    pub height: i32,
    /// Pixels per millimetre of the physical screen.
    pub per_mm: f32,
}

/// What the program waits for.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Next {
    /// Call `frame` this many times a second, for as long as the main screen is visible.
    Frames(f64),
    /// Send `Event::Time` after this long, if nothing else happens first.
    After(Duration),
    /// Only events.
    Event,
}

#[derive(Debug)]
pub enum Event {
    /// A button of `pad` went down or up. While playing use `Step::pads`, which is read later and has less latency.
    Button { pad: i32, button: u32, down: bool },
    /// What is held on this controller, or without one on all of them and on the keyboard, is not the player's doing any more.
    /// Sent twice. When the focus or the controller goes: this, then the releases, which nobody made. When it comes back: the
    /// host first takes over what is really held, without sending events for it, and then sends this again, without a
    /// controller. The program waits until all of that is released.
    LetGo(Option<i32>),
    /// A controller was connected or, without a name, disconnected.
    Controller { pad: i32, name: Option<String> },
    /// A key of a keyboard, by its name in `keys`, and the character it types. `alone` is false while Ctrl, Alt or Meta is
    /// held; `again` is true when a held key repeats.
    Key { name: &'static str, text: Option<char>, down: bool, alone: bool, again: bool },
    /// The whole text in the field of `Ask::Type`. `done`: the player closed the keyboard.
    Typed { text: String, done: bool },
    /// The position is in pixels from the upper left corner.
    Touch { screen: Screen, finger: i32, touch: Touch, x: f32, y: f32 },
    /// The device's own Back button or gesture.
    Back,
    /// A screen appeared, changed its size or, without a size, went away.
    Screen { screen: Screen, size: Option<Size> },
    /// The headphones were unplugged or another app took the audio focus: the game should pause.
    Interrupted,
    /// The time of `Next::After` has passed.
    Time,
    /// `Shell::wake` was called.
    Woken,
    /// The player came back to the program's window from another program. It was never asleep. Only on Windows.
    Front,
    /// The answer to `Ask::PickFolder`, `PickFile` and `SaveAs`; `None` if the player cancelled.
    Picked { tag: u16, place: Option<String> },
    /// The app was started with this name of a file in `About::files`.
    Named(String),
    /// Another app asks to play this file; `None` if it could not be opened.
    Opened { name: String, file: Option<File> },
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Touch {
    Down,
    Move,
    Up,
    /// The system cancelled the touch.
    Cancel,
}

/// The input for one frame.
pub struct Step<'a> {
    pub pads: &'a [Pad],
    /// False for a frame that only catches up: its picture is not shown.
    pub seen: bool,
}

pub trait Program {
    /// Asked after every other call.
    fn next(&mut self) -> Next;
    fn event(&mut self, event: Event);
    /// Runs one frame and adds its sound.
    fn frame(&mut self, step: &Step, sound: &mut Vec<[i16; 2]>);
    /// Whether `screen` has to be drawn again.
    fn changed(&mut self, screen: Screen) -> bool;
    /// Draws the whole screen. Its previous contents are undefined. Also called when the screen lost its contents.
    fn draw(&mut self, screen: Screen, canvas: &mut dyn Canvas);
    /// The app goes to the background and may be ended there: write everything before returning. Two seconds are safe.
    fn sleep(&mut self);
    /// The app is in the foreground again.
    fn wake(&mut self);
}

/// One screen while it is drawn. An OpenGL ES 3 context is current, and a program may use it directly: the host sets the
/// state it needs every time. No sampler or vertex array object may stay bound.
pub trait Canvas {
    fn size(&self) -> Size;
    /// Changes when the graphics context was lost, and with it every texture and shader program.
    fn context(&self) -> u32;
    /// Uploads the console's picture as textures. They are kept until the next one, separately for each screen.
    fn picture(&mut self, picture: &Picture);
    /// Draws the picture uploaded last.
    fn show(&mut self, at: Area);
    /// Fills the screen with black.
    fn clear(&mut self) {}
    /// Sets the filter and the effect from now on.
    fn look(&mut self, _: Look) {}
    /// Allocates in advance what the first picture of this size needs. Overwrites what was drawn before.
    fn prepare(&mut self, _width: usize, _height: usize) {}
}

/// One byte for each dot: an index into the palette of its row.
pub struct Picture<'a> {
    pub width: usize,
    pub height: usize,
    pub dots: &'a [u8],
    /// A second layer of the same size: a dot's colour is the average of both. Empty for none.
    pub second: &'a [u8],
    /// The number of the palette for each row.
    pub rows: &'a [u8],
    /// Red, green, blue and an unused byte, the lowest byte first; at most 256 palettes.
    pub palettes: &'a [[u32; 256]],
}

/// In pixels from the upper left corner.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl Area {
    /// Centred, at the largest whole multiple that fits. If not even twice the size fits, as large as possible.
    pub fn fit(width: usize, height: usize, screen: Size) -> Area {
        let (w, h) = (width.max(1) as i32, height.max(1) as i32);
        let times = (screen.width / w).min(screen.height / h);
        let (across, down) = if times >= 2 {
            (w * times, h * times)
        } else if screen.width * h > screen.height * w {
            (screen.height * w / h, screen.height)
        } else {
            (screen.width, screen.width * h / w)
        };
        Area { x: (screen.width - across) / 2, y: (screen.height - down) / 2, width: across, height: down }
    }
}

/// The device, as the program learns it when it starts.
#[derive(Clone, Debug)]
pub struct About {
    /// The program's private folder.
    pub data: PathBuf,
    /// A folder of the program's that a computer can access, if it is available now.
    pub files: Option<PathBuf>,
    /// The folders the system keeps ROM files in, the main one first. None: `roms` in `files`.
    pub roms: Vec<PathBuf>,
    pub model: String,
    /// The system's name and version, for a report.
    pub system: String,
    pub version: String,
    /// The device has a second screen, on or asleep.
    pub two_screens: bool,
    /// Buttons are part of the device, with A on the right and B below.
    pub handheld: bool,
    /// The system lets the player pick files and folders. Without it `PickFolder` and `PickFile` bring none, and
    /// `SaveAs` puts the file into `files`.
    pub pickers: bool,
}

/// Requests to the system. None of them waits for an answer.
#[derive(Clone, PartialEq, Debug)]
pub enum Ask {
    /// The access lasts until `Forget`.
    PickFolder { tag: u16, write: bool },
    PickFile { tag: u16 },
    /// `kind` is a MIME type such as `text/plain`.
    SaveAs { tag: u16, name: String, kind: String },
    Forget { folder: String },
    /// Whether to use a second screen if there is one. On until this says otherwise.
    SecondScreen(bool),
    /// Whether to ask the screens for 60 Hz. On until this says otherwise.
    Sixty(bool),
    ScreenSleep(sleep::Choice),
    /// Opens the system's keyboard with this text, or closes it with `None`. The program must show what is typed.
    Type(Option<String>),
    /// Closes the app after a `sleep`. If it is opened again soon, it goes on with a `wake`.
    Quit,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Entry {
    /// Names the entry in calls of `Shell`.
    pub place: String,
    pub name: String,
    pub folder: bool,
    pub size: Option<u64>,
    /// Milliseconds since 1970.
    pub modified: Option<u64>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum How {
    Read,
    /// Replaces the file's contents.
    Write,
}

/// The system's functions, for the program and its threads. A place is a file or folder the player picked, or one inside
/// it. Calls that take a place can be slow and belong on a separate thread. A host without picked folders leaves them as
/// they are here.
pub trait Shell: Send + Sync {
    fn ask(&self, ask: Ask);
    /// Sends `Event::Woken` on the program's thread. Several calls may give a single event.
    fn wake(&self);
    /// Lowers the priority of the calling thread, for work in the background. A new thread starts with the high priority of
    /// the one that draws.
    fn give_way(&self);
    /// The player can choose the folder with the BIOS here, even where `About::pickers` is false.
    fn can_pick_bios(&self) -> bool {
        false
    }
    fn list(&self, _folder: &str) -> io::Result<Vec<Entry>> {
        Err(io::ErrorKind::Unsupported.into())
    }
    fn open(&self, _file: &str, _how: How) -> io::Result<File> {
        Err(io::ErrorKind::Unsupported.into())
    }
    /// Returns the new file or folder. The system may have changed the name if it was in use.
    fn make(&self, _folder: &str, _name: &str, _is_folder: bool) -> io::Result<Entry> {
        Err(io::ErrorKind::Unsupported.into())
    }
    /// Returns the entry under its new name. The system never replaces another file.
    fn rename(&self, _place: &str, _name: &str) -> io::Result<Entry> {
        Err(io::ErrorKind::Unsupported.into())
    }
    fn remove(&self, _place: &str) -> io::Result<()> {
        Err(io::ErrorKind::Unsupported.into())
    }
    /// None where the system does not let an app offer its own update.
    fn updates(&self) -> Option<&dyn update::Updates> {
        None
    }
    /// A line for the player if a fault ended this version of the app last time. Asked once, at the start. None where the
    /// system keeps no record of it.
    fn stopped(&self, _version: &str) -> Option<String> {
        None
    }
}

/// Makes the program, on the thread it will run on.
pub type Make = fn(About, Arc<dyn Shell>) -> Box<dyn Program>;

/// Exports the entry point of the library that the app loads.
#[macro_export]
macro_rules! program {
    ($make:expr) => {
        #[cfg(target_os = "android")]
        #[no_mangle]
        pub unsafe extern "system" fn JNI_OnLoad(vm: $crate::android::Vm, _: *mut core::ffi::c_void) -> i32 {
            $crate::android::load(vm, $make)
        }
    };
}
