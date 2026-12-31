// SPDX-License-Identifier: GPL-3.0-only
//! The default Windows audio device. WinMM accepts queued stereo PCM without tying the device to
//! the thread that opened it. The host does rate control and reopens a missing or stalled device.

use crate::{sound::CAPACITY, speaker::Device, RATE};
use std::cell::{Cell, RefCell};
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};

type Pair = [i16; 2];
type Handle = usize;
const BLOCK: usize = RATE as usize / 200; // Five milliseconds.
const MAPPER: u32 = u32::MAX;
const CALLBACK_FUNCTION: u32 = 0x30000;
const WOM_DONE: u32 = 0x3bd;

/// WAVEFORMATEX and WAVEHDR from the Windows multimedia API.
#[repr(C, packed)]
struct Format {
    pcm: u16,
    channels: u16,
    rate: u32,
    bytes_per_second: u32,
    alignment: u16,
    bits: u16,
    extra: u16,
}

#[repr(C)]
struct Header {
    data: *const Pair,
    bytes: u32,
    recorded: u32,
    user: usize,
    flags: u32,
    loops: u32,
    next: usize,
    reserved: usize,
}
const SIZE: u32 = size_of::<Header>() as u32;
const _: () = assert!(size_of::<Format>() == 18 && SIZE == 48 && size_of::<Pair>() == 4);

type Callback = unsafe extern "system" fn(Handle, u32, usize, *mut Header, usize);

#[link(name = "winmm", kind = "raw-dylib")]
extern "system" {
    fn waveOutOpen(out: *mut Handle, id: u32, format: &Format, call: Callback, data: usize, flags: u32) -> u32;
    fn waveOutPrepareHeader(out: Handle, header: *mut Header, size: u32) -> u32;
    fn waveOutWrite(out: Handle, header: *mut Header, size: u32) -> u32;
    fn waveOutUnprepareHeader(out: Handle, header: *mut Header, size: u32) -> u32;
    fn waveOutReset(out: Handle) -> u32;
    fn waveOutClose(out: Handle) -> u32;
}

/// Only the driver touches the header during playback. It receives the first field's address.
#[repr(C)]
struct Block {
    header: Header,
    done: AtomicBool,
    samples: [Pair; BLOCK],
}

/// SAFETY: WOM_DONE returns a header that is still in the queue. No system calls from this callback.
unsafe extern "system" fn returned(_: Handle, message: u32, _: usize, header: *mut Header, _: usize) {
    if message == WOM_DONE {
        (*header.cast::<Block>()).done.store(true, Ordering::Release);
    }
}

pub struct Stream {
    out: Handle,
    queue: RefCell<VecDeque<(*mut Block, usize)>>,
    room: Cell<usize>,
    dry: Cell<i32>,
    failed: Cell<bool>,
}

// SAFETY: the stream is moved from the opener to one writer. Only the callback shares the atomic flag.
unsafe impl Send for Stream {}

impl Stream {
    fn reap(&self) -> usize {
        let mut queue = self.queue.borrow_mut();
        let was_playing = !queue.is_empty();
        while let Some(&(block, _)) = queue.front() {
            // SAFETY: the allocation stays put until both the callback and the driver have released it.
            unsafe {
                if !(*block).done.load(Ordering::Acquire) {
                    break;
                }
                if waveOutUnprepareHeader(self.out, block.cast(), SIZE) != 0 {
                    self.failed.set(true);
                    break;
                }
                queue.pop_front();
                drop(Box::from_raw(block));
            }
        }
        if was_playing && queue.is_empty() {
            self.dry.set(self.dry.get().saturating_add(1));
        }
        queue.iter().map(|&(_, count)| count).sum()
    }

    fn submit(&self, pairs: &[Pair]) -> bool {
        let mut samples = [[0; 2]; BLOCK];
        samples[..pairs.len()].copy_from_slice(pairs);
        let header = Header {
            data: std::ptr::null(), bytes: std::mem::size_of_val(pairs) as u32, recorded: 0, user: 0,
            flags: 0, loops: 0, next: 0, reserved: 0,
        };
        let block = Box::into_raw(Box::new(Block { header, samples, done: AtomicBool::new(false) }));
        // SAFETY: neither header nor samples move until the block is unprepared. A rejected write
        // has no callback. Never free a prepared block that a faulty device has not returned.
        unsafe {
            (*block).header.data = std::ptr::addr_of!((*block).samples).cast();
            if waveOutPrepareHeader(self.out, block.cast(), SIZE) != 0 {
                drop(Box::from_raw(block));
                return false;
            }
            if waveOutWrite(self.out, block.cast(), SIZE) != 0 {
                if waveOutUnprepareHeader(self.out, block.cast(), SIZE) == 0 {
                    drop(Box::from_raw(block));
                }
                return false;
            }
        }
        self.queue.borrow_mut().push_back((block, pairs.len()));
        true
    }
}

#[test]
fn a_returned_audio_block_is_marked_only_on_completion() {
    let mut block = Block {
        header: Header { data: std::ptr::null(), bytes: 4, recorded: 0, user: 0, flags: 0, loops: 0, next: 0, reserved: 0 },
        samples: [[0; 2]; BLOCK],
        done: AtomicBool::new(false),
    };
    // SAFETY: the synthetic header belongs to this block and no driver is involved.
    unsafe {
        returned(0, 0x3bb, 0, std::ptr::null_mut(), 0);
        assert!(!block.done.load(Ordering::Acquire));
        returned(0, WOM_DONE, 0, std::ptr::addr_of_mut!(block).cast(), 0);
        assert!(block.done.load(Ordering::Acquire));
    }
}

impl Device for Stream {
    fn open() -> Option<Self> {
        let format = Format { pcm: 1, channels: 2, rate: RATE, bytes_per_second: RATE * 4, alignment: 4, bits: 16, extra: 0 };
        let mut out = 0;
        // SAFETY: valid PCM format for the call, and the callback stays loaded for the life of the process.
        if unsafe { waveOutOpen(&mut out, MAPPER, &format, returned, 0, CALLBACK_FUNCTION) } != 0 {
            return None;
        }
        Some(Self {
            out, queue: RefCell::default(), room: Cell::new(CAPACITY), dry: Cell::new(0), failed: Cell::new(false),
        })
    }

    fn resize(&self, room: usize) {
        self.room.set(room.min(CAPACITY));
    }

    fn burst(&self) -> usize { BLOCK }
    fn capacity(&self) -> usize { CAPACITY }
    fn underruns(&self) -> i32 { self.dry.get() }
    fn waiting(&self) -> usize { self.reap() }

    fn write(&self, sound: &[Pair]) -> i32 {
        let count = sound.len().min(self.room.get().saturating_sub(self.reap()));
        if self.failed.get() || !sound[..count].chunks(BLOCK).all(|pairs| self.submit(pairs)) {
            return -1;
        }
        count as i32
    }

    fn pause(&self) {
        // SAFETY: the stream owns this handle. A reset returns queued blocks and discards all sound.
        if unsafe { waveOutReset(self.out) } != 0 {
            self.failed.set(true);
        }
        let dry = self.dry.get();
        self.reap();
        self.dry.set(dry);
    }

    fn resume(&self) -> bool {
        !self.failed.get()
    }
}

impl Drop for Stream {
    fn drop(&mut self) {
        self.pause();
        // SAFETY: no more writes. If a driver still owns a block its allocation must outlive the stream.
        unsafe { waveOutClose(self.out) };
    }
}
