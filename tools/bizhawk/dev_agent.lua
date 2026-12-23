-- DEV TOOLING ONLY. Never ship this, never load it from the companion UI.
--
-- This script drives the emulator: it presses buttons, loads
-- savestates and traces memory writes. It exists so RAM-mapping experiments can be scripted
-- and repeated. It never writes to game memory.
--
-- It executes Lua snippets dropped into cmd.lua in this run's folder (SFC_IPC, made by
-- tools/dev/bh.ts for each start) and writes the snippet's log() output to result.txt there,
-- with the snippet's run number (its first line, "-- run N"), so bh.ts never takes an older
-- snippet's answer for its own. Emulation is paused between snippets, so every experiment
-- advances an exact number of frames.

local ROOT = os.getenv("SFC_ROOT")
if not ROOT then error("SFC_ROOT is not set; start this through tools/dev/bh.ts") end
local IPC = os.getenv("SFC_IPC")
if not IPC then error("SFC_IPC is not set; start this through tools/dev/bh.ts") end
local RAM, BUS = "68K RAM", "M68K BUS"

local buf = {}
function log(...)
	local t = { ... }
	for i = 1, #t do t[i] = tostring(t[i]) end
	buf[#buf + 1] = table.concat(t, " ")
end

function wait(n) for _ = 1, (n or 1) do emu.frameadvance() end end

-- press("A"), press("Down", 2, 10), press("A+Start"): hold for `hold` frames, then idle `after` frames.
function press(buttons, hold, after)
	local t = {}
	for b in string.gmatch(buttons, "[^+ ]+") do t[b] = true end
	for _ = 1, (hold or 3) do joypad.set(t, 1) emu.frameadvance() end
	wait(after or 12)
end

-- seq("Down Down A", after): presses each in turn.
function seq(list, after) for b in string.gmatch(list, "%S+") do press(b, 3, after or 12) end end

function shot(name) client.screenshot(ROOT .. "\\local\\shots\\" .. name .. ".png") end

function dump(name)
	local f = assert(io.open(ROOT .. "\\local\\dumps\\" .. name .. ".ram", "wb"))
	f:write(memory.read_bytes_as_binary_string(0, 0x10000, RAM))
	f:close()
end

function dumpdomain(name, domain)
	local f = assert(io.open(ROOT .. "\\local\\dumps\\" .. name, "wb"))
	f:write(memory.read_bytes_as_binary_string(0, memory.getmemorydomainsize(domain), domain))
	f:close()
end

function save(name) savestate.save(ROOT .. "\\fixtures\\states\\" .. name .. ".State", true) end
function load_state(name) savestate.load(ROOT .. "\\fixtures\\states\\" .. name .. ".State", true) end

function r8(a) return memory.read_u8(a & 0xFFFF, RAM) end
function r16(a) return memory.read_u16_be(a & 0xFFFF, RAM) end
function r32(a) return memory.read_u32_be(a & 0xFFFF, RAM) end

function dis(pc, count)
	for _ = 1, (count or 8) do
		local d = emu.disassemble(pc, BUS)
		log(string.format("$%06X  %s", pc, d.disasm))
		pc = pc + d.length
	end
end

-- Write tracing: who writes which RAM address. Slow (about 10 fps) while active.
local writers, trace_on = nil, false
function trace_start()
	writers = {}
	trace_on = true
	event.on_bus_write(function(addr, val)
		if addr >= 0xE00000 then
			addr = 0xFF0000 | (addr & 0xFFFF)
			local pc = emu.getregister("M68K PC")
			local w = writers[addr]
			if not w then w = {} writers[addr] = w end
			local e = w[pc]
			if e then e[1] = e[1] + 1 e[2] = val else w[pc] = { 1, val } end
		end
	end, nil, "sfc_trace", BUS)
end

-- Writes local/analysis/trace_<name>.csv with columns addr,pc,count,last_value (hex).
function trace_stop(name)
	if not trace_on then return 0 end
	event.unregisterbyname("sfc_trace")
	trace_on = false
	local f = assert(io.open(ROOT .. "\\local\\analysis\\trace_" .. name .. ".csv", "w"))
	local n = 0
	for addr, w in pairs(writers) do
		for pc, e in pairs(w) do
			f:write(string.format("%06X,%06X,%d,%X\n", addr, pc, e[1], e[2]))
			n = n + 1
		end
	end
	f:close()
	writers = nil
	return n
end

-- Watch one address: returns a table that collects {frame, pc, value} for each write.
function watch(addr)
	local hits = {}
	event.on_bus_write(function(a, val)
		hits[#hits + 1] = { emu.framecount(), emu.getregister("M68K PC"), val }
	end, addr, "sfc_watch_" .. addr, BUS)
	return hits
end
function unwatch(addr) event.unregisterbyname("sfc_watch_" .. addr) end

local function read_file(path)
	local f = io.open(path, "rb")
	if not f then return nil end
	local s = f:read("a")
	f:close()
	return s
end

local function write_result(text)
	local f = assert(io.open(IPC .. "result.tmp", "wb"))
	f:write(text)
	f:close()
	os.remove(IPC .. "result.txt")
	os.rename(IPC .. "result.tmp", IPC .. "result.txt")
end

pcall(client.SetSoundOn, false)
pcall(emu.limitframerate, false)
client.pause()
write_result("READY\n" .. client.getversion() .. "\n")
os.rename(IPC .. "result.txt", IPC .. "ready.txt")

while true do
	local code = read_file(IPC .. "cmd.lua")
	if code then
		os.remove(IPC .. "cmd.lua")
		buf = {}
		local chunk, err = load(code, "cmd", "t", _ENV)
		local status = "OK"
		if not chunk then
			status = "ERR"
			log("compile error: " .. tostring(err))
		else
			client.unpause()
			local ok, e = pcall(chunk)
			client.pause()
			if not ok then status = "ERR" log("runtime error: " .. tostring(e)) end
		end
		local run = code:match("^%-%- run (%d+)") or "?"
		write_result(status .. "\nframe=" .. emu.framecount() .. "\nrun=" .. run .. "\n" .. table.concat(buf, "\n") .. "\n")
	end
	emu.yield()
end
