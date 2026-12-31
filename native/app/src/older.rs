// SPDX-License-Identifier: GPL-3.0-only
//! Converts saved states of the versions before the native program (format 2, read by `mdarchive`) into states of this
//! emulator. Parts that old states never held are as at power-on. A state that lacks any other part is refused.

use crate::tweaks;
use mdarchive::state::State;
use mdarchive::Value;
use mdengine::cartridge::{header_saves, Saves};
use mdengine::game::Game;
use mdengine::genesis::Genesis;
use mdprogram::rom;
use mdprogram::tweaks::Tweak;
use mdprogram::saves::{other_copy, Moment};
use mdstate::Kind;
use std::collections::BTreeMap;

/// Master clocks from one YM2612 sample to the next.
const FM_SAMPLE: i64 = 7 * 144;
/// Master clocks in one 68000 clock.
const CPU_CLOCK: i64 = 7;

/// The error says why a state cannot be used, in words for the player.
type Got<T> = Result<T, String>;

/// Reads what the lists and the loading need. `console` stays in the old format, for `parts` to convert.
pub fn moment(bytes: &[u8]) -> Option<Moment> {
    let state = read(bytes).ok()?;
    let text = |name: &str| state.part(name).and_then(Value::text).unwrap_or_default().to_string();
    let mut copy = text("copy");
    if copy.is_empty() {
        // It names no copy. The last opcode and its address stand in: another release nearly always differs there.
        let cpu = |name| Some(state.part(&format!("machine/cpu/{name}"))?.number()? as i64 as u32);
        if let (Some(at), Some(word)) = (cpu("opcodePc"), cpu("opcode")) {
            copy = format!("@{at}:{}", word as u16);
        }
    }
    Some(Moment { console: bytes.to_vec(), copy, tag: text("tag"), view: text("view"), picture: Vec::new() })
}

fn read(bytes: &[u8]) -> Got<State> {
    State::read(bytes).map_err(|why| why.to_string())
}

pub fn is_older(console: &[u8]) -> bool {
    mdarchive::state::is_state(console)
}

/// The address range of the save memory when it is mapped in, on a cartridge that can switch it. `saves` is what the
/// game says about its saves, in place of the header.
pub fn window(rom: &[u8], saves: Option<Saves>) -> Option<(u32, u32)> {
    match saves.unwrap_or_else(|| header_saves(rom)) {
        Saves::Memory(m) if rom.len() > m.start as usize => Some((m.start & !0xffff, m.end | 0xffff)),
        _ => None,
    }
}

/// Loads the file of a saved state, of this program or an older one, into a console just powered on with `rom`.
/// `tweaks` are those of its game. The error says why not, and then nothing has changed.
pub fn begin<G: Game>(console: &mut Genesis<G>, file: &[u8], rom: &[u8], saves: Option<Saves>, tweaks: &'static [Tweak]) -> Got<()> {
    let moment = Moment::unpack(file).map_or_else(|| read(file).map(|_| moment(file).unwrap_or_default()), Ok)?;
    if other_copy(&moment.copy, &rom::copy_mark(rom), rom, &|at, word| tweaks::change(tweaks, rom, at, word)) {
        return Err("it is of another copy of the game".into());
    }
    let state = match is_older(&moment.console) {
        true => parts(&moment.console, &console.save_state(), window(rom, saves))?,
        false => moment.console,
    };
    if console.load_state(&state) { Ok(()) } else { Err("the console does not take it".into()) }
}

#[derive(Default)]
struct Parts(BTreeMap<String, (Kind, Vec<u8>)>);

impl Parts {
    fn put(&mut self, name: impl Into<String>, kind: Kind, bytes: Vec<u8>) {
        self.0.insert(name.into(), (kind, bytes));
    }

    fn u32(&mut self, name: impl Into<String>, value: f64) {
        self.put(name, Kind::U32, (value as i64 as u32).to_le_bytes().into());
    }

    fn i32(&mut self, name: impl Into<String>, value: f64) {
        self.put(name, Kind::I32, (value as i64 as i32).to_le_bytes().into());
    }

    fn i64(&mut self, name: impl Into<String>, value: f64) {
        self.put(name, Kind::I64, (value as i64).to_le_bytes().into());
    }

    fn f64(&mut self, name: impl Into<String>, value: f64) {
        self.put(name, Kind::F64, value.to_le_bytes().into());
    }

