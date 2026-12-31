// SPDX-License-Identifier: GPL-3.0-only
//! What a program needs from the system to offer a newer version of itself. The program decides; the system only fetches,
//! reads packages, and asks the player to confirm.

use std::io;
use std::path::Path;

/// An app, installed or in a file.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Package {
    pub id: String,
    /// The number the system orders versions by.
    pub code: i64,
    pub version: String,
    /// The SHA-256 of each certificate it is signed with, now or in its past, in small hexadecimal digits.
    pub signers: Vec<String>,
}

/// The head of a server's answer.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Answer {
    pub status: i32,
    /// Where a redirect leads. It is never followed by itself.
    pub location: String,
}

/// All but `allowed`, `allow` and `stop` can be slow and belong on a thread of their own, one at a time.
pub trait Updates: Send + Sync {
    /// The app in `file`, whose signature the system has verified, or this app as it is installed.
    fn package(&self, file: Option<&Path>) -> io::Result<Package>;
    /// Sends one request, which names nothing but the product. It replaces the request before.
    fn get(&self, address: &str) -> io::Result<Answer>;
    /// The next part of the answer's body; empty at its end.
    fn more(&self) -> io::Result<Vec<u8>>;
    /// The SHA-256 of a file, in small hexadecimal digits.
    fn digest(&self, file: &Path) -> io::Result<String>;
    /// Whether the player allows this app to hand packages to the system's installer.
    fn allowed(&self) -> bool;
    /// Opens the system's page where the player can allow it.
    fn allow(&self);
    /// Hands the file to the system's installer, if its SHA-256 is still `digest`, and waits while the player is asked. The
    /// result is a status of Android's `PackageInstaller`; the update itself ends this process.
    fn install(&self, file: &Path, digest: &str) -> io::Result<i32>;
    /// Ends the current request, and takes back everything handed to the installer.
    fn stop(&self);
}
