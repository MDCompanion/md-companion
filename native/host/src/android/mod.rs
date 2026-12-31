// SPDX-License-Identifier: GPL-3.0-only
//! The host on Android. Java's main thread queues events in `Mail`. The program's thread takes them when a frame is due,
//! or at once if none is coming.

mod java;
mod speaker;
mod sys;
mod update;

use crate::pace::{monotonic, Pace};
use crate::pad::{self, Axes, Change, Pad, Pads};
use crate::picture::{self, Graphics};
use crate::screens::{self, Display, State};
use crate::sleep::{Choice, Rule};
use crate::speaker::Speaker;
use crate::{About, Ask, Entry, Event, How, Make, Next, Screen, Shell, Size, Step, Touch};
use core::ffi::{c_void, CStr};
use java::{Env, Give, Method, Object};
use speaker::Stream;
use std::fs::File;
use std::io;
use std::os::fd::FromRawFd;
use std::sync::atomic::{AtomicPtr, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};
use sys::Ptr;

pub use java::Vm;

const TAG: &CStr = c"mdc";
/// How long Java waits for the program to release a screen or write its saves. Android reports an app as not responding
/// (ANR) after five seconds.
const TIMEOUT: Duration = Duration::from_secs(4);

/// Logs with priority ERROR, because some handhelds drop everything below.
pub fn note(text: &str) {
    if let Ok(text) = std::ffi::CString::new(text) {
        // SAFETY: both strings end in a zero byte.
        unsafe { sys::__android_log_write(6, TAG.as_ptr(), text.as_ptr()) };
    }
}

/// An `ANativeWindow`, of which this holds a reference.
struct Window {
    handle: Ptr,
    size: Size,
}

// SAFETY: the system's reference count works on any thread.
unsafe impl Send for Window {}

impl picture::Window for Window {
    fn handle(&self) -> Ptr {
        self.handle
    }

    fn size(&self) -> Size {
        self.size
    }

    fn rate(&self, rate: f32) {
        // SAFETY: the window is held.
        unsafe { sys::ANativeWindow_setFrameRate(self.handle, rate, sys::FRAME_RATE_FIXED_SOURCE) };
    }
}

impl Drop for Window {
    fn drop(&mut self) {
        // SAFETY: the reference is from `ANativeWindow_fromSurface` and is released only here.
        unsafe { sys::ANativeWindow_release(self.handle) };
    }
}

enum Post {
    Event(Event),
    Window(Screen, Option<Window>),
    Awake(bool),
    Sleep(Choice),
}

struct Mail {
    posts: Vec<Post>,
    pads: Pads,
    /// The controllers that are connected.
    known: Vec<i32>,
    woken: bool,
    /// There was input from the player.
    touched: bool,
    /// A frame is due soon and will read the mail.
    ticking: bool,
    /// Posts that Java waits for: how many were queued, and how many are done.
    asked: u64,
    done: u64,
}

struct Host {
    mail: Mutex<Mail>,
    done: Condvar,
    looper: AtomicPtr<c_void>,
}

static HOST: Host =
    Host { mail: Mutex::new(Mail::new()), done: Condvar::new(), looper: AtomicPtr::new(core::ptr::null_mut()) };
static MAKE: OnceLock<Make> = OnceLock::new();
static MODEL: OnceLock<String> = OnceLock::new();

impl Mail {
    const fn new() -> Mail {
        Mail { posts: Vec::new(), pads: Pads::new(), known: Vec::new(), woken: false, touched: false, ticking: false, asked: 0, done: 0 }
    }

    /// Queues an event. Successive moves of one finger are merged into one.
    fn event(&mut self, event: Event) {
        if let Event::Touch { screen, finger, touch: Touch::Move, .. } = event {
            if let Some(Post::Event(last)) = self.posts.last_mut() {
                if matches!(last, Event::Touch { screen: s, finger: f, touch: Touch::Move, .. } if (*s, *f) == (screen, finger))
                {
                    *last = event;
                    return;
                }
            }
        }
        self.posts.push(Post::Event(event));
    }

    fn buttons(&mut self, change: Change) {
        change.events().for_each(|event| self.event(event));
        self.touched |= change.down != 0;
    }

    fn waiting(&self) -> bool {
        self.woken || !self.posts.is_empty()
    }
}