    fn u8(&mut self, name: impl Into<String>, value: f64) {
        self.put(name, Kind::U8, vec![value as i64 as u8]);
    }

    fn bool(&mut self, name: impl Into<String>, value: f64) {
        self.u8(name, (value != 0.0) as u8 as f64);
    }

    fn i32s(&mut self, name: impl Into<String>, values: &[f64]) {
        self.put(name, Kind::I32, values.iter().flat_map(|v| (*v as i64 as i32).to_le_bytes()).collect());
    }
}

/// A record of the old state.
#[derive(Clone, Copy)]
struct Old<'a>(&'a Value);

impl<'a> Old<'a> {
    fn get<T>(self, name: &str, take: impl FnOnce(&'a Value) -> Option<T>) -> Got<T> {
        self.0.get(name).and_then(take).ok_or_else(|| format!("it does not say \"{name}\", which this version needs"))
    }

    fn of(self, name: &str) -> Got<Old<'a>> {
        self.get(name, |value| Some(Old(value)))
    }

    /// A number, or yes and no as 1 and 0.
    fn n(self, name: &str) -> Got<f64> {
        self.get(name, number)
    }

    fn all(self, name: &str) -> Got<Vec<f64>> {
        self.get(name, numbers)
    }

    /// A list of at least `least` numbers.
    fn many(self, name: &str, least: usize) -> Got<Vec<f64>> {
        self.get(name, |value| numbers(value).filter(|n| n.len() >= least))
    }

    fn bytes(self, name: &str) -> Got<Vec<u8>> {
        self.get(name, |value| if let Value::U8(bytes) = value { Some(bytes.clone()) } else { None })
    }
}

/// The height of the picture. The first versions supported only 224 lines and did not store it.
fn picture_lines(vdp: Old) -> f64 {
    vdp.n("pictureLines").unwrap_or(224.0)
}

fn number(value: &Value) -> Option<f64> {
    match value {
        Value::Number(n) => Some(*n),
        Value::Bool(on) => Some(*on as u8 as f64),
        _ => None,
    }
}

fn numbers(value: &Value) -> Option<Vec<f64>> {
    match value {
        Value::List(list) => list.iter().map(number).collect(),
        Value::U8(list) => Some(list.iter().map(|v| *v as f64).collect()),
        Value::U16(list) => Some(list.iter().map(|v| *v as f64).collect()),
        Value::U32(list) => Some(list.iter().map(|v| *v as f64).collect()),
        Value::I32(list) => Some(list.iter().map(|v| *v as f64).collect()),
        _ => None,
    }
}

/// "busDmaEnd" is `bus_dma_end` here.
fn spelled(name: &str) -> String {
    let mut out = String::with_capacity(name.len() + 8);
    for c in name.chars() {
        if c.is_ascii_uppercase() {
            out.push('_');
        }
        out.push(c.to_ascii_lowercase());
    }
    out
}

