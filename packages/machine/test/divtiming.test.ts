// MC68000 DIVU/DIVS cycle timing checks against recorded test data and Yacht.txt bounds.

import { test } from "node:test";
import assert from "node:assert/strict";
import { divsCycles, divuCycles } from "../src/divtiming.ts";

test("matches the four recorded assertions in m68k.test.ts", () => {
  assert.equal(divuCycles(0x00020000, 1), 10);
  assert.ok(divuCycles(100, 7) >= 76 && divuCycles(100, 7) <= 140);
  assert.ok(divsCycles(-100, 7) >= 120 && divsCycles(-100, 7) <= 158);
  assert.equal(divsCycles(0x7fffffff, 1), 16);
});

test("DIVU bounds, overflow, best/worst cases, and divide-by-zero from Yacht.txt", () => {
  // Early overflow: (dividend >>> 16) >= divisor always takes 10 cycles.
  assert.equal(divuCycles(0x00010000, 1), 10);
  assert.equal(divuCycles(0xffff0000, 0xffff), 10);
  assert.equal(divuCycles(0xffffffff, 0xffff), 10);

  // Best case: all 15 loop iterations have pMSB = 1 -> 6 + 15*4 + 10 = 76 cycles.
  assert.equal(divuCycles(0xfffeffff, 0xffff), 76);

  // Worst case: all 15 loop iterations have pMSB = 0 and borrow -> 6 + 15*8 + 10 = 136 cycles.
  assert.equal(divuCycles(0, 1), 136);
  assert.equal(divuCycles(0, 0xffff), 136);

  // All 15 loop iterations have pMSB = 0 and no borrow -> 6 + 15*6 + 10 = 106 cycles.
  assert.equal(divuCycles(0x0000ffff, 1), 106);

  // Specific traced case: 100 / 7 -> 12 borrows (8) + 3 non-borrows (6) + 16 = 130.
  assert.equal(divuCycles(100, 7), 130);

  // Divide by zero uses the M68000UM exception timing (38 cycles).
  assert.equal(divuCycles(100, 0), 38);
});

test("DIVS bounds, sign combinations, early overflow, and edge values from Yacht.txt", () => {
  // Early absolute overflow: 16 cycles for non-negative dividend, 18 for negative.
  assert.equal(divsCycles(0x7fffffff, 1), 16);
  assert.equal(divsCycles(0x00010000, 1), 16);
  assert.equal(divsCycles(-0x00010000, 1), 18);
  assert.equal(divsCycles(-0x7fffffff, 1), 18);
  assert.equal(divsCycles(-0x80000000, -0x8000), 18);
  assert.equal(divsCycles(-0x80000000, 1), 18);

  // Best case (all 15 top bits of |quotient| are 1): 120 (+/+), 122 (+/-), 124 (-/-), 126 (-/+).
  assert.equal(divsCycles(0x0000ffff, 1), 120);
  assert.equal(divsCycles(0x00007fff, 1), 122); // largest non-overflow positive quotient
  assert.equal(divsCycles(0x0000ffff, -1), 122);
  assert.equal(divsCycles(-0x0000ffff, -1), 124);
  assert.equal(divsCycles(-0x0000ffff, 1), 126);

  // Worst case (all 15 top bits of |quotient| are 0): 150 (+/+), 152 (+/-), 154 (-/-), 156 (-/+).
  assert.equal(divsCycles(0, 5), 150);
  assert.equal(divsCycles(1, -2), 152);
  assert.equal(divsCycles(-1, -2), 154);
  assert.equal(divsCycles(-1, 2), 156);

  // Accepts unsigned 16-bit divisor representation (0xfff9 === -7) and 32-bit unsigned dividend.
  assert.equal(divsCycles(0xffffff9c, 7), divsCycles(-100, 7));
  assert.equal(divsCycles(0x00010000, 0xfff9), divsCycles(0x00010000, -7));

  // Specific traced case: -100 / 7 -> |q| = 14 (0x000e: 3 ones, 12 zeros in bits 15..1) -> 14 + 114 + 12 + 10 = 150.
  assert.equal(divsCycles(-100, 7), 150);

  assert.equal(divsCycles(-100, 0), 38);
});

test("all cputest DIVU and DIVS operand pairs stay within exact Yacht.txt ranges", () => {
  const pairs: [number, number][] = [
    [0x00ffffff, 0x3039],
    [0x00000064, 0x0007],
    [0x7fffffff, 0x3039],
    [0xffffff9c, 0x0007],
    [0x00010000, 0xfff9],
    [0x00000000, 0x0005],
    [0x12345678, 0x7fff],
  ];
  for (const [dividend, divisor] of pairs) {
    const u = divuCycles(dividend, divisor);
    assert.equal(u % 2, 0);
    assert.ok(u === 10 || (u >= 76 && u <= 136), `divu(${dividend.toString(16)}, ${divisor.toString(16)}) = ${u}`);

    const s = divsCycles(dividend, divisor);
    assert.equal(s % 2, 0);
    assert.ok(s === 16 || s === 18 || (s >= 120 && s <= 156), `divs(${dividend.toString(16)}, ${divisor.toString(16)}) = ${s}`);
  }
});