impl Host {
    fn mail(&self) -> MutexGuard<'_, Mail> {
        self.mail.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn ring(&self) {
        let looper = self.looper.load(Ordering::Acquire);
        if !looper.is_null() {
            // SAFETY: the program's thread never releases its looper.
            unsafe { sys::ALooper_wake(looper) };
        }
    }

    /// Changes the mail, and wakes the program's thread unless a frame is about to.
    fn leave(&self, put: impl FnOnce(&mut Mail)) {
        let mut mail = self.mail();
        put(&mut mail);
        let ring = !mail.ticking && mail.waiting();
        drop(mail);
        if ring {
            self.ring();
        }
    }

    /// Queues a post and waits until it was handled.
    fn leave_and_wait(&self, post: Post) {
        let mut mail = self.mail();
        mail.posts.push(post);
        mail.asked += 1;
        let mine = mail.asked;
        self.ring();
        let waited = self.done.wait_timeout_while(mail, TIMEOUT, |mail| mail.done < mine);
        if waited.is_ok_and(|(_, late)| late.timed_out()) {
            note("the program did not answer in time");
        }
    }
}

/// Called by `program!`.
///
/// # Safety
/// `vm` is the one the library was loaded with.
pub unsafe fn load(vm: Vm, make: Make) -> i32 {
    let _ = MAKE.set(make);
    let natives = [
        java::native(c"begin", c"([B[B[B[B[B[FI)V", begin as *const c_void),
        java::native(c"second", c"([FI)I", second as *const c_void),
        java::native(c"larger", c"([FI)I", larger as *const c_void),
        java::native(c"surface", c"(ILandroid/view/Surface;II[F)V", surface as *const c_void),
        java::native(c"awake", c"(Z)V", awake as *const c_void),
        java::native(c"key", c"(IIZZ)Z", key as *const c_void),
        java::native(c"axes", c"(IFFFFFFFF)V", axes as *const c_void),
        java::native(c"gone", c"(I)V", gone as *const c_void),
        java::native(c"controller", c"(I[B)V", controller as *const c_void),
        java::native(c"letter", c"(IIZZZ)Z", letter as *const c_void),
        java::native(c"typed", c"([BZ)V", typed as *const c_void),
        java::native(c"letGo", c"()V", let_go as *const c_void),
        java::native(c"touch", c"(IIIFF)V", touch as *const c_void),
        java::native(c"back", c"()V", back as *const c_void),
        java::native(c"interrupted", c"()V", interrupted as *const c_void),
        java::native(c"picked", c"(I[B)V", picked as *const c_void),
        java::native(c"opened", c"([BI)V", opened as *const c_void),
        java::native(c"named", c"([B)V", named as *const c_void),
    ];
    java::load(vm, &natives)
}

/// Seven values for each screen, as listed in `Native.java`.
unsafe fn displays(env: Env, array: Object) -> Vec<Display> {
    java::floats(env, array)
        .chunks_exact(7)
        .map(|d| Display {
            id: d[0] as i32,
            width: d[1],
            height: d[2],
            dpi: [d[3], d[4]],
            density: d[5],
            state: match d[6] as i32 {
                2 => State::On,
                1 => State::Asleep,
                _ => State::Unfit,
            },
        })
        .collect()
}

fn screen(number: i32) -> Screen {
    if number == 0 {
        Screen::Main
    } else {
        Screen::Second
    }
}

#[allow(clippy::too_many_arguments)]
unsafe extern "system" fn begin(
    env: Env,
    _: Object,
    data: Object,
    files: Object,
    model: Object,
    system: Object,
    version: Object,
    list: Object,
    own: i32,
) {
    static ONCE: std::sync::Once = std::sync::Once::new();
    let about = About {
        data: java::text(env, data).into(),
        files: (!files.is_null()).then(|| java::text(env, files).into()),
        model: java::text(env, model),
        system: java::text(env, system),
        version: java::text(env, version),
        two_screens: screens::two(&displays(env, list), own),
        roms: Vec::new(),
        handheld: false,
        pickers: true,
    };
    let _ = MODEL.set(about.model.clone());
    ONCE.call_once(|| {
        std::panic::set_hook(Box::new(|why| {
            note(&format!("stopped: {}", crate::words::without_folders(&why.to_string())));
            std::process::abort();
        }));
        // Never joined: the process ends with the app, not before this thread.
        let _ = std::thread::Builder::new().name("program".into()).spawn(move || run(about));
    });
}

