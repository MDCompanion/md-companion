// Sega Mega Drive / Genesis bus and MC68000 timing rules. Pure.
//
// From public hardware manuals, datasheets and hardware-measured notes: `M68000UM` is Motorola's
// M68000 User's Manual, 9th edition; `Yacht.txt` Jorge Cwik and Laurent Vogel's 68000 cycle table;
// `Z80UM` Zilog's Z80 CPU User Manual (UM0080); "Kabuto" Kabuto's Mega Drive hardware notes
// (plutiedev.com/mirror/kabuto-hardware-notes); "MegaDrive Wiki" is md.railgun.works. SpritesMind's
// forum (gendev.spritesmind.net) has the interrupt and status timings. A § with a number means the
// section of that number below; "no public source" marks a choice made here.

/** Master clocks per MC68000 clock (`VCLK`). */
export const MCLK_PER_68K = 7;

/** Master clocks per Z80 T-state. */
export const MCLK_PER_Z80 = 15;

/** Master clocks per video scanline. */
export const MCLK_PER_LINE = 3420;

// ---------------------------------------------------------------------------
// Section 1: Interrupt Acknowledge
// ---------------------------------------------------------------------------

/** Base MC68000 interrupt exception duration in 68000 clocks (zero-wait `/DTACK`). */
export const INT_ACK_BASE_68K = 44;

/** Base MC68000 interrupt exception duration in master clocks (`44 * 7`). */
export const INT_ACK_BASE_MCLK = INT_ACK_BASE_68K * MCLK_PER_68K;

/** MC68000 free-running E-clock period in 68000 clocks (6 low, 4 high). */
export const E_CLOCK_PERIOD_68K = 10;

/** Minimum extra wait-state 68000 clocks for a synchronous `/VPA` autovector cycle (10 - 4). */
export const VPA_MIN_WAIT_68K = 6;

/** Maximum extra wait-state 68000 clocks for a synchronous `/VPA` autovector cycle (19 - 4). */
export const VPA_MAX_WAIT_68K = 15;

/** Best-case Mega Drive autovectored interrupt acknowledge in master clocks (`50 * 7`). */
export const INT_ACK_MIN_MCLK = (INT_ACK_BASE_68K + VPA_MIN_WAIT_68K) * MCLK_PER_68K;

/** Worst-case Mega Drive autovectored interrupt acknowledge in master clocks (`59 * 7`). */
export const INT_ACK_MAX_MCLK = (INT_ACK_BASE_68K + VPA_MAX_WAIT_68K) * MCLK_PER_68K;

/**
 * Master clocks required for the MC68000 to take an autovectored Mega Drive interrupt
 * (VDP Level 4 H-Int or Level 6 V-Int) via `/VPA`, as a function of the 68000 clock count
 * (or its remainder mod 10) at the start (`S0`) of the IACK bus cycle.
 *
 * Phase definition from `M68000UM` Appendix B (Figures B-2 Best Case and B-3 Worst Case):
 * `phase = cpuClocks68k mod 10`, where `0` is the falling edge of the E clock (E low for
 * `0..5`, E high for `6..9`). At `phase = 0` the `/VPA` cycle finishes in 10 clocks (+6
 * wait states, `350 MCLK`); at `phase = 1` it misses setup and waits 19 clocks (+15 wait
 * states, `413 MCLK`); for `phase = 2..9` wait states decrease by 1 per clock toward the
 * next E falling edge (`406..357 MCLK`).
 *
 * Source: `M68000UM` Table 8-14 & Appendix B.
 */
export function interruptAckClocks(eClockPhase = 0): number {
  const phase = ((Math.trunc(eClockPhase) % E_CLOCK_PERIOD_68K) + E_CLOCK_PERIOD_68K) % E_CLOCK_PERIOD_68K;
  const extraWait = VPA_MIN_WAIT_68K + ((E_CLOCK_PERIOD_68K - phase) % E_CLOCK_PERIOD_68K);
  return (INT_ACK_BASE_68K + extraWait) * MCLK_PER_68K;
}

// ---------------------------------------------------------------------------
// Section 2: Interrupt Enabled by a Write
// ---------------------------------------------------------------------------

export type InterruptEnableKind = "vdp-register" | "status-register";

/**
 * Number of complete instructions that execute after unmasking an already-pending VDP
 * interrupt before the 68000 enters the interrupt handler:
 * - `"vdp-register"` (enabling `IE0` / `IE1`): `1` instruction.
 * - `"status-register"` (`MOVE to SR` / `ANDI to SR` lowering IPL mask): `0` instructions.
 */
export function interruptDelayAfterEnable(kind: InterruptEnableKind): number {
  return kind === "vdp-register" ? 1 : 0;
}

// ---------------------------------------------------------------------------
// Section 3: Power-On and Reset
// ---------------------------------------------------------------------------

/** MC68000 internal reset sequence duration in 68000 clocks (`40(6/0)`). */
export const RESET_SEQUENCE_68K = 40;

