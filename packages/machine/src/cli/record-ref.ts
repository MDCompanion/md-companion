// Records the BizHawk reference for a button script: work RAM and CPU registers after every
// frame from power-on, plus video memory after the last frame.
//
//   node tools/dev/bh.ts start
//   node packages/machine/src/cli/record-ref.ts <name> [--frames N] [--hash]
//   node tools/dev/bh.ts stop
//
// Reads  local/runtime/<name>.script.json  (optional when --frames is given: no input then)
// Writes local/runtime/<name>.ref.bin      64 KB per frame, concatenated
//        local/runtime/<name>.ref.regs     one line per frame: frame pc sr d0-d7 a0-a7
//        local/runtime/<name>.ref.ram      work RAM after the last frame
//        local/runtime/<name>.ref.vram     video memory after the last frame
// With --zram, <name>.ref.zram holds the Z80's 8 KB of RAM after every frame, concatenated,
// and <name>.ref.zregs one line per frame: pc sp af bc de hl ix iy.
// With --hash (long runs), <name>.ref.hashes replaces <name>.ref.bin: one SHA-256 of work RAM per frame.
//
// The dev harness must already be running. Everything written is game data and stays in local/.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { namesPerFrame } from "../script.ts";
import type { InputScript } from "../script.ts";

const ROOT = resolve(import.meta.dirname, "../../../..");
const name = process.argv[2];
if (!name || name.startsWith("--")) {
  console.log("usage: record-ref.ts <name> [--frames N] [--trace-from F --trace-count N]");
  process.exit(2);
}
const argOf = (key: string) => {
  const i = process.argv.indexOf(`--${key}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const dir = resolve(ROOT, "local/runtime");
mkdirSync(dir, { recursive: true });
const scriptFile = resolve(dir, `${name}.script.json`);
const script: InputScript = existsSync(scriptFile)
  ? JSON.parse(readFileSync(scriptFile, "utf8"))
  : { frames: Number(argOf("frames") ?? 600), events: [] };
if (argOf("frames")) script.frames = Number(argOf("frames"));

const names = namesPerFrame(script);
const inputs = names
  .map((n, f) => (n ? `[${f}]="${n}"` : ""))
  .filter(Boolean)
  .join(",");
const base = `${dir.replaceAll("\\", "/")}/${name}`;
const traceFrom = argOf("trace-from");
const traceCount = Number(argOf("trace-count") ?? 200000);

// With --trace-from, also log the registers before every instruction from that frame on.
const traceLua =
  traceFrom === undefined
    ? ""
    : `
local trace = assert(io.open("${base}.ref.trace", "w"))
local trace_left = ${traceCount}
local tracing = false
local function on_exec()
  if not tracing or trace_left <= 0 then return end
  trace_left = trace_left - 1
  trace:write(regline(), "\\n")
end
event.onmemoryexecuteany(on_exec, "sfc_reftrace", "M68K BUS")
`;

const hashOnly = process.argv.includes("--hash");
// --from-state <fixture>: start from a BizHawk saved state (fixtures/states) instead of power-on,
// one frame after loading it.
const fromState = argOf("from-state");
// --shots 900,965: also save BizHawk's picture of those frames to local/shots/<name>_ref_<frame>.png
const shotFrames = (argOf("shots") ?? "").split(",").filter(Boolean).map(Number);
const shotBase = `${resolve(ROOT, "local/shots").replaceAll("\\", "/")}/${name}_ref_`;
const shotLua = shotFrames.length ? `if shots[f] then client.screenshot("${shotBase}" .. f .. ".png") end` : "";
const zram = process.argv.includes("--zram");
const frameWrite = hashOnly
  ? `out:write(memory.hash_region(0, 0x10000, "68K RAM"), "\\n")`
  : `out:write(memory.read_bytes_as_binary_string(0, 0x10000, "68K RAM"))`;

const lua = `
local out = assert(io.open("${base}.ref.${hashOnly ? "hashes" : "bin"}", "${hashOnly ? "w" : "wb"}"))
local regs = assert(io.open("${base}.ref.regs", "w"))
${
  zram
    ? `local zout = assert(io.open("${base}.ref.zram", "wb"))
local zregs = assert(io.open("${base}.ref.zregs", "w"))
local znames = {"pc","sp","af","bc","de","hl","ix","iy"}
function zline()
  local r = emu.getregisters()
  local t = {}
  for i = 1, 8 do t[i] = string.format("%04X", r["Z80 " .. znames[i]]) end
  return table.concat(t, " ")
end`
    : ""
}
local names = {"D0","D1","D2","D3","D4","D5","D6","D7","A0","A1","A2","A3","A4","A5","A6","A7"}
function regline()
  local r = emu.getregisters()
  local t = { string.format("%06X %04X", r["M68K PC"], r["M68K SR"]) }
  for i = 1, 16 do t[#t + 1] = string.format("%08X", r["M68K " .. names[i]]) end
  return table.concat(t, " ")
end
local inputs = {${inputs}}
local shots = {${shotFrames.map((f) => `[${f}]=true`).join(",")}}
${
  fromState
    ? `load_state("${fromState}") emu.frameadvance()`
    : `client.reboot_core()
-- A restart of the core keeps the cartridge's save memory from the run before: blank it, so
-- that every recording starts from the same cartridge as our machine (every byte $FF).
if pcall(memory.getmemorydomainsize, "SRAM") then
  for i = 0, memory.getmemorydomainsize("SRAM") - 1 do memory.write_u8(i, 0xFF, "SRAM") end
end
log("frame count after power-on:", emu.framecount())`
}
${traceLua}
regs:write("frame pc sr d0 d1 d2 d3 d4 d5 d6 d7 a0 a1 a2 a3 a4 a5 a6 a7\\n")
for f = 0, ${script.frames - 1} do
  local b = inputs[f]
  if b then
    local t = {}
    for n in string.gmatch(b, "[^+]+") do t[n] = true end
    joypad.set(t, 1)
  end
  ${traceFrom === undefined ? "" : `tracing = f >= ${traceFrom} if tracing and trace_left > 0 then trace:write("F ", f, "\\n") end`}
  emu.frameadvance()
  ${frameWrite}
  ${zram ? `zout:write(memory.read_bytes_as_binary_string(0, 0x2000, "Z80 RAM")) zregs:write(zline(), "\\n")` : ""}
  ${shotLua}
  regs:write(f, " ", regline(), "\\n")
end
out:close()
regs:close()
${zram ? "zout:close() zregs:close()" : ""}
${traceFrom === undefined ? "" : `event.unregisterbyname("sfc_reftrace") trace:close()`}
local last = assert(io.open("${base}.ref.ram", "wb"))
last:write(memory.read_bytes_as_binary_string(0, 0x10000, "68K RAM"))
last:close()
local v = assert(io.open("${base}.ref.vram", "wb"))
v:write(memory.read_bytes_as_binary_string(0, 0x10000, "VRAM"))
v:close()
log("recorded frames:", ${script.frames})
`;

const luaFile = resolve(dir, `${name}.record.lua`);
writeFileSync(luaFile, lua);
const timeout = String(Math.max(120, Math.ceil(script.frames / 20) + (traceFrom === undefined ? 0 : 600)));
const result = spawnSync(process.execPath, [resolve(ROOT, "tools/dev/bh.ts"), "run", luaFile, "--timeout", timeout], { stdio: "inherit" });
process.exit(result.status ?? 1);