/// Converts an old state. `fresh` is the state of a console just powered on with the same cartridge, and `window` is
/// what the function of that name returns for it.
pub fn parts(console: &[u8], fresh: &[u8], window: Option<(u32, u32)>) -> Got<Vec<u8>> {
    let state = read(console)?;
    // The oldest files hold the machine alone.
    let machine = Old(state.part("machine").unwrap_or(state.all()));
    let mut to = Parts::default();
    processor(machine.of("cpu")?, &mut to)?;
    video(machine.of("vdp")?, &mut to)?;
    let frame_start = machine.n("frameStartMclk")?;
    // The oldest states have these two bits instead: bit 0 the Z80 runs, bit 1 the bus is requested.
    let old = machine.n("zstate").unwrap_or(0.0) as u32;
    let z80 = machine.of("z80").ok();
    let requested = z80.and_then(|z| z.n("requested").ok()).unwrap_or((old >> 1 & 1) as f64);
    let reset = z80.and_then(|z| z.n("reset").ok()).unwrap_or((!old & 1) as f64);
    match machine.of("sound") {
        Ok(sound) => sounds(sound, &mut to)?,
        Err(_) => silent(machine, fresh, reset == 0.0, requested, &mut to)?,
    }
    to.i64("machine/sound/frame_start", frame_start);
    to.put("machine/sound/z80/ram", Kind::U8, machine.bytes("zram")?);
    to.put("machine/ram", Kind::U8, machine.bytes("ram")?);
    if let Ok(battery) = machine.bytes("battery") {
        let fits = mdstate::parts(fresh).any(|p| p.name == b"machine/battery" && p.values.len() == battery.len());
        if fits {
            to.put("machine/battery", Kind::U8, battery);
        }
    }
    to.put("machine/io/regs", Kind::U32, machine.bytes("io")?.iter().flat_map(|v| (*v as u32).to_le_bytes()).collect());
    let pads = machine.get("pads", |value| if let Value::List(pads) = value { Some(pads) } else { None })?;
    for (n, pad) in pads.iter().take(2).enumerate() {
        // Six numbers, of which the first is the format, 2. A pad in an older format starts its sequence again.
        if let Some([2.0, buttons, high, lows, moved, _]) = numbers(pad).as_deref() {
            to.u32(format!("machine/io/pads/{n}/buttons"), *buttons);
            to.bool(format!("machine/io/pads/{n}/th_high"), *high);
            to.u32(format!("machine/io/pads/{n}/lows"), lows.clamp(0.0, 4.0));
            to.i64(format!("machine/io/pads/{n}/moved"), *moved);
        }
    }
    to.bool("machine/z_requested", requested);
    to.bool("machine/z_reset", reset);
    to.i64("machine/clock/adjust", machine.n("clockAdjust")?);
    to.i64("machine/clock/frame_start", frame_start);
    to.i64("machine/clock/bus_now", machine.n("busNow")?);
    to.put("machine/frame", Kind::U64, (machine.n("frame")? as u64).to_le_bytes().into());
    if let (Ok(bits), Some(window)) = (machine.n("saveSwitch"), window) {
        let (start, end) = if bits as u32 & 1 != 0 { window } else { (u32::MAX, 0) };
        to.u32("machine/win_start", start as f64);
        to.u32("machine/win_end", end as f64);
        to.bool("machine/save_protected", (bits as u32 & 2) as f64);
    }
    if let Some(chip) = machine.of("eeprom").ok().filter(|chip| chip.n("format") == Ok(2.0)) {
        eeprom(chip, &mut to)?;
    }
    fill(fresh, to)
}

/// Replaces the parts of `fresh` by those of the same name. One that `fresh` does not have is an error.
fn fill(fresh: &[u8], mut to: Parts) -> Got<Vec<u8>> {
    let mut out = Vec::with_capacity(fresh.len());
    // Only the machine: the game's own module starts again.
    for part in mdstate::parts(fresh).filter(|p| p.name.starts_with(b"machine/")) {
        let name = std::str::from_utf8(part.name).map_err(|e| e.to_string())?;
        let values = match to.0.remove(name) {
            Some((kind, bytes)) if kind == part.kind && bytes.len() == part.values.len() => bytes,
            Some(_) => return Err(format!("its \"{name}\" has another size than here")),
            None => part.values.to_vec(),
        };
        mdstate::put_bytes(&mut out, name, part.kind, part.needed, &values);
    }
    // Such as the parts of an EEPROM, on a cartridge that has none.
    to.0.keys().next().map_or(Ok(out), |name| Err(format!("this cartridge has no \"{name}\"")))
}

fn processor(from: Old, to: &mut Parts) -> Got<()> {
    let at = |name: &str| format!("machine/cpu/{name}");
    let registers = from.all("r")?;
    to.put(at("r"), Kind::U32, registers.iter().flat_map(|r| (*r as i64 as u32).to_le_bytes()).collect());
    for name in ["pc", "otherSp", "irqLevel", "opcode", "opcodePc"] {
        to.u32(at(&spelled(name)), from.n(name)?);
    }
    let sr = from.n("sr")? as u32;
    for (name, bit) in [("c", 0), ("v", 1), ("z", 2), ("n", 3), ("x", 4), ("s", 13), ("t", 15)] {
        to.u32(at(name), (sr >> bit & 1) as f64);
    }
    to.u32(at("imask"), (sr >> 8 & 7) as f64);
    to.i64(at("cycles"), from.n("cycles")?);
    to.bool(at("stopped"), from.n("stopped")?);
    to.bool(at("irq_inhibit"), from.n("irqInhibit")?);
    Ok(())
}

