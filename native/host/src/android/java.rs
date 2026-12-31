// SPDX-License-Identifier: GPL-3.0-only
//! Calls to and from the Java class `app.mdcompanion.host.Native`, through JNI. Strings are passed as UTF-8 bytes.

use core::ffi::{c_char, c_void, CStr};
use core::ptr::null_mut;
use std::io;
use std::sync::OnceLock;

pub type Object = *mut c_void;
/// A pointer to a pointer to the table of JNI functions.
pub type Env = *mut *const [*const c_void; 233];
pub type Vm = *mut *const [*const c_void; 8];

const CLASS: &CStr = c"app/mdcompanion/host/Native";
const VERSION_1_6: i32 = 0x0001_0006;

/// Calls a function by its index in the table (Java Native Interface Specification, chapter 4) and its type.
macro_rules! call {
    ($table:expr, $place:literal, ($($kind:ty),*) -> $result:ty, $($value:expr),*) => {
        core::mem::transmute::<*const c_void, unsafe extern "system" fn($($kind),*) -> $result>((**$table)[$place])($($value),*)
    };
}

#[repr(C)]
#[derive(Clone, Copy)]
pub union Value {
    pub flag: u8,
    pub int: i32,
    pub object: Object,
}

#[repr(C)]
pub struct Native {
    pub name: *const c_char,
    pub signature: *const c_char,
    pub function: *const c_void,
}

struct Java {
    vm: Vm,
    class: Object,
    methods: [Object; Method::COUNT],
}

// SAFETY: the VM, a global reference and method ids are valid on every thread.
unsafe impl Send for Java {}
unsafe impl Sync for Java {}

static JAVA: OnceLock<Java> = OnceLock::new();

#[derive(Clone, Copy)]
pub enum Method {
    Ask,
    List,
    Open,
    Make,
    Rename,
    Remove,
    Package,
    Get,
    More,
    Digest,
    Allowed,
    Allow,
    Install,
    Stop,
    Stopped,
}

impl Method {
    const COUNT: usize = 15;
    const ALL: [(&'static CStr, &'static CStr); Method::COUNT] = [
        (c"ask", c"(II[B[B)V"),
        (c"list", c"([B)[B"),
        (c"open", c"([BZ)I"),
        (c"make", c"([B[BZ)[B"),
        (c"rename", c"([B[B)[B"),
        (c"remove", c"([B)Z"),
        (c"describe", c"([B)[B"),
        (c"get", c"([B)[B"),
        (c"more", c"()[B"),
        (c"digest", c"([B)[B"),
        (c"allowed", c"()Z"),
        (c"allow", c"()V"),
        (c"install", c"([B[B)I"),
        (c"stop", c"()V"),
        (c"stopped", c"([B)[B"),
    ];
}

/// Finds the class and registers its native methods. Returns the value for `JNI_OnLoad`: the JNI version, or -1.
///
/// # Safety
/// `vm` is the one the library was loaded with, and the functions fit their signatures.
pub unsafe fn load(vm: Vm, natives: &[Native]) -> i32 {
    let mut env: Env = null_mut();
    if call!(vm, 6, (Vm, *mut Env, i32) -> i32, vm, &mut env, VERSION_1_6) != 0 {
        return -1;
    }
    let class = call!(env, 6, (Env, *const c_char) -> Object, env, CLASS.as_ptr());
    if class.is_null() {
        return -1;
    }
    let class = call!(env, 21, (Env, Object) -> Object, env, class);
    if class.is_null() {
        return -1;
    }
    let mut methods = [null_mut(); Method::COUNT];
    for (method, (name, signature)) in methods.iter_mut().zip(Method::ALL) {
        *method = call!(env, 113, (Env, Object, *const c_char, *const c_char) -> Object,
            env, class, name.as_ptr(), signature.as_ptr());
        if method.is_null() {
            return -1;
        }
    }
    let count = natives.len() as i32;
    if call!(env, 215, (Env, Object, *const Native, i32) -> i32, env, class, natives.as_ptr(), count) != 0 {
        return -1;
    }
    let _ = JAVA.set(Java { vm, class, methods });
    VERSION_1_6
}

/// Attaches a thread of ours to the Java VM until the thread ends.
struct Attached(Env);

impl Attached {
    fn new() -> Attached {
        let mut env: Env = null_mut();
        let java = JAVA.get().expect("Java loaded this library");
        // SAFETY: the VM lives as long as the process.
        let done = unsafe { call!(java.vm, 7, (Vm, *mut Env, *mut c_void) -> i32, java.vm, &mut env, null_mut()) };
        assert_eq!(done, 0, "no room for another thread in Java");
        Attached(env)
    }
}

impl Drop for Attached {
    fn drop(&mut self) {
        if let Some(java) = JAVA.get() {
            // SAFETY: attached by `new` on this same thread, which has no Java frames left when it ends.
            unsafe { call!(java.vm, 5, (Vm) -> i32, java.vm) };
        }
    }
}

fn env(java: &Java) -> Env {
    thread_local!(static HERE: Attached = Attached::new());
    let mut env: Env = null_mut();
    // SAFETY: as above. A thread made by Java is attached already, and must not be detached here.
    if unsafe { call!(java.vm, 6, (Vm, *mut Env, i32) -> i32, java.vm, &mut env, VERSION_1_6) } == 0 {
        return env;
    }
    HERE.with(|here| here.0)
}