unsafe extern "system" fn second(env: Env, _: Object, list: Object, own: i32) -> i32 {
    screens::second(&displays(env, list), own).unwrap_or(-1)
}

unsafe extern "system" fn larger(env: Env, _: Object, list: Object, own: i32) -> i32 {
    screens::larger(&displays(env, list), own).unwrap_or(-1)
}

unsafe extern "system" fn surface(
    env: Env,
    _: Object,
    number: i32,
    surface: Object,
    width: i32,
    height: i32,
    display: Object,
) {
    let per_mm = displays(env, display).first().map_or(6.3, |d| {
        screens::per_mm(MODEL.get().map_or("", String::as_str), d.width, d.height, d.dpi, d.density)
    });
    let handle = if surface.is_null() { core::ptr::null_mut() } else { sys::ANativeWindow_fromSurface(env.cast(), surface) };
    let window = (!handle.is_null()).then(|| Window {
        handle,
        size: Size { width, height, per_mm },
    });
    HOST.leave_and_wait(Post::Window(screen(number), window));
}

unsafe extern "system" fn awake(_: Env, _: Object, on: u8) {
    if on != 0 {
        HOST.leave(|mail| {
            mail.touched = true;
            mail.posts.push(Post::Awake(true));
        });
    } else {
        HOST.leave_and_wait(Post::Awake(false));
    }
}

unsafe extern "system" fn key(_: Env, _: Object, device: i32, code: i32, down: u8, again: u8) -> u8 {
    let button = pad::button(code);
    // A repeat is no press: a button that is not known as held was held since before the window had the focus.
    if button != 0 && again == 0 {
        HOST.leave(|mail| {
            let change = mail.pads.key(device, button, down != 0);
            mail.buttons(change);
        });
    }
    (button != 0) as u8
}

#[allow(clippy::too_many_arguments)]
unsafe extern "system" fn axes(
    _: Env,
    _: Object,
    device: i32,
    x: f32,
    y: f32,
    z: f32,
    rz: f32,
    hat_x: f32,
    hat_y: f32,
    left: f32,
    right: f32,
) {
    HOST.leave(|mail| {
        let axes = Axes { sticks: [x, y, z, rz], hat: [hat_x, hat_y], triggers: [left, right] };
        match mail.pads.axes_unless_held(device, &axes) {
            Some(change) => mail.buttons(change),
            None => mail.event(Event::LetGo(None)),
        }
    });
}

unsafe extern "system" fn gone(_: Env, _: Object, device: i32) {
    HOST.leave(|mail| {
        if let Some(change) = mail.pads.gone(device) {
            mail.event(Event::LetGo(Some(device)));
            mail.buttons(change);
        }
        mail.known.retain(|known| *known != device);
        mail.event(Event::Controller { pad: device, name: None });
    });
}

unsafe extern "system" fn controller(env: Env, _: Object, device: i32, name: Object) {
    let name = Some(java::text(env, name));
    HOST.leave(|mail| {
        mail.event(Event::Controller { pad: device, name });
        // Android also calls this when something about a connected one changes.
        if !mail.known.contains(&device) {
            mail.known.push(device);
            mail.event(Event::LetGo(None));
        }
    });
}

unsafe extern "system" fn letter(_: Env, _: Object, code: i32, sign: i32, down: u8, alone: u8, again: u8) -> u8 {
    let Some(name) = crate::keys::name(code) else { return 0 };
    // A dead key has the highest bit set and types no character of its own.
    let text = u32::try_from(sign).ok().and_then(char::from_u32).filter(|sign| !sign.is_control());
    HOST.leave(|mail| {
        mail.touched = true;
        mail.event(Event::Key { name, text, down: down != 0, alone: alone != 0, again: again != 0 });
    });
    1
}

unsafe extern "system" fn typed(env: Env, _: Object, text: Object, done: u8) {
    let text = java::text(env, text);
    HOST.leave(|mail| {
        mail.touched = true;
        mail.event(Event::Typed { text, done: done != 0 });
    });
}

unsafe extern "system" fn let_go(_: Env, _: Object) {
    HOST.leave(|mail| {
        mail.event(Event::LetGo(None));
        while let Some(change) = mail.pads.clear() {
            mail.buttons(change);
        }
    });
}

