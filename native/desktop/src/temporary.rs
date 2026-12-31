// SPDX-License-Identifier: GPL-3.0-only
//! Some archive viewers run the executable from a folder they later discard.

use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use std::path::{Path, PathBuf};
use std::ptr::null_mut;

/// Resolve links, short names, actual case and extended paths before comparing whole components.
pub fn contains(program: &Path) -> bool {
    let Ok(program) = program.canonicalize() else { return false };
    ["TMP", "TEMP"].into_iter().filter_map(std::env::var_os).any(|value| {
        let path = Path::new(&value);
        path.is_absolute() && path.canonicalize().is_ok_and(|temp| {
            candidate(&program, &temp) && PLACES.iter().all(|id| distinct(id, &temp))
        })
    })
}

fn candidate(program: &Path, temp: &Path) -> bool {
    temp.parent().is_some() && program.starts_with(temp)
}

// Windows can redirect these folders. An environment variable set to one of them (or a parent)
// is too broad to identify a temporary extraction.
#[repr(C)]
struct Guid(u32, u16, u16, [u8; 8]);

const PLACES: &[Guid] = &[
    Guid(0x5e6c858f, 0x0e22, 0x4760, [0x9a, 0xfe, 0xea, 0x33, 0x17, 0xb6, 0x71, 0x73]), // Profile
    Guid(0xb4bfcc3a, 0xdb2c, 0x424c, [0xb0, 0x29, 0x7f, 0xe9, 0x9a, 0x87, 0xc6, 0x41]), // Desktop
    Guid(0xfdd39ad0, 0x238f, 0x46af, [0xad, 0xb4, 0x6c, 0x85, 0x48, 0x03, 0x69, 0xc7]), // Documents
    Guid(0x374de290, 0x123f, 0x4565, [0x91, 0x64, 0x39, 0xc4, 0x92, 0x5e, 0x46, 0x7b]), // Downloads
    Guid(0x905e63b6, 0xc1bf, 0x494e, [0xb2, 0x9c, 0x65, 0xb7, 0x32, 0xd3, 0xd2, 0x1a]), // Program Files
    Guid(0x7c5a40ef, 0xa0fb, 0x4bfc, [0x87, 0x4a, 0xc0, 0xf2, 0xe0, 0xb9, 0xfa, 0x8e]), // Program Files (x86)
    Guid(0x5cd7aee2, 0x2219, 0x4a67, [0xb8, 0x5d, 0x6c, 0x9c, 0xe1, 0x56, 0x60, 0xcb]), // User Program Files
    Guid(0xf1b32785, 0x6fba, 0x4fcf, [0x9d, 0x55, 0x7b, 0x8e, 0x7f, 0x15, 0x70, 0x91]), // Local AppData
    Guid(0x3eb685db, 0x65f9, 0x4cf6, [0xa0, 0x3a, 0xe3, 0xef, 0x65, 0x72, 0x9f, 0x3d]), // Roaming AppData
    Guid(0x62ab5d82, 0xfdc1, 0x4dc3, [0xa9, 0xdd, 0x07, 0x0d, 0x1d, 0x49, 0x5d, 0x97]), // ProgramData
];

fn distinct(id: &Guid, temp: &Path) -> bool {
    #[link(name = "shell32", kind = "raw-dylib")]
    extern "system" {
        fn SHGetKnownFolderPath(id: &Guid, flags: u32, user: *mut (), path: *mut *mut u16) -> i32;
    }
    #[link(name = "ole32", kind = "raw-dylib")]
    extern "system" {
        fn CoTaskMemFree(memory: *mut u16);
    }
    const DONT_VERIFY: u32 = 0x4000;
    let mut path = null_mut();
    // SAFETY: the shell supplies a terminated UTF-16 string on success. Copy it before freeing it.
    let place = unsafe {
        let result = SHGetKnownFolderPath(id, DONT_VERIFY, null_mut(), &mut path);
        if result < 0 || path.is_null() {
            CoTaskMemFree(path);
            return false;
        }
        let mut len = 0;
        while *path.add(len) != 0 {
            len += 1;
        }
        let name = OsString::from_wide(std::slice::from_raw_parts(path, len));
        CoTaskMemFree(path);
        PathBuf::from(name)
    };
    match place.canonicalize() {
        Ok(place) => !place.starts_with(temp),
        Err(why) => why.kind() == std::io::ErrorKind::NotFound,
    }
}

#[test]
fn only_a_whole_temporary_folder_below_the_root() {
    let temp = Path::new(r"\\?\C:\Scratch");
    assert!(candidate(temp, temp));
    assert!(candidate(&temp.join("Archive"), temp));
    assert!(!candidate(Path::new(r"\\?\C:\Scratch2"), temp));
    assert!(!candidate(temp, Path::new(r"\\?\C:\")));
}