fn video(from: Old, to: &mut Parts) -> Got<()> {
    let at = |name: &str| format!("machine/vdp/{}", spelled(name));
    if from.n("cleanRoomVdp").is_err() {
        return video_at_rest(from, to);
    }
    for name in ["reg", "vram", "sat"] {
        to.put(at(name), Kind::U8, from.bytes(name)?);
    }
    for name in ["cram", "vsram", "fifoRing"] {
        let words = from.all(name)?;
        to.put(at(name), Kind::U16, words.iter().flat_map(|w| (*w as i64 as u16).to_le_bytes()).collect());
    }
    for name in ["status", "code", "addr", "readBuffer", "hvLatched", "busDmaTarget", "busDmaHigh", "busDmaLow"] {
        to.u32(at(name), from.n(name)?);
    }
    to.u32(at("fifoIdx"), (from.n("fifoIdx")? as u32 & 3) as f64);
    for name in ["line", "hintCounter", "busDmaRemaining"] {
        to.i32(at(name), from.n(name)?);
    }
    to.i32(at("pictureLines"), picture_lines(from));
    for name in ["lineStartMclk", "busDmaEnd", "internalDmaBytes", "internalDmaEndMclk"] {
        to.i64(at(name), from.n(name)?);
    }
    for name in
        ["pending", "vintPending", "hintPending", "dmaFillArmed", "busDmaActive", "internalDmaIsCopy", "prevLineLastXNonZero"]
    {
        to.bool(at(name), from.n(name)?);
    }
    let pal = from.n("pal")?;
    to.bool(at("pal"), pal);
    to.i32(at("linesPerFrame"), if pal != 0.0 { 313.0 } else { 262.0 });
    let mut drain = from.all("fifoDrain")?;
    to.u32(at("fifoCount"), drain.len().min(4) as f64);
    drain.resize(4, 0.0);
    to.put(at("fifoDrain"), Kind::I64, drain.iter().flat_map(|t| (*t as i64).to_le_bytes()).collect());
    Ok(())
}

/// For states without the field `cleanRoomVdp`, in which some fields had another meaning. VRAM, CRAM, VSRAM, the registers
/// and the current line are used; commands and DMA start idle.
fn video_at_rest(from: Old, to: &mut Parts) -> Got<()> {
    const COPYING: u32 = 0x02;
    const FRAME_INTERRUPT: u32 = 0x80;
    let at = |name: &str| format!("machine/vdp/{name}");
    let (reg, vram) = (from.bytes("reg")?, from.bytes("vram")?);
    let register = |n: usize| reg.get(n).copied().unwrap_or(0);
    let sprites = from.bytes("sat").unwrap_or_else(|_| {
        // The VDP's cache of the sprite table: 80 sprites or 64.
        let (base, length) = match register(12) & 1 {
            0 => ((register(5) as usize & 0x7f) << 9, 512),
            _ => ((register(5) as usize & 0x7e) << 9, 640),
        };
        (0..1024).map(|i| if i < length { vram.get((base + i) & 0xffff).copied().unwrap_or(0) } else { 0 }).collect()
    });
    for name in ["cram", "vsram"] {
        let words = from.all(name)?;
        to.put(at(name), Kind::U16, words.iter().flat_map(|w| (*w as i64 as u16).to_le_bytes()).collect());
    }
    let status = from.n("status")? as u32;
    to.u32(at("status"), (status & !COPYING) as f64);
    to.bool(at("vint_pending"), (status & FRAME_INTERRUPT) as f64);
    to.i32(at("hint_counter"), register(10) as f64);
    to.i32(at("line"), from.n("line")?);
    to.i32(at("picture_lines"), picture_lines(from));
    for (name, bytes) in [("reg", reg), ("vram", vram), ("sat", sprites)] {
        to.put(at(name), Kind::U8, bytes);
    }
    Ok(())
}

/// A state made without sound: the Z80 starts its program again, and both sound chips are as at power-on, at the time the
/// 68000 has reached.
fn silent(machine: Old, fresh: &[u8], released: bool, requested: f64, to: &mut Parts) -> Got<()> {
    let at = |name: &str| format!("machine/sound/{name}");
    let first = |name: &str| {
        let part = mdstate::parts(fresh).find(|p| p.name == at(name).as_bytes());
        part.and_then(|p| p.values.try_into().ok()).ok_or(format!("the console has no \"{name}\""))
    };
    let whole = |name: &str| first(name).map(i64::from_le_bytes);
    let now = machine.of("cpu")?.n("cycles")? as i64 * CPU_CLOCK + machine.n("clockAdjust")? as i64;
    for name in ["now", "due", "z_clock"] {
        to.i64(at(name), now as f64);
    }
    // Their first step comes as long after `now` as it comes after power-on.
    to.i64(at("next_psg"), (now + whole("next_psg")?) as f64);
    to.f64(at("next_out"), now as f64 + f64::from_le_bytes(first("next_out")?));
    to.i64(at("next_ym"), next_fm(whole("grid_origin")?, now) as f64);
    to.bool(at("reset_released"), released as u8 as f64);
    to.bool(at("bus_requested"), requested);
    Ok(())
}

