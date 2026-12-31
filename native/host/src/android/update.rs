// SPDX-License-Identifier: GPL-3.0-only
//! `Updates` through `Updates.java`.

use super::java::{self, Give, Method};
use super::{note, Android};
use crate::update::{Answer, Package, Updates};
use std::io;
use std::os::unix::ffi::OsStrExt;
use std::path::Path;

fn path(file: &Path) -> Give<'_> {
    Give::Bytes(file.as_os_str().as_bytes())
}

/// An answer of `N` texts with a zero byte between them.
fn texts<const N: usize>(bytes: Vec<u8>) -> io::Result<[String; N]> {
    let texts: Vec<String> = bytes.split(|b| *b == 0).map(|t| String::from_utf8_lossy(t).into_owned()).collect();
    texts.try_into().map_err(|_| io::ErrorKind::InvalidData.into())
}

fn number<T: std::str::FromStr>(text: &str) -> io::Result<T> {
    text.parse().map_err(|_| io::ErrorKind::InvalidData.into())
}

impl Updates for Android {
    fn package(&self, file: Option<&Path>) -> io::Result<Package> {
        let [id, code, version, signers] = texts(java::bytes(Method::Package, &[file.map_or(Give::Bytes(&[]), path)])?)?;
        Ok(Package { id, code: number(&code)?, version, signers: signers.split(',').map(String::from).collect() })
    }

    fn get(&self, address: &str) -> io::Result<Answer> {
        let [status, location] = texts(java::bytes(Method::Get, &[Give::Bytes(address.as_bytes())])?)?;
        Ok(Answer { status: number(&status)?, location })
    }

    fn more(&self) -> io::Result<Vec<u8>> {
        java::bytes(Method::More, &[])
    }

    fn digest(&self, file: &Path) -> io::Result<String> {
        java::bytes(Method::Digest, &[path(file)]).map(|digest| String::from_utf8_lossy(&digest).into_owned())
    }

    fn allowed(&self) -> bool {
        java::flag(Method::Allowed, &[]).unwrap_or(false)
    }

    fn allow(&self) {
        if let Err(why) = java::void(Method::Allow, &[]) {
            note(&format!("not asked: {why}"));
        }
    }

    fn install(&self, file: &Path, digest: &str) -> io::Result<i32> {
        java::int(Method::Install, &[path(file), Give::Bytes(digest.as_bytes())])
    }

    fn stop(&self) {
        if let Err(why) = java::void(Method::Stop, &[]) {
            note(&format!("the update was not taken back: {why}"));
        }
    }
}