/// An argument of a Java method.
pub enum Give<'a> {
    Bytes(&'a [u8]),
    Int(i32),
    Flag(bool),
}

/// Calls the method and passes its result to `take`. An exception in Java is cleared and returned as an error.
fn answer<T>(method: Method, give: &[Give], take: impl FnOnce(Env, &Java, Object, *const Value) -> T) -> io::Result<T> {
    let java = JAVA.get().ok_or_else(|| io::Error::other("no Java"))?;
    let env = env(java);
    if env.is_null() {
        return Err(io::Error::other("no Java on this thread"));
    }
    let mut values = [Value { object: null_mut() }; 4];
    let mut arrays = [null_mut(); 4];
    // SAFETY: the thread is attached, and every reference made here is released here.
    unsafe {
        for (i, given) in give.iter().enumerate() {
            values[i] = match given {
                Give::Bytes(bytes) => {
                    arrays[i] = array(env, bytes);
                    Value { object: arrays[i] }
                }
                Give::Int(int) => Value { int: *int },
                Give::Flag(flag) => Value { flag: *flag as u8 },
            };
            // Out of memory: with its exception pending, Java must not be asked for the next one.
            if matches!(given, Give::Bytes(_)) && arrays[i].is_null() {
                break;
            }
        }
        let result = if failed(env) {
            Err(io::Error::from(io::ErrorKind::OutOfMemory))
        } else {
            let result = take(env, java, java.methods[method as usize], values.as_ptr());
            if failed(env) {
                Err(io::Error::other("the system refused"))
            } else {
                Ok(result)
            }
        };
        for array in arrays {
            release(env, array);
        }
        result
    }
}

unsafe fn failed(env: Env) -> bool {
    let failed = call!(env, 228, (Env) -> u8, env) != 0;
    if failed {
        call!(env, 17, (Env) -> (), env);
    }
    failed
}

unsafe fn release(env: Env, object: Object) {
    if !object.is_null() {
        call!(env, 23, (Env, Object) -> (), env, object);
    }
}

unsafe fn array(env: Env, bytes: &[u8]) -> Object {
    let length = bytes.len() as i32;
    let array = call!(env, 176, (Env, i32) -> Object, env, length);
    if !array.is_null() {
        call!(env, 208, (Env, Object, i32, i32, *const u8) -> (), env, array, 0, length, bytes.as_ptr());
    }
    array
}

pub fn void(method: Method, give: &[Give]) -> io::Result<()> {
    // SAFETY: the signature in `Method::ALL` says it returns nothing.
    answer(method, give, |env, java, id, values| unsafe {
        call!(env, 143, (Env, Object, Object, *const Value) -> (), env, java.class, id, values)
    })
}

pub fn int(method: Method, give: &[Give]) -> io::Result<i32> {
    // SAFETY: as above, an int.
    answer(method, give, |env, java, id, values| unsafe {
        call!(env, 131, (Env, Object, Object, *const Value) -> i32, env, java.class, id, values)
    })
}

pub fn flag(method: Method, give: &[Give]) -> io::Result<bool> {
    // SAFETY: as above, a boolean.
    answer(method, give, |env, java, id, values| unsafe {
        call!(env, 119, (Env, Object, Object, *const Value) -> u8, env, java.class, id, values) != 0
    })
}

pub fn bytes(method: Method, give: &[Give]) -> io::Result<Vec<u8>> {
    // SAFETY: as above, a byte array. After an exception it is null, and no other call is made before the check.
    let found = answer(method, give, |env, java, id, values| unsafe {
        let array = call!(env, 116, (Env, Object, Object, *const Value) -> Object, env, java.class, id, values);
        if array.is_null() {
            return None;
        }
        let bytes = read(env, array);
        release(env, array);
        Some(bytes)
    })?;
    found.ok_or_else(|| io::Error::from(io::ErrorKind::NotFound))
}

/// The contents of a byte array from Java; empty for null.
///
/// # Safety
/// `env` is this thread's, `array` null or an array of bytes.
pub unsafe fn read(env: Env, array: Object) -> Vec<u8> {
    let length = length(env, array);
    let mut bytes = vec![0u8; length as usize];
    if length > 0 {
        call!(env, 200, (Env, Object, i32, i32, *mut u8) -> (), env, array, 0, length, bytes.as_mut_ptr());
    }
    bytes
}

/// # Safety
/// As for `read`, with an array of floats.
pub unsafe fn floats(env: Env, array: Object) -> Vec<f32> {
    let length = length(env, array);
    let mut floats = vec![0f32; length as usize];
    if length > 0 {
        call!(env, 205, (Env, Object, i32, i32, *mut f32) -> (), env, array, 0, length, floats.as_mut_ptr());
    }
    floats
}

unsafe fn length(env: Env, array: Object) -> i32 {
    if array.is_null() {
        return 0;
    }
    call!(env, 171, (Env, Object) -> i32, env, array)
}

/// # Safety
/// As for `read`.
pub unsafe fn text(env: Env, array: Object) -> String {
    String::from_utf8_lossy(&read(env, array)).into_owned()
}

pub const fn native(name: &'static CStr, signature: &'static CStr, function: *const c_void) -> Native {
    Native { name: name.as_ptr(), signature: signature.as_ptr(), function }
}

