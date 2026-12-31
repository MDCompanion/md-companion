// SPDX-License-Identifier: GPL-3.0-only
//! mdlinux <the program's own folder> <a folder with ROM files> [that of the second memory card]

#![cfg_attr(not(target_os = "linux"), allow(dead_code))]

mod folders;
mod picker;

#[cfg(target_os = "linux")]
fn main() {
    use std::path::PathBuf;

    let mut folders = std::env::args_os().skip(1).map(PathBuf::from);
    let Some(data) = folders.next() else {
        eprintln!("Start it with \"MD Companion.sh\".");
        std::process::exit(2);
    };
    let read = |file: &str| std::fs::read_to_string(file).unwrap_or_default();
    let system = read("/etc/os-release");
    let system = system.lines().find_map(|line| line.strip_prefix("PRETTY_NAME=")).unwrap_or("Linux");
    let about = mdhost::About {
        files: Some(data.clone()),
        data,
        roms: folders.collect(),
        model: read("/proc/device-tree/model").trim_end_matches(['\0', '\n']).to_string(),
        system: system.trim_matches('"').to_string(),
        version: env!("CARGO_PKG_VERSION").into(),
        two_screens: false,
        handheld: true,
        pickers: true,
    };
    mdhost::note(&format!("MD Companion {}, {}, {}", about.version, about.model, about.system));
    if let Err(why) = mdhost::linux::run(about, picker::make) {
        mdhost::note(&format!("MD Companion did not start: {why}"));
        std::process::exit(1);
    }
}

#[cfg(not(target_os = "linux"))]
fn main() {
    eprintln!("This program is for Linux.");
}