unsafe extern "system" fn touch(_: Env, _: Object, number: i32, finger: i32, what: i32, x: f32, y: f32) {
    let touch = match what {
        0 => Touch::Down,
        1 => Touch::Up,
        2 => Touch::Move,
        _ => Touch::Cancel,
    };
    HOST.leave(|mail| {
        mail.touched = true;
        mail.event(Event::Touch { screen: screen(number), finger, touch, x, y });
    });
}

unsafe extern "system" fn back(_: Env, _: Object) {
    HOST.leave(|mail| {
        mail.touched = true;
        mail.event(Event::Back);
    });
}

unsafe extern "system" fn interrupted(_: Env, _: Object) {
    HOST.leave(|mail| mail.event(Event::Interrupted));
}

unsafe extern "system" fn picked(env: Env, _: Object, tag: i32, place: Object) {
    let place = (!place.is_null()).then(|| java::text(env, place));
    HOST.leave(|mail| mail.event(Event::Picked { tag: tag as u16, place }));
}

unsafe extern "system" fn opened(env: Env, _: Object, name: Object, file: i32) {
    let name = java::text(env, name);
    // Java detached the descriptor and will not close it.
    let file = (file >= 0).then(|| File::from_raw_fd(file));
    HOST.leave(|mail| mail.event(Event::Opened { name, file }));
}

unsafe extern "system" fn named(env: Env, _: Object, name: Object) {
    let name = java::text(env, name);
    HOST.leave(|mail| mail.event(Event::Named(name)));
}

struct Android;

/// The codes for `Native.ask`, the same as in `Native.java`.
#[derive(Clone, Copy)]
enum Code {
    PickFolder = 0,
    PickFolderToWrite,
    PickFile,
    SaveAs,
    Forget,
    SecondScreen,
    Sixty,
    Quit,
    /// A game is running and needs the audio focus.
    Playing,
    KeepOn,
    Type,
    TypeNoMore,
}

fn ask(code: Code, number: i32, first: &str, second: &str) {
    let give = [
        Give::Int(code as i32),
        Give::Int(number),
        Give::Bytes(first.as_bytes()),
        Give::Bytes(second.as_bytes()),
    ];
    if let Err(why) = java::void(Method::Ask, &give) {
        note(&format!("not asked: {why}"));
    }
}

/// Parses place, name, `1` for a folder, size and time of each entry, each followed by a zero byte.
fn entries(bytes: &[u8]) -> Vec<Entry> {
    let texts: Vec<&[u8]> = bytes.split(|b| *b == 0).collect();
    let text = |t: &[u8]| String::from_utf8_lossy(t).into_owned();
    texts
        .chunks_exact(5)
        .map(|e| Entry {
            place: text(e[0]),
            name: text(e[1]),
            folder: e[2] == b"1",
            size: text(e[3]).parse().ok(),
            modified: text(e[4]).parse().ok(),
        })
        .collect()
}

fn entry(bytes: io::Result<Vec<u8>>) -> io::Result<Entry> {
    entries(&bytes?).pop().ok_or_else(|| io::Error::from(io::ErrorKind::NotFound))
}

impl Shell for Android {
    fn ask(&self, what: Ask) {
        match what {
            Ask::PickFolder { tag, write } => {
                ask(if write { Code::PickFolderToWrite } else { Code::PickFolder }, tag as i32, "", "")
            }
            Ask::PickFile { tag } => ask(Code::PickFile, tag as i32, "", ""),
            Ask::SaveAs { tag, name, kind } => ask(Code::SaveAs, tag as i32, &name, &kind),
            Ask::Forget { folder } => ask(Code::Forget, 0, &folder, ""),
            Ask::SecondScreen(on) => ask(Code::SecondScreen, on as i32, "", ""),
            Ask::Sixty(on) => ask(Code::Sixty, on as i32, "", ""),
            Ask::ScreenSleep(choice) => HOST.leave(|mail| mail.posts.push(Post::Sleep(choice))),
            Ask::Type(Some(text)) => ask(Code::Type, 0, &text, ""),
            Ask::Type(None) => ask(Code::TypeNoMore, 0, "", ""),
            Ask::Quit => ask(Code::Quit, 0, "", ""),
        }
    }

    fn wake(&self) {
        HOST.leave(|mail| mail.woken = true);
    }