/// The YM2612's first sample after `now`, on the grid from `origin`.
fn next_fm(origin: i64, now: i64) -> i64 {
    let first = origin + 1;
    first.saturating_add((now.saturating_sub(first).div_euclid(FM_SAMPLE) + 1).max(0).saturating_mul(FM_SAMPLE))
}

fn sounds(from: Old, to: &mut Parts) -> Got<()> {
    let at = |name: &str| format!("machine/sound/{name}");
    to.u32(at("bank"), from.n("bank")?);
    to.bool(at("reset_released"), from.n("resetReleased")?);
    to.bool(at("bus_requested"), from.n("busRequested")?);
    to.bool(at("dma_wait"), from.n("dmaWait").unwrap_or(0.0));
    let timing = from.many("timing", 12)?;
    let (now, next) = (timing[0] as i64, timing[2] as i64);
    for (name, value) in [("now", now), ("due", now), ("z_clock", timing[1] as i64), ("next_psg", timing[3] as i64)] {
        to.i64(at(name), value as f64);
    }
    // The YM2612's samples stay on their grid. `now` may be earlier than what was mixed already.
    let origin = (next - 1) % FM_SAMPLE;
    to.i64(at("grid_origin"), origin as f64);
    to.i64(at("next_ym"), next_fm(origin, now) as f64);
    to.f64(at("next_out"), timing[4]);
    for (name, n) in [("dc_in_l", 8), ("dc_in_r", 9), ("dc_out_l", 10), ("dc_out_r", 11), ("lp_l", 12), ("lp_r", 13)] {
        to.f64(at(name), timing.get(n).copied().unwrap_or(0.0));
    }

    let z80 = from.of("z80")?;
    let registers = z80.all("regs")?;
    for (name, value) in ["a", "f", "b", "c", "d", "e", "h", "l", "a2", "f2", "b2", "c2", "d2", "e2", "h2", "l2"].iter().zip(registers) {
        to.i32(at(&format!("z80/{name}")), value);
    }
    for name in ["ix", "iy", "sp", "pc", "i", "im"] {
        to.i32(at(&format!("z80/{name}")), z80.n(name)?);
    }
    let r = z80.n("r")? as i32;
    to.i32(at("z80/r"), (r & 0x7f) as f64);
    to.i32(at("z80/r_high"), (r & 0x80) as f64);
    for name in ["iff1", "iff2", "halted", "eiDelay", "irqLine"] {
        to.bool(at(&format!("z80/{}", spelled(name))), z80.n(name)?);
    }
    to.i64(at("z80/cycles"), z80.n("cycles")?);

    let psg = from.of("psg")?;
    for name in ["period", "atten", "counter"] {
        to.i32s(at(&format!("psg/{name}")), &psg.all(name)?);
    }
    to.put(at("psg/high"), Kind::U8, psg.all("high")?.iter().map(|v| (*v != 0.0) as u8).collect());
    for name in ["lfsr", "noiseCtl", "latch"] {
        to.i32(at(&format!("psg/{}", spelled(name))), psg.n(name)?);
    }
    // The output is computed at the first step.
    to.i32(at("psg/next_change"), 0.0);
    fm(from.of("ym")?, to)
}

