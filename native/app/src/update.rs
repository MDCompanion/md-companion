// SPDX-License-Identifier: GPL-3.0-only
//! A newer version of the app from its own releases: which release counts, where it may come from, and what a file must be
//! before the system's installer gets it. Every doubt ends in one sentence for the player, and nothing is installed.

use mdhost::update::{Package, Updates};
use serde_json::Value;
use std::fs::{self, File};
use std::io::Write;
use std::ops::RangeInclusive;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

const APP: &str = "app.mdcompanion.player";
/// The SHA-256 of the certificate that every release is signed with.
const SIGNER: &str = "b4cdafb4d147adc3d6d18347babfaecd25472bed46261e57cf6c02581fffb670";
const LATEST: &str = "https://api.github.com/repos/MDCompanion/md-companion/releases/latest";
const RELEASES: &str = "https://github.com/MDCompanion/md-companion/releases/download";
/// GitHub's own hosts for the files of a release. A redirect to any other is refused.
const HOSTS: [&str; 2] = ["release-assets.githubusercontent.com", "objects.githubusercontent.com"];
const REDIRECTS: usize = 3;
/// The most bytes of the answer about the release that are read.
const ANSWER: usize = 2 << 20;
const SIZES: RangeInclusive<u64> = 1 << 20..=200 << 20;

const UNREACHED: &str = "Couldn't reach GitHub. Check your connection and try again.";
const BUSY: &str = "GitHub declined the request. Try again later.";
const ODD: &str = "Unexpected response from GitHub. Try again later.";
const CUT: &str = "Download interrupted. Update not installed. Try again.";
const ROOM: &str = "Couldn't save the download. Check free space and try again.";
const WRONG: &str = "Couldn't verify the download. Update not installed.";
const STOPPED: &str = "Update stopped. Nothing was installed.";
const NOT_INSTALLED: &str = "Update not installed. Check for updates to try again.";
const NO_ROOM_TO_INSTALL: &str = "Update not installed. Free up storage space and try again.";

/// Statuses of Android's `PackageInstaller`.
const SUCCESS: i32 = 0;
const FAILURE_STORAGE: i32 = 6;

#[derive(Clone, Debug, PartialEq)]
pub struct Release {
    pub version: String,
    pub size: u64,
    digest: String,
}

impl Release {
    fn file(version: &str) -> String {
        format!("MDCompanion-{version}-android.apk")
    }

    fn address(version: &str) -> String {
        format!("{RELEASES}/v{version}/{}", Release::file(version))
    }
}

/// Whether this is the app as it is published. Only that one can be updated.
pub fn published(app: &Package) -> bool {
    app.id == APP && app.signers == [SIGNER]
}

/// `0.72` as numbers. Any other form, `0.072` too, is no version.
fn numbers(version: &str) -> Option<(u32, u32)> {
    let number = |text: &str| {
        let plain = (1..=4).contains(&text.len()) && text.bytes().all(|b| b.is_ascii_digit()) && (text.len() == 1 || !text.starts_with('0'));
        if plain { text.parse().ok() } else { None }
    };
    let (major, minor) = version.split_once('.')?;
    Some((number(major)?, number(minor)?))
}

/// The release that GitHub's answer describes. None if anything about it is missing, doubled or odd.
fn release(answer: &[u8]) -> Option<Release> {
    let answer: Value = serde_json::from_slice(answer).ok()?;
    if answer["draft"] != false || answer["prerelease"] != false {
        return None;
    }
    let version = answer["tag_name"].as_str()?.strip_prefix('v')?;
    numbers(version)?;
    let name = Release::file(version);
    let mut named = answer["assets"].as_array()?.iter().filter(|asset| asset["name"] == name.as_str());
    let (Some(asset), None) = (named.next(), named.next()) else { return None };
    let digest = asset["digest"].as_str()?.strip_prefix("sha256:")?;
    let size = asset["size"].as_u64()?;
    let sound = asset["state"] == "uploaded"
        && asset["browser_download_url"] == Release::address(version).as_str()
        && SIZES.contains(&size)
        && digest.len() == 64
        && digest.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
    sound.then(|| Release { version: version.into(), size, digest: digest.into() })
}

/// Whether a redirect stays on GitHub's file hosts. Everything before the first slash must be the host itself, which leaves
/// no room for a port, a name or another host behind an `@`.
fn may_follow(address: &str) -> bool {
    let host = address.strip_prefix("https://").and_then(|rest| rest.split_once('/')).map(|(host, _)| host);
    host.is_some_and(|host| HOSTS.contains(&host)) && address.bytes().all(|b| b.is_ascii_graphic() && b != b'\\')
}