    fn give_way(&self) {
        // SAFETY: 0 is the calling thread, 10 the priority of background work.
        unsafe { sys::setpriority(0, 0, 10) };
    }

    fn list(&self, folder: &str) -> io::Result<Vec<Entry>> {
        java::bytes(Method::List, &[Give::Bytes(folder.as_bytes())]).map(|bytes| entries(&bytes))
    }

    fn open(&self, file: &str, how: How) -> io::Result<File> {
        let fd = java::int(Method::Open, &[Give::Bytes(file.as_bytes()), Give::Flag(how == How::Write)])?;
        if fd < 0 {
            return Err(io::Error::from(io::ErrorKind::NotFound));
        }
        // SAFETY: Java detached the descriptor and will not close it.
        Ok(unsafe { File::from_raw_fd(fd) })
    }

    fn make(&self, folder: &str, name: &str, is_folder: bool) -> io::Result<Entry> {
        let give = [Give::Bytes(folder.as_bytes()), Give::Bytes(name.as_bytes()), Give::Flag(is_folder)];
        entry(java::bytes(Method::Make, &give))
    }

    fn rename(&self, place: &str, name: &str) -> io::Result<Entry> {
        entry(java::bytes(Method::Rename, &[Give::Bytes(place.as_bytes()), Give::Bytes(name.as_bytes())]))
    }

    fn remove(&self, place: &str) -> io::Result<()> {
        if java::flag(Method::Remove, &[Give::Bytes(place.as_bytes())])? {
            Ok(())
        } else {
            Err(io::Error::other("the system did not remove it"))
        }
    }

    fn updates(&self) -> Option<&dyn crate::update::Updates> {
        Some(self)
    }

    fn stopped(&self, version: &str) -> Option<String> {
        let marker = crate::stopped::marker(version);
        // Silent without a record, and when Android refuses.
        let record = java::bytes(Method::Stopped, &[Give::Bytes(marker.as_bytes())]).ok()?;
        crate::stopped::line(version, &record)
    }
}

/// Receives vsyncs from the choreographer, each requested separately.
struct Clock {
    choreographer: Ptr,
    vsync: Option<sys::Vsync>,
    asked: bool,
    /// The time of the vsync, and the deadline for the next picture, 0 if the system does not say.
    tick: Option<(i64, i64)>,
    period: Option<i64>,
}

impl Clock {
    /// Never freed, because the system keeps its address.
    fn new() -> *mut Clock {
        // SAFETY: this thread has a looper.
        let choreographer = unsafe { sys::AChoreographer_getInstance() };
        let clock =
            Box::into_raw(Box::new(Clock { choreographer, vsync: sys::Vsync::find(), asked: false, tick: None, period: None }));
        // SAFETY: the clock is never freed, and is called back only on this thread, from `ALooper_pollOnce`.
        unsafe { sys::AChoreographer_registerRefreshRateCallback(choreographer, Clock::rated, clock.cast()) };
        clock
    }

    unsafe extern "C" fn rated(nanos: i64, clock: Ptr) {
        (*clock.cast::<Clock>()).period = Some(nanos);
    }

    unsafe extern "C" fn ticked(nanos: i64, clock: Ptr) {
        let clock = &mut *clock.cast::<Clock>();
        clock.asked = false;
        clock.tick = Some((nanos, 0));
    }

    unsafe extern "C" fn vsync_ticked(ticks: *const c_void, clock: Ptr) {
        let clock = &mut *clock.cast::<Clock>();
        clock.asked = false;
        if let Some(vsync) = clock.vsync {
            clock.tick = Some(((vsync.time)(ticks), (vsync.deadline)(ticks, (vsync.preferred)(ticks))));
        }
    }
}

/// # Safety
/// `clock` came from `Clock::new` on this thread, and no reference to it is alive.
unsafe fn ask_tick(clock: *mut Clock) {
    if (*clock).asked {
        return;
    }
    (*clock).asked = true;
    match (*clock).vsync {
        Some(vsync) => (vsync.post)((*clock).choreographer, Clock::vsync_ticked, clock.cast()),
        None => sys::AChoreographer_postFrameCallback64((*clock).choreographer, Clock::ticked, clock.cast()),
    }
}