/** MC68000 internal reset sequence duration in master clocks (`40 * 7 = 280`). */
export const RESET_SEQUENCE_MCLK = RESET_SEQUENCE_68K * MCLK_PER_68K;

/**
 * Frame-relative master clock (from the first blanking line, 3,420 MCLK/line) at which
 * the 68000 starts executing after power-on.
 *
 * Note: Exact analog RC power-on phase within the video frame has no public source; this
 * defaults to frame start `0` plus `RESET_SEQUENCE_MCLK` (`280`).
 */
export const POWER_ON_MCLK = RESET_SEQUENCE_MCLK;

/**
 * Frame-relative master clock at which the 68000 starts executing after a reset.
 *
 * Note: Manual reset is asynchronous to the video frame; this defaults to
 * frame start `0` plus `RESET_SEQUENCE_MCLK` (`280`).
 */
export const RESET_MCLK = RESET_SEQUENCE_MCLK;

// ---------------------------------------------------------------------------
// Section 4: DRAM Refresh
// ---------------------------------------------------------------------------

/** Periodic bus refresh interval in 68000 clocks (Kabuto's 2-of-128 measurement). */
export const REFRESH_PERIOD_68K = 128;

/** Periodic bus refresh interval in master clocks (`128 * 7 = 896`). */
export const REFRESH_PERIOD_MCLK = REFRESH_PERIOD_68K * MCLK_PER_68K;

/** Bus stall per refresh tick in 68000 clocks. */
export const REFRESH_STALL_68K = 2;

/** Bus stall per refresh tick in master clocks (`2 * 7 = 14`). */
export const REFRESH_STALL_MCLK = REFRESH_STALL_68K * MCLK_PER_68K;

/**
 * Master clocks of periodic DRAM/bus refresh stall incurred across `[mclkFrom, mclkTo)`.
 *
 * Uses Kabuto's measured 2-of-128 68000-clock bus-wide slowdown (`14 MCLK` per `896 MCLK`;
 * MegaDrive Wiki lists 1 clock per 128 for Main RAM alone; no public source reconciles the two).
 *
 * The machine passes `onBus = false` for an instruction that writes a VDP port, where the
 * 2-cycle slowdown does not occur (Kabuto). It charges internal cycles (multiply, divide,
 * shifts, MOVEM) as bus time: a choice, with no public hardware source either way.
 */
export function refreshStall(mclkFrom: number, mclkTo: number, onBus: boolean): number {
  if (!onBus || mclkTo <= mclkFrom) return 0;
  const ticks = Math.floor(mclkTo / REFRESH_PERIOD_MCLK) - Math.floor(mclkFrom / REFRESH_PERIOD_MCLK);
  return ticks > 0 ? ticks * REFRESH_STALL_MCLK : 0;
}

// ---------------------------------------------------------------------------
// Section 5: Read-Before-Write Instructions
// ---------------------------------------------------------------------------

/** Returns true if a 6-bit MC68000 effective-address field targets alterable memory. */
function isMemoryAlterableEa(ea: number): boolean {
  const mode = (ea >> 3) & 7;
  const reg = ea & 7;
  return (mode >= 2 && mode <= 6) || (mode === 7 && (reg === 0 || reg === 1));
}

/**
 * Returns `true` if the 16-bit MC68000 opcode executes a memory read bus cycle on its
 * destination operand before writing it. Covers both MC68000 dummy read-before-write
 * instructions (`CLR`, `Scc`, `MOVE from SR`) and true memory read-modify-write
 * instructions (`NEG`, `NEGX`, `NOT`, `NBCD`, `TAS`, memory shifts/rotates, `BCHG`/`BCLR`/
 * `BSET`, immediate/quick/register-to-memory ALU ops, and `ABCD`/`SBCD`/`ADDX`/`SUBX`
 * predecrement memory forms).
 *
 * Sources: `M68000UM`, `Yacht.txt`.
 */
