// SPDX-License-Identifier: GPL-3.0-only
//! The usual Windows dialog for choosing a folder, as the Windows headers declare it, and what lies in the chosen one.

use crate::gl::Ptr;
use crate::{note, Entry};
use core::mem::offset_of;
use core::ptr::null_mut;
use core::slice::from_raw_parts;
use std::fs::read_dir;
use std::io::{self, Error};
use std::path::Path;
use std::time::UNIX_EPOCH;

/// `GUID`.
#[repr(C)]
struct Guid(u32, u16, u16, [u8; 8]);

/// `CLSID_FileOpenDialog`.
const FILE_OPEN_DIALOG: Guid = Guid(0xDC1C_5A9C, 0xE88A, 0x4DDE, [0xA5, 0xA1, 0x60, 0xF8, 0x2A, 0x20, 0xAE, 0xF7]);
/// `IID_IFileOpenDialog`.
const I_FILE_OPEN_DIALOG: Guid = Guid(0xD57C_7288, 0xD4AD, 0x4768, [0xBE, 0x02, 0x9D, 0x96, 0x95, 0x32, 0xD9, 0x60]);

/// The functions that every COM object begins with.
#[repr(C)]
struct Unknown {
    _query_and_add: [Ptr; 2],
    release: unsafe extern "system" fn(Ptr) -> u32,
}

/// The functions of `IFileOpenDialog`, up to the last one used here.
#[repr(C)]
struct DialogCalls {
    _unknown: Unknown,
    show: unsafe extern "system" fn(Ptr, Ptr) -> i32,
    _types_and_events: [Ptr; 5],
    set_options: unsafe extern "system" fn(Ptr, u32) -> i32,
    get_options: unsafe extern "system" fn(Ptr, *mut u32) -> i32,
    _folders_and_words: [Ptr; 9],
    get_result: unsafe extern "system" fn(Ptr, *mut Ptr) -> i32,
}
const _: () = assert!(offset_of!(DialogCalls, get_result) == 20 * size_of::<Ptr>());

/// The functions of `IShellItem`, up to the last one used here.
#[repr(C)]
struct ItemCalls {
    _unknown: Unknown,
    _handler_and_parent: [Ptr; 2],
    get_display_name: unsafe extern "system" fn(Ptr, u32, *mut *mut u16) -> i32,
}

#[link(name = "ole32", kind = "raw-dylib")]
extern "system" {
    fn CoInitializeEx(reserved: Ptr, how: u32) -> i32;
    fn CoUninitialize();
    fn CoCreateInstance(class: *const Guid, outer: Ptr, context: u32, interface: *const Guid, object: *mut Ptr) -> i32;
    fn CoTaskMemFree(memory: Ptr);
}

/// `COINIT_APARTMENTTHREADED`, which the dialog needs, and `COINIT_DISABLE_OLE1DDE`.
const COINIT: u32 = 2 | 4;
const CLSCTX_INPROC_SERVER: u32 = 1;
/// `FOS_PICKFOLDERS | FOS_NOCHANGEDIR | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST`.
const FOLDERS: u32 = 0x20 | 0x8 | 0x40 | 0x800;
/// `FOS_NOTESTFILECREATE | FOS_DONTADDTORECENT`. Folder access here is read-only.
const READ_ONLY: u32 = 0x10000 | 0x0200_0000;
const SIGDN_FILESYSPATH: u32 = 0x8005_8000;
/// `ERROR_CANCELLED` as an `HRESULT`.
const CANCELLED: i32 = 0x8007_04C7_u32 as i32;

const NO_FOLDER: &str = "MD Companion can't use that place. Choose a folder on a drive.";

/// Ends what `CoInitializeEx` began.
struct Com;

impl Drop for Com {
    fn drop(&mut self) {
        // SAFETY: made only after `CoInitializeEx` succeeded on this thread, and dropped after all objects.
        unsafe { CoUninitialize() };
    }
}

/// A COM object, or null.
struct Object(Ptr);

impl Drop for Object {
    fn drop(&mut self) {
        if !self.0.is_null() {
            // SAFETY: a COM object begins with the pointer to its functions, and this is the only reference to it.
            unsafe { ((**self.0.cast::<*const Unknown>()).release)(self.0) };
        }
    }
}

/// Lets the player choose a folder; none if they cancel. An error is a sentence for the player. Call it on the thread of
/// the window `owner`: that window takes no input meanwhile, but still gets its messages.
pub fn pick(owner: Ptr) -> Result<Option<String>, String> {
    // SAFETY: the signatures are those of the headers, every object is checked before it is used, and `path` ends with 0
    // and is freed once, after its last use.
    unsafe {
        done(CoInitializeEx(null_mut(), COINIT))?;
        // Declared first and so dropped last.
        let _com = Com;
        let mut dialog = Object(null_mut());
        done(CoCreateInstance(&FILE_OPEN_DIALOG, null_mut(), CLSCTX_INPROC_SERVER, &I_FILE_OPEN_DIALOG, &mut dialog.0))?;
        let calls = &**dialog.0.cast::<*const DialogCalls>();
        let mut options = 0;
        done((calls.get_options)(dialog.0, &mut options))?;
        done((calls.set_options)(dialog.0, options | FOLDERS | READ_ONLY))?;
        let shown = (calls.show)(dialog.0, owner);
        if shown == CANCELLED {
            return Ok(None);
        }
        done(shown)?;
        let mut item = Object(null_mut());
        done((calls.get_result)(dialog.0, &mut item.0))?;
        let calls = &**item.0.cast::<*const ItemCalls>();
        let mut path: *mut u16 = null_mut();
        // A folder on a phone, for example, has no path.
        if (calls.get_display_name)(item.0, SIGDN_FILESYSPATH, &mut path) < 0 || path.is_null() {
            CoTaskMemFree(path.cast());
            return Err(NO_FOLDER.into());
        }
        let length = (0..).take_while(|&at| *path.add(at) != 0).count();
        let place = place(from_raw_parts(path, length));
        CoTaskMemFree(path.cast());
        place.map(Some).ok_or_else(|| NO_FOLDER.into())
    }
}

