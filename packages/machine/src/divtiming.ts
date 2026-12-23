// Motorola MC68000 DIVU.W and DIVS.W register-operand execution cycle counts. Pure.
//
// Derived from the Yacht.txt ("Yet Another Cycle Hunting Table") DIVU and DIVS microcycle
// flowcharts and notes, together with the Motorola M68000 User's Manual timing tables
// (register-direct <ea> = Dn; callers add effective-address calculation cycles for memory
// operands). Each microcycle (`n`, `n-`) is 2 clock cycles; a program prefetch (`np`) is 4.
//
// DIVU.W (Yacht.txt: `nn n [seq.] n nn np`):
// - Divide by zero: 38 cycles (M68000UM / Yacht.txt Exceptions table).
// - Early overflow ((dividend >>> 16) >= divisor): 10 cycles (`n nn np`).
// - Normal division: 6 entry cycles (`nn n`) + 15 iterative shift-and-subtract blocks +
//   10 exit cycles (`n nn np`). On each of the 15 iterations:
//   - If bit 31 shifted out of the dividend was 1 (`pMSB = 1`), the 17-bit upper dividend
//     is guaranteed >= divisor, so subtraction succeeds without a borrow test: `nn` (4).
//   - Otherwise (`pMSB = 0`), a trial subtraction tests for borrow (`n-`):
//     - Non-negative result (no borrow, keep): `nnn-` (6).
//     - Negative result (borrow, discard/restore): `nnn-n` (8).
//   Range: 76 best case to 136 worst case (M68000UM lists 140 maximum).
//
// DIVS.W (Yacht.txt: `nn nnn (n)n [seq.] nnn-nnn n(n(n))np`):
// - Divide by zero: 38 cycles.
// - Setup (`nn nnn (n)n`): 12 cycles for dividend >= 0, 14 cycles for dividend < 0.
// - Early absolute overflow ((|dividend| >>> 16) >= |divisor|): +4 cycles (`np`), giving
//   16 cycles (dividend >= 0) or 18 cycles (dividend < 0).
// - Normal division: 15 iterative blocks over bits 15..1 of the unsigned quotient
//   trunc(|dividend| / |divisor|), taking `nn-n` (6) when the bit is 1 and `nnn-n` (8)
//   when the bit is 0, followed by `nnn-nnn` (12) and sign adjustment + prefetch:
//   - divisor < 0: `n n np` (8)
//   - divisor >= 0 and dividend >= 0: `n np` (6)
//   - divisor >= 0 and dividend < 0: `n n n np` (10)
//   Range: 120 (or 122 without signed overflow) best case to 156 worst case (M68000UM: 158).

const DIVIDE_BY_ZERO_CYCLES = 38;

/** Clock cycles for MC68000 `DIVU.W Dn, Dm` (register operand, excluding EA cost). */
export function divuCycles(dividend: number, divisor: number): number {
  let rem = dividend >>> 0;
  const div = divisor & 0xffff;
  if (div === 0) return DIVIDE_BY_ZERO_CYCLES;
  if (rem >>> 16 >= div) return 10;

  const alignedDiv = (div << 16) >>> 0;
  // Entry (`nn n` = 6) + final exit pass (`n nn np` = 10).
  let cycles = 16;

  for (let i = 0; i < 15; i++) {
    const shiftedOut = (rem & 0x80000000) !== 0;
    rem = (rem << 1) >>> 0;
    if (shiftedOut) {
      rem = (rem - alignedDiv) >>> 0;
      cycles += 4;
    } else if (rem >= alignedDiv) {
      rem = (rem - alignedDiv) >>> 0;
      cycles += 6;
    } else {
      cycles += 8;
    }
  }

  return cycles;
}

/** Clock cycles for MC68000 `DIVS.W Dn, Dm` (register operand, excluding EA cost). */
export function divsCycles(dividend: number, divisor: number): number {
  const sDividend = dividend | 0;
  const sDivisor = (divisor << 16) >> 16;
  if (sDivisor === 0) return DIVIDE_BY_ZERO_CYCLES;

  const negDividend = sDividend < 0;
  const negDivisor = sDivisor < 0;

  // Initial setup (`nn nnn (n)n`): 12 cycles for non-negative dividend, 14 for negative.
  let cycles = negDividend ? 14 : 12;

  // Compute exact positive magnitudes in JS numbers (handles -0x80000000 and -0x8000).
  const absDividend = negDividend ? -sDividend : sDividend;
  const absDivisor = negDivisor ? -sDivisor : sDivisor;

  // Early absolute overflow check (`np` = 4 cycles -> 16 or 18 total).
  if (Math.floor(absDividend / 0x10000) >= absDivisor) {
    return cycles + 4;
  }

  // 15 iterative blocks over quotient bits 15..1 (`nn-n` = 6 for 1, `nnn-n` = 8 for 0).
  let quot = Math.trunc(absDividend / absDivisor) & 0xffff;
  for (let i = 0; i < 15; i++) {
    cycles += (quot & 0x8000) !== 0 ? 6 : 8;
    quot = (quot << 1) & 0xffff;
  }

  // Post-loop exit (`nnn-nnn` = 12) + sign correction & prefetch (`n(n(n))np`).
  cycles += 12;
  if (negDivisor) {
    cycles += 8;
  } else if (negDividend) {
    cycles += 10;
  } else {
    cycles += 6;
  }

  return cycles;
}