export function readsBeforeWrite(opcode: number): boolean {
  const op = opcode & 0xffff;
  const top4 = (op >> 12) & 0xf;
  const ea = op & 0x3f;
  const memAlt = isMemoryAlterableEa(ea);
  const size = (op >> 6) & 3;

  switch (top4) {
    case 0x0: {
      if (!memAlt) return false;
      // Dynamic bit manipulation to memory: BCHG (01), BCLR (10), BSET (11); excludes BTST (00).
      if ((op & 0x0100) !== 0) {
        return size !== 0;
      }
      const sub = (op >> 9) & 7;
      // Static bit manipulation to memory: 0000 1000 tt mmm rrr (tt != 00).
      if (sub === 4) {
        return size !== 0;
      }
      // Immediate ALU to memory: ORI (0), ANDI (1), SUBI (2), ADDI (3), EORI (5); excludes CMPI (6).
      return (sub <= 3 || sub === 5) && size !== 3;
    }

    case 0x4: {
      if (!memAlt) return false;
      const hi = op & 0x0f00;
      // NEGX (0x0000), CLR (0x0200), NEG (0x0400), NOT (0x0600) with size B/W/L.
      if ((hi === 0x0000 || hi === 0x0200 || hi === 0x0400 || hi === 0x0600) && size !== 3) {
        return true;
      }
      // MOVE SR, <ea> (0x40C0..0x40FF).
      if ((op & 0x0fc0) === 0x00c0) return true;
      // NBCD <ea> (0x4800..0x483F).
      if ((op & 0x0fc0) === 0x0800) return true;
      // TAS <ea> (0x4AC0..0x4AFF); ILLEGAL (0x4AFC) already excluded by memAlt.
      if ((op & 0x0fc0) === 0x0ac0) return true;
      return false;
    }

    case 0x5:
      // ADDQ / SUBQ <ea> (size != 3) and Scc <ea> (size == 3; DBcc has mode 1 so !memAlt).
      return memAlt;

    case 0x8:
      // SBCD -(Ay), -(Ax)
      if ((op & 0x01f8) === 0x0108) return true;
      // OR Dn, <ea> (size B/W/L, direction = to <ea>)
      return (op & 0x0100) !== 0 && size !== 3 && memAlt;

    case 0x9:
      // SUBX -(Ay), -(Ax)
      if ((op & 0x0138) === 0x0108 && size !== 3) return true;
      // SUB Dn, <ea>
      return (op & 0x0100) !== 0 && size !== 3 && memAlt;

    case 0xb:
      // EOR Dn, <ea> (CMPM has mode 1 so !memAlt; CMPA has size 3)
      return (op & 0x0100) !== 0 && size !== 3 && memAlt;

    case 0xc:
      // ABCD -(Ay), -(Ax)
      if ((op & 0x01f8) === 0x0108) return true;
      // AND Dn, <ea> (EXG has mode 0/1 so !memAlt)
      return (op & 0x0100) !== 0 && size !== 3 && memAlt;

    case 0xd:
      // ADDX -(Ay), -(Ax)
      if ((op & 0x0138) === 0x0108 && size !== 3) return true;
      // ADD Dn, <ea>
      return (op & 0x0100) !== 0 && size !== 3 && memAlt;

    case 0xe:
      // Single-bit memory shifts/rotates: 1110 0tt d 11 mmm rrr
      return (op & 0x08c0) === 0x00c0 && memAlt;

    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
// Section 6: Z80 Bus Request and Reset
// ---------------------------------------------------------------------------

/**
 * Worst-case Z80 bus request grant latency in master clocks: 1 Z80 machine cycle
 * (up to 6 T-states × 15 MCLK/T-state = 90 MCLK; `Z80UM`).
 */
export const BUSREQ_GRANT_MCLK = 6 * MCLK_PER_Z80;

/** Z80 bus arbitration control state as driven via `$A11100` and `$A11200`. */
export interface Z80BusState {
  /** `true` when 68000 has written `$0100` to `$A11100` (Z80 `/BUSREQ` asserted). */
  requested: boolean;
  /** `true` when 68000 has written `$0000` to `$A11200` (Z80 `/RESET` asserted). */
  reset: boolean;
  /** `true` when Z80 has acknowledged the bus request (`/BUSACK` active). */
  granted: boolean;
}

/**
 * Returns `true` when the 68000 currently owns the Z80 bus (bus requested, Z80 not held
 * in reset, and `/BUSACK` granted).
 */
export function z80BusGranted(state: Z80BusState): boolean {
  return state.requested && !state.reset && state.granted;
}

/**
 * 16-bit value returned by a 68000 word read of `$A11100`: bit 8 is `0` when the 68000
 * owns the Z80 bus and `1` otherwise; all other bits reflect `openBus` (prefetched word).
 */
export function readZ80BusReqWord(state: Z80BusState, openBus = 0): number {
  const drivenBit = z80BusGranted(state) ? 0x0000 : 0x0100;
  return (openBus & 0xffff & ~0x0100) | drivenBit;
}

/**
 * 8-bit value returned by a 68000 byte read of `$A11100` (even address): bit 0 is `0`
 * when the 68000 owns the Z80 bus and `1` otherwise; bits 7..1 reflect `openBus`.
 */
export function readZ80BusReqByte(state: Z80BusState, openBus = 0): number {
  const drivenBit = z80BusGranted(state) ? 0x00 : 0x01;
  return (openBus & 0xff & ~0x01) | drivenBit;
}

// ---------------------------------------------------------------------------
// Section 7: VDP Status Read Cost
// ---------------------------------------------------------------------------

/** Duration of the trailing MC68000 instruction prefetch (`np`, 4 clocks = 28 MCLK). */
export const PREFETCH_MCLK = 4 * MCLK_PER_68K;

/**
 * Master clocks into a status-reading instruction of total length `instructionMclk` at
 * which the 68000's read bus cycle completes and latches the live VDP status register
 * (4 68000 clocks = 28 MCLK before the end of the instruction, immediately before the
 * trailing `np` prefetch).
 *
 * Sources: `M68000UM` section 5.1.1, `Yacht.txt`.
 */
export function statusReadOffset(instructionMclk: number): number {
  return Math.max(0, instructionMclk - PREFETCH_MCLK);
}