/// Asks GitHub once. None: the installed version is the newest.
pub fn look(system: &dyn Updates, app: &Package) -> Result<Option<Release>, &'static str> {
    let head = system.get(LATEST).map_err(|_| UNREACHED)?;
    match head.status {
        200 => {}
        403 | 429 => return Err(BUSY),
        _ => return Err(ODD),
    }
    let mut answer = Vec::new();
    loop {
        let part = system.more().map_err(|_| UNREACHED)?;
        if part.is_empty() {
            break;
        }
        answer.extend(part);
        if answer.len() > ANSWER {
            return Err(ODD);
        }
    }
    let found = release(&answer).ok_or(ODD)?;
    let newer = numbers(&found.version) > Some(numbers(&app.version).ok_or(ODD)?);
    Ok(newer.then_some(found))
}

/// Downloads the release to `file` and checks it. Whatever fails, no file is left.
pub fn fetch(
    system: &dyn Updates,
    app: &Package,
    release: &Release,
    file: &Path,
    stop: &AtomicBool,
    percent: &mut dyn FnMut(u64),
) -> Result<(), &'static str> {
    let done = download(system, release, file, stop, percent).and_then(|()| check(system, app, release, file));
    let done = if stop.load(Ordering::Relaxed) { Err(STOPPED) } else { done };
    if done.is_err() {
        remove(file);
    }
    done
}

/// Removes the updater's own file, if there is one.
pub fn remove(file: &Path) {
    let _ = fs::remove_file(file);
}

fn download(
    system: &dyn Updates,
    release: &Release,
    file: &Path,
    stop: &AtomicBool,
    percent: &mut dyn FnMut(u64),
) -> Result<(), &'static str> {
    let mut address = Release::address(&release.version);
    let mut redirects = 0;
    loop {
        if stop.load(Ordering::Relaxed) {
            return Err(STOPPED);
        }
        let head = system.get(&address).map_err(|_| UNREACHED)?;
        match head.status {
            200 => break,
            301 | 302 | 303 | 307 | 308 if redirects < REDIRECTS && may_follow(&head.location) => address = head.location,
            _ => return Err(ODD),
        }
        redirects += 1;
    }
    let mut out = File::create(file).map_err(|_| ROOM)?;
    let (mut have, mut told) = (0, 0);
    loop {
        let part = system.more().map_err(|_| CUT)?;
        if stop.load(Ordering::Relaxed) {
            return Err(STOPPED);
        }
        if part.is_empty() {
            break;
        }
        have += part.len() as u64;
        if have > release.size {
            return Err(WRONG);
        }
        out.write_all(&part).map_err(|_| ROOM)?;
        let now = have * 100 / release.size;
        if now != told {
            told = now;
            percent(now);
        }
    }
    if have != release.size {
        return Err(CUT);
    }
    out.sync_all().map_err(|_| ROOM)
}

/// Whether the file is the release: its bytes first, and only then what is in it.
fn check(system: &dyn Updates, app: &Package, release: &Release, file: &Path) -> Result<(), &'static str> {
    let size = fs::metadata(file).map_err(|_| ROOM)?.len();
    if size != release.size || system.digest(file).map_err(|_| WRONG)? != release.digest {
        return Err(WRONG);
    }
    let new = system.package(Some(file)).map_err(|_| WRONG)?;
    let ours = published(&new) && new.signers == app.signers;
    if ours && new.code > app.code && new.version == release.version { Ok(()) } else { Err(WRONG) }
}