/// Whether the detailed log is on: `adb shell setprop log.tag.mdc DEBUG` before the app starts.
pub fn measured() -> bool {
    // SAFETY: the tag ends in a zero byte. 3 is DEBUG, 6 ERROR.
    unsafe { sys::__android_log_is_loggable(3, TAG.as_ptr(), 6) != 0 }
}

/// Frame timing for the log, when the detailed log is on.
struct Report {
    on: bool,
    from: Instant,
    frames: u32,
    late: u32,
    dropped: u64,
    /// How often the thread woke up.
    wakings: u32,
    /// Nanoseconds spent on frames, sound, pictures and, while playing, before the frames: the total, and the longest.
    spent: [(i64, i64); 4],
}

impl Report {
    fn note(&mut self, part: usize, nanos: i64) {
        self.spent[part].0 += nanos;
        self.spent[part].1 = self.spent[part].1.max(nanos);
    }

    fn tell(&mut self, late: u32, speaker: &Speaker<Stream>) {
        let seconds = self.from.elapsed().as_secs_f64();
        if !self.on || seconds < 10.0 {
            return;
        }
        let part = |i: usize| {
            let (all, worst) = self.spent[i];
            format!("{:.2}/{:.2}", all as f64 / 1e6 / self.frames.max(1) as f64, worst as f64 / 1e6)
        };
        let (waiting, underruns, dropped) = speaker.report();
        let ms = |pairs: f64| pairs * 1000.0 / crate::RATE as f64;
        note(&format!(
            "{:.2} frames and {:.1} wakings a second; ms mean/worst: frame {} sound {} pictures {} before frames {}; late frames {}; sound waiting {:.1} ms, ran dry {} times, dropped {:.1} ms",
            self.frames as f64 / seconds,
            self.wakings as f64 / seconds,
            part(0),
            part(1),
            part(2),
            part(3),
            late - self.late,
            ms(waiting as f64),
            underruns,
            ms((dropped - self.dropped) as f64),
        ));
        *self = Report { on: true, from: Instant::now(), frames: 0, late, dropped, wakings: 0, spent: [(0, 0); 4] };
    }
}