fn fm(from: Old, to: &mut Parts) -> Got<()> {
    let at = |name: &str| format!("machine/sound/ym/{name}");
    let (ops, channels) = (from.of("op")?, from.of("ch")?);
    let each = |to: &mut Parts, values: Vec<f64>, name: &str, put: fn(&mut Parts, String, f64)| {
        for (n, value) in values.into_iter().enumerate().take(24) {
            put(to, at(&format!("ch/{}/op/{}/{name}", n / 4, n % 4)), value);
        }
    };
    for name in ["dt", "mul", "tl", "ks", "ar", "dr", "sr", "sl", "rr", "phase", "inc", "env", "ksv"] {
        each(to, ops.all(name)?, name, |to, name, v| to.i32(name, v));
    }
    each(to, from.all("ssg")?, "ssg", |to, name, v| to.i32(name, v));
    each(to, ops.all("state")?, "state", |to, name, v| to.u8(name, v));
    for name in ["am", "keyed"] {
        each(to, ops.all(name)?, name, |to, name, v| to.bool(name, v));
    }
    // States from before these were modelled: the key register equals the key, and nothing is mirrored or held.
    each(to, ops.all("keyReg").or(ops.all("keyed"))?, "key_reg", |to, name, v| to.bool(name, v));
    for name in ["ssgInv", "ssgHeld"] {
        each(to, ops.all(name).unwrap_or_default(), &spelled(name), |to, name, v| to.bool(name, v));
    }
    for name in ["fnum", "block", "alg", "fb", "ams", "fms", "fb0", "fb1"] {
        for (n, value) in channels.all(name)?.into_iter().enumerate().take(6) {
            to.i32(at(&format!("ch/{n}/{name}")), value);
        }
    }
    for name in ["panL", "panR"] {
        for (n, value) in channels.all(name)?.into_iter().enumerate().take(6) {
            to.bool(at(&format!("ch/{n}/{}", spelled(name))), value);
        }
    }
    for name in ["fnum3", "block3"] {
        to.i32s(at(name), &channels.all(name)?);
    }
    let misc = from.many("misc", 24)?;
    const NAMES: [&str; 24] = [
        "addr", "part", "fnum_latch", "fnum3_latch", "ch3_mode", "dac", "dac_enable", "lfo_enable", "lfo_rate", "lfo_divider",
        "lfo_counter", "", "eg_divider", "eg_counter", "timer_a_load", "timer_a_count", "timer_b_load", "timer_b_count",
        "timer_b_sub", "timer_ctl", "status", "busy_until", "out_l", "out_r",
    ];
    for (name, value) in NAMES.into_iter().zip(&misc) {
        match name {
            // What the LFO adds to the attenuation, which this emulator computes itself.
            "" => {}
            "part" => to.u32(at(name), (*value != 0.0) as u8 as f64),
            "dac_enable" | "lfo_enable" => to.bool(at(name), *value),
            "busy_until" => to.i64(at(name), *value),
            _ => to.i32(at(name), *value),
        }
    }
    to.bool(at("csm_key"), misc.get(24).copied().unwrap_or(0.0));
    Ok(())
}