/// Hands the checked file to the system's installer and waits for the player's answer there. The file is gone afterwards.
/// Returns what to tell the player; a successful update ends the app before that.
pub fn install(system: &dyn Updates, release: &Release, file: &Path) -> &'static str {
    let status = system.install(file, &release.digest);
    remove(file);
    match status {
        Ok(SUCCESS) => "Update installed. Close and reopen MD Companion.",
        Ok(FAILURE_STORAGE) => NO_ROOM_TO_INSTALL,
        _ => NOT_INSTALLED,
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use mdhost::update::Answer;
    use std::collections::VecDeque;
    use std::io;
    use std::path::PathBuf;
    use std::sync::Mutex;

    /// A system without a network: every address it is asked for is noted, and answered from `answers`.
    pub struct System {
        pub installed: Package,
        pub inside: Package,
        pub answers: Mutex<VecDeque<(i32, String, Vec<u8>)>>,
        pub asked: Mutex<Vec<String>>,
        pub body: Mutex<Option<Vec<u8>>>,
        pub digest: String,
        pub allowed: AtomicBool,
        pub handed_over: Mutex<Vec<String>>,
        /// The connection breaks within a long body.
        pub breaks: bool,
    }

    pub const SIZE: usize = 1 << 20;

    pub fn app(code: i64, version: &str) -> Package {
        Package { id: APP.into(), code, version: version.into(), signers: vec![SIGNER.into()] }
    }

    pub fn answer(tag: &str) -> Value {
        let version = tag.trim_start_matches('v');
        serde_json::json!({ "tag_name": tag, "draft": false, "prerelease": false, "assets": [
            { "name": "SHA256SUMS.txt", "state": "uploaded" },
            { "name": Release::file(version), "state": "uploaded", "size": SIZE, "digest": format!("sha256:{}", "a".repeat(64)),
              "browser_download_url": Release::address(version) },
        ]})
    }

    pub fn system() -> System {
        let moved = (302, format!("https://{}/a?b=c", HOSTS[0]), Vec::new());
        System {
            installed: app(72, "0.72"),
            inside: app(73, "0.73"),
            answers: Mutex::new([(200, String::new(), answer("v0.73").to_string().into_bytes()), moved, (200, String::new(), vec![7; SIZE])].into()),
            asked: Mutex::default(),
            body: Mutex::default(),
            digest: "a".repeat(64),
            allowed: AtomicBool::new(true),
            handed_over: Mutex::default(),
            breaks: false,
        }
    }

    impl Updates for System {
        fn package(&self, file: Option<&Path>) -> io::Result<Package> {
            Ok(if file.is_some() { self.inside.clone() } else { self.installed.clone() })
        }
        fn get(&self, address: &str) -> io::Result<Answer> {
            self.asked.lock().unwrap().push(address.into());
            let (status, location, body) = self.answers.lock().unwrap().pop_front().ok_or(io::ErrorKind::TimedOut)?;
            *self.body.lock().unwrap() = Some(body);
            Ok(Answer { status, location })
        }
        fn more(&self) -> io::Result<Vec<u8>> {
            let mut body = self.body.lock().unwrap();
            let mut part = body.take().ok_or(io::ErrorKind::ConnectionReset)?;
            let rest = part.split_off(part.len().min(SIZE / 2));
            *body = Some(rest).filter(|rest| rest.is_empty() || !self.breaks);
            Ok(part)
        }
        fn digest(&self, _: &Path) -> io::Result<String> {
            Ok(self.digest.clone())
        }
        fn allowed(&self) -> bool {
            self.allowed.load(Ordering::Relaxed)
        }
        fn allow(&self) {}
        fn install(&self, file: &Path, digest: &str) -> io::Result<i32> {
            assert!(file.is_file());
            self.handed_over.lock().unwrap().push(digest.into());
            Ok(3)
        }
        fn stop(&self) {}
    }

    fn found(change: impl FnOnce(&mut Value)) -> Option<Release> {
        let mut answer = answer("v0.73");
        change(&mut answer);
        release(answer.to_string().as_bytes())
    }

    #[test]
    fn only_a_plain_release_is_offered() {
        assert_eq!(found(|_| {}).unwrap().version, "0.73");
        type Change = fn(&mut Value);
        let odd: [Change; 13] = [
            |a| a["draft"] = true.into(),
            |a| a["prerelease"] = true.into(),
            |a| a["prerelease"] = Value::Null,
            |a| a["tag_name"] = "0.73".into(),
            |a| a["tag_name"] = "v0.73-beta".into(),
            |a| a["tag_name"] = "v0.74".into(),
            |a| a["assets"] = Value::Null,
            |a| {
                let twice = a["assets"][1].clone();
                a["assets"].as_array_mut().unwrap().push(twice);
            },
            |a| a["assets"][1]["state"] = "open".into(),
            |a| a["assets"][1]["digest"] = Value::Null,
            |a| a["assets"][1]["digest"] = format!("sha256:{}", "A".repeat(64)).into(),
            |a| a["assets"][1]["size"] = 0.into(),
            |a| a["assets"][1]["browser_download_url"] = "https://github.com/other/md-companion/releases/download/v0.73/MDCompanion-0.73-android.apk".into(),
        ];
        for (n, change) in odd.into_iter().enumerate() {
            assert_eq!(found(change), None, "{n}");
        }
        assert_eq!(release(b"<html>"), None);
        assert_eq!(release(b"[]"), None);
    }

    #[test]
    fn versions_are_numbers_and_only_a_higher_one_counts() {
        for wrong in ["", "1", "0.", ".72", "0.072", "0.72.1", "0.7a", "+0.72", "0.72 ", "0.12345"] {
            assert_eq!(numbers(wrong), None, "{wrong}");
        }
        for (tag, offered) in [("v0.71", false), ("v0.72", false), ("v0.8", false), ("v0.73", true), ("v0.100", true), ("v1.0", true)] {
            let system = System { answers: Mutex::new([(200, String::new(), answer(tag).to_string().into_bytes())].into()), ..system() };
            assert_eq!(look(&system, &system.installed).unwrap().is_some(), offered, "{tag}");
        }
        for (status, line) in [(302, ODD), (404, ODD), (403, BUSY)] {
            let system = System { answers: Mutex::new([(status, "https://github.com/".into(), Vec::new())].into()), ..system() };
            assert_eq!(look(&system, &system.installed), Err(line));
            assert_eq!(*system.asked.lock().unwrap(), [LATEST]);
        }
    }

    #[test]
    fn a_redirect_stays_with_github() {
        assert!(may_follow("https://release-assets.githubusercontent.com/a/b?c=d%2F"));
        for wrong in [
            "http://release-assets.githubusercontent.com/a",
            "https://release-assets.githubusercontent.com",
            "https://release-assets.githubusercontent.com:444/a",
            "https://release-assets.githubusercontent.com.example.com/a",
            "https://release-assets.githubusercontent.com@example.com/a",
            "https://release-assets.githubusercontent.com\\@example.com/a",
            "https://example.com?release-assets.githubusercontent.com/a",
            "https://raw.githubusercontent.com/a",
            "//release-assets.githubusercontent.com/a",
            "/a",
            "",
        ] {
            assert!(!may_follow(wrong), "{wrong}");
        }
    }

    /// The result of a download from `system`, after the question about the release; and that no file stays if it failed.
    fn fetched(name: &str, system: &System, stop: bool) -> Result<(), &'static str> {
        let file: PathBuf = std::env::temp_dir().join(format!("mdcompanion-update-{name}-{}", std::process::id()));
        let release = look(system, &system.installed).unwrap().unwrap();
        let done = fetch(system, &system.installed, &release, &file, &AtomicBool::new(stop), &mut |_| {});
        assert_eq!(file.exists(), done.is_ok(), "{name}");
        remove(&file);
        done
    }

    #[test]
    fn only_the_whole_release_of_this_app_passes() {
        assert_eq!(fetched("good", &system(), false), Ok(()));
        let inside = |change: fn(&mut Package)| {
            let mut inside = app(73, "0.73");
            change(&mut inside);
            System { inside, ..system() }
        };
        assert_eq!(fetched("package", &inside(|p| p.id = "app.mdcompanion.next".into()), false), Err(WRONG));
        assert_eq!(fetched("signer", &inside(|p| p.signers = vec!["b".repeat(64)]), false), Err(WRONG));
        assert_eq!(fetched("signers", &inside(|p| p.signers.push("b".repeat(64))), false), Err(WRONG));
        assert_eq!(fetched("unsigned", &inside(|p| p.signers.clear()), false), Err(WRONG));
        assert_eq!(fetched("equal", &inside(|p| p.code = 72), false), Err(WRONG));
        assert_eq!(fetched("lower", &inside(|p| p.code = 71), false), Err(WRONG));
        assert_eq!(fetched("name", &inside(|p| p.version = "0.74".into()), false), Err(WRONG));
        assert_eq!(fetched("damaged", &System { digest: "c".repeat(64), ..system() }, false), Err(WRONG));
        assert_eq!(fetched("broken", &System { breaks: true, ..system() }, false), Err(CUT));
        assert_eq!(fetched("stopped", &system(), true), Err(STOPPED));
    }

    #[test]
    fn a_download_of_another_length_or_from_another_host_is_refused() {
        let with = |n: usize, answer: (i32, &str, usize)| {
            let system = system();
            system.answers.lock().unwrap()[n] = (answer.0, answer.1.into(), vec![7; answer.2]);
            system
        };
        assert_eq!(fetched("short", &with(2, (200, "", SIZE - 1)), false), Err(CUT));
        assert_eq!(fetched("long", &with(2, (200, "", SIZE + 1)), false), Err(WRONG));
        let system = with(1, (302, "https://example.com/a", 0));
        assert_eq!(fetched("elsewhere", &system, false), Err(ODD));
        assert_eq!(system.asked.lock().unwrap().len(), 2);
        let around = system_that_redirects_forever();
        assert_eq!(fetched("around", &around, false), Err(ODD));
    }

    fn system_that_redirects_forever() -> System {
        let system = system();
        let moved = system.answers.lock().unwrap()[1].clone();
        system.answers.lock().unwrap().truncate(1);
        system.answers.lock().unwrap().extend(std::iter::repeat_n(moved, 9));
        system
    }
}