fn run(about: About) {
    // -8 is Android's THREAD_PRIORITY_URGENT_DISPLAY.
    // SAFETY: 0 is this thread. If it is refused, nothing changes.
    unsafe { sys::setpriority(0, 0, -8) };
    // SAFETY: the looper is acquired and never released.
    unsafe {
        let looper = sys::ALooper_prepare(0);
        sys::ALooper_acquire(looper);
        HOST.looper.store(looper, Ordering::Release);
    }
    let clock = Clock::new();
    let Some(make) = MAKE.get() else { return };
    let mut program = make(about, Arc::new(Android));
    // SAFETY: `EGL_DEFAULT_DISPLAY`.
    let mut graphics = Graphics::new(unsafe { crate::gl::eglGetDisplay(crate::gl::EGL_NO) }, None);
    let mut speaker = Speaker::<Stream>::new();
    let mut pace = Pace::default();
    let mut rule = Rule::default();
    let start = Instant::now();
    let mut report =
        Report { on: measured(), from: start, frames: 0, late: 0, dropped: 0, wakings: 0, spent: [(0, 0); 4] };
    let since = |at: Instant| at.elapsed().as_nanos() as i64;

    let (mut awake, mut playing, mut kept_on) = (false, false, false);
    let mut posts: Vec<Post> = Vec::new();
    let mut pads: Vec<Pad> = Vec::new();
    let mut sound: Vec<[i16; 2]> = Vec::with_capacity(4096);

    loop {
        let next = if awake { program.next() } else { Next::Event };
        let rate = match next {
            Next::Frames(rate) if graphics.has(Screen::Main) => Some(rate),
            _ => None,
        };
        if rate.is_some_and(|rate| pace.rate(rate)) {
            graphics.rate(rate.unwrap_or(60.0));
        }
        if playing != rate.is_some() {
            playing = !playing;
            pace.stop();
            rule.playing = playing;
            ask(Code::Playing, playing as i32, "", "");
            if playing {
                // Presses made in a menu are not meant for the game.
                HOST.mail().pads.take(&mut pads);
                (report.from, report.frames, report.wakings) = (Instant::now(), 0, 0);
            } else {
                speaker.pause();
            }
        }

        let now = start.elapsed().as_millis() as u64;
        let left = if awake { rule.left(now) } else { Some(0) };
        if kept_on != (left != Some(0)) {
            kept_on = !kept_on;
            ask(Code::KeepOn, kept_on as i32, "", "");
        }

        // Sleeps until something is due or happens.
        let mut until: Option<Duration> = None;
        let mut sooner = |wait: Duration| until = Some(until.map_or(wait, |u| u.min(wait)));
        let mut time = None;
        if !playing {
            if let Next::After(wait) = next {
                time = Some(Instant::now() + wait);
                sooner(wait);
            }
            if kept_on {
                left.into_iter().for_each(|left| sooner(Duration::from_millis(left)));
            }
        }
        if awake && graphics.failing() {
            sooner(Duration::from_secs(1));
        }
        let mut mail = HOST.mail();
        mail.ticking = playing;
        let ready = !playing && mail.waiting();
        drop(mail);
        if playing {
            // SAFETY: no reference to the clock is alive.
            unsafe { ask_tick(clock) };
        }
        let millis = if ready { 0 } else { until.map_or(-1, |u| u.as_micros().div_ceil(1000).min(1 << 30) as i32) };
        // SAFETY: this thread's looper is prepared. Null is allowed for results that are not wanted.
        unsafe {
            sys::ALooper_pollOnce(millis, core::ptr::null_mut(), core::ptr::null_mut(), core::ptr::null_mut());
        }
        report.wakings += 1;

        // SAFETY: the system writes to the clock only during the poll above.
        let (tick, period) = unsafe { ((*clock).tick.take(), (*clock).period.take()) };
        if let Some(period) = period {
            pace.period(period);
        }
        let count = tick.filter(|_| playing).map_or(0, |(at, _)| pace.tick(at));
        if count > 0 {
            // Requested before the work, so that a long frame does not miss the vsync after it.
            // SAFETY: no reference to the clock is alive.
            unsafe { ask_tick(clock) };
        }
        if let (1, Some((_, deadline))) = (count, tick) {
            if let Some(wait) = pace.wait(monotonic(), deadline) {
                std::thread::sleep(wait);
            }
        }

        let begun = Instant::now();
        let mut mail = HOST.mail();
        core::mem::swap(&mut mail.posts, &mut posts);
        if count > 0 {
            mail.pads.take(&mut pads);
        }
        let woken = core::mem::take(&mut mail.woken);
        if core::mem::take(&mut mail.touched) {
            rule.last = start.elapsed().as_millis() as u64;
        }
        let asked = mail.asked;
        drop(mail);

        let nothing = posts.is_empty() && !woken;
        for post in posts.drain(..) {
            match post {
                Post::Event(event) => program.event(event),
                Post::Window(screen, window) => {
                    let size = window.as_ref().map(|w| w.size);
                    graphics.window(screen, window.map(|window| Box::new(window) as _));
                    program.event(Event::Screen { screen, size });
                }
                Post::Awake(on) if on != awake => {
                    awake = on;
                    if on {
                        program.wake();
                    } else {
                        // Saves first: closing the sound can take time.
                        program.sleep();
                        speaker.close();
                    }
                }
                Post::Awake(_) => {}
                Post::Sleep(choice) => rule.choice = choice,
            }
        }
        if woken {
            program.event(Event::Woken);
        }
        if nothing && time.is_some_and(|time| Instant::now() >= time) {
            program.event(Event::Time);
        }
        if !nothing {
            let mut mail = HOST.mail();
            let waited = mail.done < asked;
            mail.done = asked;
            drop(mail);
            if waited {
                HOST.done.notify_all();
            }
        }

        if report.on && playing {
            report.note(3, since(begun));
        }
        // An event may have opened a menu.
        if count > 0 && awake && matches!(program.next(), Next::Frames(_)) {
            for i in 1..=count {
                let at = Instant::now();
                sound.clear();
                program.frame(&Step { pads: &pads, seen: i == count }, &mut sound);
                let ran = since(at);
                let at = Instant::now();
                speaker.push(&sound);
                report.frames += 1;
                report.note(0, ran);
                report.note(1, since(at));
            }
        }
        if awake {
            let at = Instant::now();
            graphics.draw(program.as_mut());
            report.note(2, since(at));
        }
        if count > 0 {
            pace.worked(since(begun));
            report.tell(pace.late, &speaker);
        }
    }
}