fn eeprom(from: Old, to: &mut Parts) -> Got<()> {
    let at = |name: &str| format!("machine/eeprom/{name}");
    const PHASES: [&str; 7] = ["standby", "address", "addressAck", "write", "writeAck", "read", "readAck"];
    let phase = from.get("phase", |value| PHASES.iter().position(|p| value.text() == Some(p)))?;
    to.u8(at("phase"), phase as f64);
    for (name, old) in [("clock", "clockLine"), ("data", "dataLine"), ("reading", "readOp"), ("out", "sdaOut"), ("wanted", "masterAck")] {
        to.bool(at(name), from.n(old)?);
    }
    for (name, old) in [("address", "wordAddr"), ("shifter", "shifter"), ("bits_done", "bitsDone"), ("written", "pageMask")] {
        to.u8(at(name), from.n(old)?);
    }
    to.put(at("waiting"), Kind::U8, from.all("pageLatch")?.iter().map(|v| *v as u8).collect());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::play::tests::cartridge;
    use mdengine::cartridge::Region;
    use mdengine::genesis::Settings;
    use mdengine::renderer::Renderer;
    use shared::touch::Playing;

    /// A list of `count` numbers from `first` on.
    fn from(first: usize, count: usize) -> String {
        format!("[{}]", (first..first + count).map(|n| n.to_string()).collect::<Vec<_>>().join(","))
    }

    /// A state of `cartridge` as the version before wrote it, or with the VDP state of the oldest ones.
    fn old(oldest: bool) -> Vec<u8> {
        let mut body = Vec::new();
        let mut bytes = |count: usize, value: u8| {
            let at = body.len();
            body.resize(at + count, value);
            format!(r#"{{"$kind":"u8","$at":{at},"$count":{count}}}"#)
        };
        let numbers = |names: &str| names.split(' ').map(|name| format!(r#","{name}":1"#)).collect::<String>();
        let lists = |names: &str, count: usize| names.split(' ').map(|name| format!(r#","{name}":{}"#, from(1, count))).collect::<String>();
        let cpu = format!(
            r#"{{"r":{},"pc":512,"opcodePc":512,"opcode":24830,"sr":9984{}}}"#,
            from(70, 16),
            numbers("otherSp irqLevel cycles instructions stopped irqInhibit")
        );
        let vdp = format!(r#""reg":{},"vram":{},"status":128,"line":5,"pictureLines":224{}"#, bytes(32, 4), bytes(65536, 8), lists("cram vsram", 64));
        let vdp = match oldest {
            true => format!("{{{vdp}}}"),
            false => format!(
                r#"{{"cleanRoomVdp":1,{vdp},"sat":{},"fifoDrain":[]{}{}}}"#,
                bytes(1024, 9),
                lists("fifoRing", 4),
                numbers(
                    "code addr readBuffer hvLatched busDmaTarget busDmaHigh busDmaLow fifoIdx hintCounter busDmaRemaining lineStartMclk \
                     busDmaEnd internalDmaBytes internalDmaEndMclk pending vintPending hintPending dmaFillArmed busDmaActive \
                     internalDmaIsCopy prevLineLastXNonZero pal"
                )
            ),
        };
        let z80 = format!(r#"{{"regs":{}{}}}"#, from(1, 16), numbers("ix iy sp pc i im r iff1 iff2 halted eiDelay irqLine nmiPending cycles"));
        let psg = format!(r#"{{"period":[11,12,13]{}{}}}"#, lists("atten counter high", 4), numbers("lfsr noiseCtl latch"));
        let op = lists("dt mul tl ks ar dr sr sl rr phase inc env ksv state am keyed keyReg ssgInv ssgHeld", 24);
        let ch = lists("fnum block alg fb ams fms fb0 fb1 panL panR", 6) + &lists("fnum3 block3", 3);
        let ym = format!(r#"{{"op":{{{}}},"ch":{{{}}}{}}}"#, &op[1..], &ch[1..], lists("ssg misc", 24).replace(",13,", ",2,"));
        let sound = format!(
            r#"{{"z80":{z80},"psg":{psg},"ym":{ym}{}{}}}"#,
            lists("timing", 14),
            numbers("bank resetReleased busRequested dmaWait")
        );
        let head = format!(
            r#"{{"machine":{{"cpu":{cpu},"vdp":{vdp},"sound":{sound},"zram":{},"ram":{},"io":{},"pads":[[2,64,1,0,0,0]]{}}}}}"#,
            bytes(8192, 5),
            bytes(65536, 6),
            bytes(16, 7),
            numbers("frameStartMclk clockAdjust busNow frame")
        );
        [b"SFRS", &2u32.to_le_bytes()[..], &(head.len() as u32).to_le_bytes(), head.as_bytes(), &body].concat()
    }

    #[test]
    fn old_states_load() {
        let rom = cartridge();
        for oldest in [false, true] {
            let setup = Settings { region: Region::Overseas, six_button: false, ..Default::default() };
            let mut console = Genesis::new(rom.clone(), setup, Playing::plain(Box::new(Renderer::new())));
            assert_eq!(begin(&mut console, &old(oldest), &rom, None, &[]), Ok(()));
            let state = console.save_state();
            let part = |name: &str| mdstate::parts(&state).find(|part| part.name == name.as_bytes()).unwrap().values.to_vec();
            let words = |name: &str| part(name).chunks(4).map(|n| i32::from_le_bytes(n.try_into().unwrap())).collect::<Vec<_>>();
            assert_eq!(words("machine/cpu/r"), (70..86).collect::<Vec<_>>());
            assert_eq!(words("machine/cpu/pc"), [512]);
            assert_eq!(part("machine/ram"), [6; 65536]);
            assert_eq!(part("machine/vdp/vram"), [8; 65536]);
            let sprites = part("machine/vdp/sat");
            assert_eq!((sprites[511], sprites[1023]), if oldest { (8, 0) } else { (9, 9) });
            assert_eq!(words("machine/sound/psg/period"), [11, 12, 13]);
            assert_eq!(words("machine/sound/ym/ch/5/op/3/tl"), [24]);
        }
    }
}