fn done(code: i32) -> Result<(), String> {
    if code < 0 {
        return Err(format!("Windows could not let you choose a folder: {}", Error::from_raw_os_error(code)));
    }
    Ok(())
}

/// The path as it is, if it names a folder. A library can have the path of the file that describes it.
fn place(path: &[u16]) -> Option<String> {
    String::from_utf16(path).ok().filter(|path| {
        let path = Path::new(path);
        path.is_absolute() && path.is_dir()
    })
}

/// What lies in a folder, without links and names that are not Unicode. The error is the system's own; also when the drive
/// goes away meanwhile, because half a list would look as if the other files were gone.
pub fn list(folder: &str) -> io::Result<Vec<Entry>> {
    let mut entries = Vec::new();
    let mut unnamed = 0;
    for entry in read_dir(folder)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        // A link, which a junction is too, could lead into another folder of the player's.
        if kind.is_symlink() {
            continue;
        }
        let (path, name) = (entry.path(), entry.file_name());
        let (Some(place), Some(name)) = (path.to_str(), name.to_str()) else {
            unnamed += 1;
            continue;
        };
        let about = entry.metadata()?;
        let modified = about.modified().ok().and_then(|time| time.duration_since(UNIX_EPOCH).ok());
        entries.push(Entry {
            place: place.into(),
            name: name.into(),
            folder: kind.is_dir(),
            size: kind.is_file().then(|| about.len()),
            modified: modified.map(|since| since.as_millis() as u64),
        });
    }
    if unnamed > 0 {
        note(&format!("{unnamed} entries left out, their names are not valid Unicode"));
    }
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::super::Windows;
    use super::place;
    use crate::{How, Shell};
    use std::io::{ErrorKind, Read};

    #[test]
    fn a_folder_keeps_its_name_and_a_file_is_none() {
        let folder = std::env::temp_dir().join(format!("MD Companion Spiele für É {}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let file = folder.join("Documents.library-ms");
        std::fs::write(&file, "").unwrap();
        let wide = |path: &std::path::Path| path.to_str().unwrap().encode_utf16().collect::<Vec<_>>();
        assert_eq!(place(&wide(&folder)).as_deref(), folder.to_str());
        assert_eq!(place(&wide(std::path::Path::new("."))), None);
        assert_eq!(place(&wide(&file)), None);
        assert_eq!(place(&[0xD800]), None);
    }

    #[test]
    fn a_folder_is_listed_and_its_files_are_only_read() {
        let folder = std::env::temp_dir().join(format!("MD Companion list {}", std::process::id()));
        std::fs::create_dir_all(folder.join("Japan")).unwrap();
        std::fs::write(folder.join("Pokémon é.md"), "game").unwrap();
        std::fs::write(folder.join("empty.bin"), "").unwrap();
        let shell = Windows(std::sync::mpsc::channel().0);
        assert!(shell.can_pick_bios());

        let mut entries = shell.list(folder.to_str().unwrap()).unwrap();
        entries.sort_by(|a, b| a.name.cmp(&b.name));
        let seen: Vec<_> = entries.iter().map(|e| (e.name.as_str(), e.folder, e.size)).collect();
        assert_eq!(seen, [("Japan", true, None), ("Pokémon é.md", false, Some(4)), ("empty.bin", false, Some(0))]);
        assert!(entries.iter().all(|e| e.modified.is_some()));
        assert!(shell.list(&entries[0].place).unwrap().is_empty());

        let game = &entries[1].place;
        let mut file = shell.open(game, How::Read).unwrap();
        // Another program may still rename it.
        let away = folder.join("away.md");
        std::fs::rename(game, &away).unwrap();
        assert_eq!(shell.open(game, How::Read).unwrap_err().kind(), ErrorKind::NotFound);
        std::fs::rename(&away, game).unwrap();
        let mut text = String::new();
        file.read_to_string(&mut text).unwrap();
        assert_eq!(text, "game");

        assert_eq!(shell.open(game, How::Write).unwrap_err().kind(), ErrorKind::Unsupported);
        assert_eq!(std::fs::read(game).unwrap(), b"game");
        let missing = folder.join("missing");
        assert_eq!(shell.list(missing.to_str().unwrap()).unwrap_err().kind(), ErrorKind::NotFound);
    }
}
