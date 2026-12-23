// A reader for .7z archives: lists the files inside and unpacks one or several of them. Plain TypeScript
// with typed arrays only, nothing from Node, so it runs the same in Node, a browser and a WebView.
//
// Provenance. Written for this project from the public-domain LZMA SDK by Igor Pavlov
// (https://www.7-zip.org/sdk.html: "LZMA SDK is placed in the public domain."). Documents worked
// from, all part of that SDK:
//   - DOC/7zFormat.txt: the layout of the signature header, the end header, folders and files;
//   - DOC/lzma-specification.txt (with its LzmaSpec.cpp): the LZMA range decoder and its model;
//   - the reference C decoder (7zArcIn.c, LzmaDec.c, Lzma2Dec.c, Bra86.c, Delta.c), read for the
//     details the two texts leave out: the LZMA2 chunk headers and reset rules, the x86 filter's
//     rule for neighbouring call bytes, the order of the properties in the file table.
// No line is taken from 7-Zip's own program sources (LGPL), from p7zip or from any npm package.
//
// Supported: plain and packed end headers; folders made of a chain of one-in one-out coders; Copy,
// LZMA, LZMA2, the x86 call filter (BCJ) and Delta; solid folders; empty files and directories;
// UTF-16 names; CRC-32 of the headers, the folders and each file.
// Refused with a SevenZipError that names the reason: encryption (AES), any other coder (BCJ2,
// PPMd, BZip2, Deflate, ...), one part of a multi-volume set, an unpacked size or a dictionary
// over the limits below, truncated or corrupt data, a CRC that does not match.

export class SevenZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SevenZipError";
  }
}

/** A refusal by size, said before any work: trying the same archive again a file at a time would only repeat it. */
export class SevenZipLimitError extends SevenZipError {
  constructor(message: string) {
    super(message);
    this.name = "SevenZipLimitError";
  }
}

/** The largest unpacked file accepted, and the largest packed header. */
const LIMIT = 64 * 1024 * 1024;
/**
 * The largest block of files packed together ("solid") that is decoded, and the largest dictionary: 256 MB. A collection's
 * archive of every version of one game is one such block, well past 64 MB for a large game, though
 * each file in it is a few megabytes.
 */
const SOLID_LIMIT = 256 * 1024 * 1024;
/**
 * The most bytes decoded in all for one call of unpack7zEach, retries of a damaged folder included.
 * One folder is decoded and let go before the next, so at most one is held at a time.
 */
const WORK_LIMIT = 2 * SOLID_LIMIT;
const mb = (n: number) => Math.ceil(n / 1048576);

const corrupt = (what: string): SevenZipError => new SevenZipError(`7z archive is corrupt: ${what}`);
const truncated = (what: string): SevenZipError => new SevenZipError(`7z archive is truncated: ${what}`);

// ---------------------------------------------------------------------------------------------
// CRC-32 (the usual reflected polynomial EDB88320, as in zip)

let crcTable: Uint32Array | null = null;

function crc32(data: Uint8Array, start: number, end: number): number {
  let table = crcTable;
  if (table === null) {
    table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
      table[i] = c >>> 0;
    }
    crcTable = table;
  }
  let crc = 0xffffffff;
  for (let i = start; i < end; i++) crc = table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// ---------------------------------------------------------------------------------------------
// LZMA
//
// One table of probabilities, laid out as below. Distances are kept as "distance minus one", as in
// the specification. The decoder writes straight into the output, which doubles as the dictionary
// (everything is unpacked in memory, so no separate window is needed).

const IS_MATCH = 0; // 12 states x 16 position states
const IS_REP = 192; // 12
const IS_REP_G0 = 204; // 12
const IS_REP_G1 = 216; // 12
const IS_REP_G2 = 228; // 12
const IS_REP0_LONG = 240; // 12 x 16
const POS_SLOT = 432; // 4 length classes x 64
const SPEC_POS = 688; // 115
const ALIGN = 803; // 16
const LEN = 819; // choice, choice2, low 16x8, mid 16x8, high 256 = 514
const REP_LEN = 1333; // 514
const LIT = 1847; // 0x300 for each literal context
const TOP = 0x1000000;

interface LzmaState {
  probs: Uint16Array;
  lc: number;
  lp: number;
  pb: number;
  state: number;
  rep0: number;
  rep1: number;
  rep2: number;
  rep3: number;
  /** Bytes of a match still to be copied (a match cut by the end of an LZMA2 chunk). */
  pending: number;
}

function lzmaNew(lc: number, lp: number, pb: number): LzmaState {
  const probs = new Uint16Array(LIT + (0x300 << (lc + lp)));
  probs.fill(1024);
  return { probs, lc, lp, pb, state: 0, rep0: 0, rep1: 0, rep2: 0, rep3: 0, pending: 0 };
}

function lzmaReset(s: LzmaState): void {
  s.probs.fill(1024);
  s.state = 0;
  s.rep0 = s.rep1 = s.rep2 = s.rep3 = 0;
  s.pending = 0;
}

function lzmaProps(byte: number): { lc: number; lp: number; pb: number } {
  if (byte >= 9 * 5 * 5) throw corrupt("LZMA properties byte out of range");
  const lc = byte % 9;
  const rest = (byte - lc) / 9;
  const lp = rest % 5;
  return { lc, lp, pb: (rest - lp) / 5 };
}

/**
 * Decodes one range-coded LZMA stream from inp[inStart, inEnd) into out[outStart, outEnd).
 * dicBase is where the dictionary begins in out. Returns the output position reached: outEnd, or
 * less when the stream's end mark came first. Every pass of the main loop writes at least one byte
 * or returns, so the work is bounded by the output size.
 *
 * The bit decoding is written out in place each time (no helper function), which is what makes it
 * fast in JavaScript: range, code and the input position stay in local variables.
 */
function lzmaDecode(
  s: LzmaState,
  inp: Uint8Array,
  inStart: number,
  inEnd: number,
  out: Uint8Array,
  outStart: number,
  outEnd: number,
  dicBase: number,
  dictSize: number,
): number {
  if (inEnd - inStart < 5) throw truncated("LZMA stream shorter than its 5 starting bytes");
  if (inp[inStart] !== 0) throw corrupt("LZMA stream does not start with a zero byte");
  let ip = inStart + 5;
  let code = ((inp[inStart + 1] << 24) | (inp[inStart + 2] << 16) | (inp[inStart + 3] << 8) | inp[inStart + 4]) >>> 0;
  let range = 0xffffffff;

  const probs = s.probs;
  const lc = s.lc;
  const lcShift = 8 - lc;
  const lpMask = (1 << s.lp) - 1;
  const pbMask = (1 << s.pb) - 1;
  let state = s.state;
  let rep0 = s.rep0;
  let rep1 = s.rep1;
  let rep2 = s.rep2;
  let rep3 = s.rep3;
  let op = outStart;
  let p = 0;
  let bound = 0;
  let idx = 0;
  let m = 0;

  if (s.pending > 0) {
    if (rep0 >= op - dicBase) throw corrupt("LZMA match reaches before the start of the data");
    let n = s.pending < outEnd - op ? s.pending : outEnd - op;
    s.pending -= n;
    const from = op - rep0 - 1;
    for (let src = from; n > 0; n--) out[op++] = out[src++];
  }

  while (op < outEnd) {
    if (ip > inEnd) throw truncated("LZMA data ends before the declared size is reached");
    const pos = op - dicBase;
    const posState = pos & pbMask;

    idx = IS_MATCH + (state << 4) + posState;
    if (range < TOP) {
      range = (range << 8) >>> 0;
      code = ((code << 8) | (ip < inEnd ? inp[ip] : 0)) >>> 0;
      ip++;
    }
    p = probs[idx];
    bound = (range >>> 11) * p;
    if (code < bound) {
      // A literal byte.
      range = bound;
      probs[idx] = p + ((2048 - p) >>> 5);
      const prev = pos > 0 ? out[op - 1] : 0;
      const base = LIT + 0x300 * (((pos & lpMask) << lc) + (prev >>> lcShift));
      m = 1;
      if (state >= 7) {
        // After a match: the byte at the last distance steers the choice of probabilities until
        // the first bit that differs from it.
        if (rep0 >= pos) throw corrupt("LZMA match reaches before the start of the data");
        let matchByte = out[op - rep0 - 1];
        do {
          matchByte <<= 1;
          const matchBit = matchByte & 0x100;
          idx = base + 0x100 + matchBit + m;
          if (range < TOP) {
            range = (range << 8) >>> 0;
            code = ((code << 8) | (ip < inEnd ? inp[ip] : 0)) >>> 0;
            ip++;
          }
          p = probs[idx];
          bound = (range >>> 11) * p;
          if (code < bound) {
            range = bound;
            probs[idx] = p + ((2048 - p) >>> 5);
            m = m << 1;
            if (matchBit !== 0) break;
          } else {
            range -= bound;
            code -= bound;
            probs[idx] = p - (p >>> 5);
            m = (m << 1) | 1;
            if (matchBit === 0) break;
          }
        } while (m < 0x100);
      }
      while (m < 0x100) {
        idx = base + m;
        if (range < TOP) {
          range = (range << 8) >>> 0;
          code = ((code << 8) | (ip < inEnd ? inp[ip] : 0)) >>> 0;
          ip++;
        }
        p = probs[idx];
        bound = (range >>> 11) * p;
        if (code < bound) {
          range = bound;
          probs[idx] = p + ((2048 - p) >>> 5);
          m = m << 1;
        } else {
          range -= bound;
          code -= bound;
          probs[idx] = p - (p >>> 5);
          m = (m << 1) | 1;
        }
      }
      out[op++] = m;
      state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
      continue;
    }
    range -= bound;
    code -= bound;
    probs[idx] = p - (p >>> 5);

    // A match: either a new distance or one of the last four.
    let lenBase = LEN;
    idx = IS_REP + state;
    if (range < TOP) {
      range = (range << 8) >>> 0;
      code = ((code << 8) | (ip < inEnd ? inp[ip] : 0)) >>> 0;
      ip++;
    }
    p = probs[idx];
    bound = (range >>> 11) * p;
    if (code < bound) {
      range = bound;
      probs[idx] = p + ((2048 - p) >>> 5);
      rep3 = rep2;
      rep2 = rep1;
      rep1 = rep0;
    } else {
      range -= bound;
      code -= bound;
      probs[idx] = p - (p >>> 5);
      lenBase = REP_LEN;
      idx = IS_REP_G0 + state;
      if (range < TOP) {
        range = (range << 8) >>> 0;
        code = ((code << 8) | (ip < inEnd ? inp[ip] : 0)) >>> 0;
        ip++;
      }
      p = probs[idx];
      bound = (range >>> 11) * p;
      if (code < bound) {
        range = bound;
        probs[idx] = p + ((2048 - p) >>> 5);
        idx = IS_REP0_LONG + (state << 4) + posState;
        if (range < TOP) {
          range = (range << 8) >>> 0;
          code = ((code << 8) | (ip < inEnd ? inp[ip] : 0)) >>> 0;
          ip++;
        }
        p = probs[idx];
        bound = (range >>> 11) * p;
        if (code < bound) {
          // One byte from the last distance.
          range = bound;
          probs[idx] = p + ((2048 - p) >>> 5);
          if (rep0 >= pos) throw corrupt("LZMA match reaches before the start of the data");
          out[op] = out[op - rep0 - 1];
          op++;
          state = state < 7 ? 9 : 11;
          continue;
        }
        range -= bound;
        code -= bound;
        probs[idx] = p - (p >>> 5);
      } else {
        range -= bound;
        code -= bound;
        probs[idx] = p - (p >>> 5);
        let dist = 0;
        idx = IS_REP_G1 + state;
        if (range < TOP) {
          range = (range << 8) >>> 0;
          code = ((code << 8) | (ip < inEnd ? inp[ip] : 0)) >>> 0;
          ip++;
        }
        p = probs[idx];
        bound = (range >>> 11) * p;
        if (code < bound) {
          range = bound;
          probs[idx] = p + ((2048 - p) >>> 5);
          dist = rep1;
        } else {
          range -= bound;
          code -= bound;
          probs[idx] = p - (p >>> 5);
          idx = IS_REP_G2 + state;
          if (range < TOP) {
            range = (range << 8) >>> 0;
            code = ((code << 8) | (ip < inEnd ? inp[ip] : 0)) >>> 0;
            ip++;
          }
          p = probs[idx];
          bound = (range >>> 11) * p;
          if (code < bound) {
            range = bound;
            probs[idx] = p + ((2048 - p) >>> 5);
            dist = rep2;
          } else {
            range -= bound;
            code -= bound;
            probs[idx] = p - (p >>> 5);
            dist = rep3;
            rep3 = rep2;
          }
          rep2 = rep1;
        }
        rep1 = rep0;
        rep0 = dist;
      }
    }

    // The length: 0-7, 8-15 or 16-271, each from its own bit tree; 2 is added below.
    let tree = 0;
    let bits = 3;
    let len = 0;
    idx = lenBase;
    if (range < TOP) {
      range = (range << 8) >>> 0;
      code = ((code << 8) | (ip < inEnd ? inp[ip] : 0)) >>> 0;
      ip++;
    }
    p = probs[idx];
    bound = (range >>> 11) * p;
    if (code < bound) {
      range = bound;
      probs[idx] = p + ((2048 - p) >>> 5);
      tree = lenBase + 2 + (posState << 3);
    } else {
      range -= bound;
      code -= bound;
      probs[idx] = p - (p >>> 5);
      idx = lenBase + 1;
      if (range < TOP) {
        range = (range << 8) >>> 0;
        code = ((code << 8) | (ip < inEnd ? inp[ip] : 0)) >>> 0;
        ip++;
      }
      p = probs[idx];
      bound = (range >>> 11) * p;
      if (code < bound) {
        range = bound;
        probs[idx] = p + ((2048 - p) >>> 5);
        tree = lenBase + 130 + (posState << 3);
        len = 8;
      } else {
        range -= bound;
        code -= bound;
        probs[idx] = p - (p >>> 5);
        tree = lenBase + 258;
        bits = 8;
        len = 16;
      }
    }
    m = 1;
    for (let k = bits; k > 0; k--) {
      idx = tree + m;
      if (range < TOP) {
        range = (range << 8) >>> 0;
        code = ((code << 8) | (ip < inEnd ? inp[ip] : 0)) >>> 0;
        ip++;
      }
      p = probs[idx];
      bound = (range >>> 11) * p;
      if (code < bound) {
        range = bound;
        probs[idx] = p + ((2048 - p) >>> 5);
        m = m << 1;
      } else {
        range -= bound;
        code -= bound;
        probs[idx] = p - (p >>> 5);
        m = (m << 1) | 1;
      }
    }
    len += m - (1 << bits);

    if (lenBase === REP_LEN) {
      state = state < 7 ? 8 : 11;
    } else {
      state = state < 7 ? 7 : 10;
      // A new distance: a 6-bit slot, then extra bits (the low ones from reversed bit trees).
      tree = POS_SLOT + ((len < 4 ? len : 3) << 6);
      m = 1;
      for (let k = 6; k > 0; k--) {
        idx = tree + m;
        if (range < TOP) {
          range = (range << 8) >>> 0;
          code = ((code << 8) | (ip < inEnd ? inp[ip] : 0)) >>> 0;
          ip++;
        }
        p = probs[idx];
        bound = (range >>> 11) * p;
        if (code < bound) {
          range = bound;
          probs[idx] = p + ((2048 - p) >>> 5);
          m = m << 1;
        } else {
          range -= bound;
          code -= bound;
          probs[idx] = p - (p >>> 5);
          m = (m << 1) | 1;
        }
      }
      const slot = m - 64;
      if (slot < 4) {
        rep0 = slot;
      } else {
        const extra = (slot >> 1) - 1;
        let dist = ((2 | (slot & 1)) << extra) >>> 0;
        let low = 0;
        let lowBits = extra;
        if (slot < 14) {
          tree = SPEC_POS + dist - slot;
        } else {
          let direct = 0;
          for (let k = extra - 4; k > 0; k--) {
            if (range < TOP) {
              range = (range << 8) >>> 0;
              code = ((code << 8) | (ip < inEnd ? inp[ip] : 0)) >>> 0;
              ip++;
            }
            range = range >>> 1;
            if (code >= range) {
              code -= range;
              direct = (direct << 1) | 1;
            } else direct = direct << 1;
          }
          dist += direct * 16;
          tree = ALIGN;
          lowBits = 4;
        }
        m = 1;
        for (let k = 0; k < lowBits; k++) {
          idx = tree + m;
          if (range < TOP) {
            range = (range << 8) >>> 0;
            code = ((code << 8) | (ip < inEnd ? inp[ip] : 0)) >>> 0;
            ip++;
          }
          p = probs[idx];
          bound = (range >>> 11) * p;
          if (code < bound) {
            range = bound;
            probs[idx] = p + ((2048 - p) >>> 5);
            m = m << 1;
          } else {
            range -= bound;
            code -= bound;
            probs[idx] = p - (p >>> 5);
            m = (m << 1) | 1;
            low |= 1 << k;
          }
        }
        rep0 = dist + low;
        if (rep0 === 0xffffffff) break; // the end mark
      }
    }

    len += 2;
    if (rep0 >= pos || rep0 >= dictSize) throw corrupt("LZMA match reaches before the start of the data");
    let n = len < outEnd - op ? len : outEnd - op;
    s.pending = len - n;
    for (let src = op - rep0 - 1; n > 0; n--) out[op++] = out[src++];
  }
  if (ip > inEnd) throw truncated("LZMA data ends before the declared size is reached");

  s.state = state;
  s.rep0 = rep0;
  s.rep1 = rep1;
  s.rep2 = rep2;
  s.rep3 = rep3;
  return op;
}

/**
 * A coder's dictionary size, checked against the limit (the reference decoder's floor is 4 KB). The
 * output doubles as the dictionary, so no memory is taken for it: the limit is the solid block's.
 */
function checkedDictionary(size: number): number {
  if (size > SOLID_LIMIT) {
    throw new SevenZipLimitError(`7z archive needs a dictionary of ${mb(size)} MB; the limit is 256 MB`);
  }
  return size < 4096 ? 4096 : size;
}

/** Coder 030101. props: the lc/lp/pb byte, then the dictionary size (32 bits, low byte first). */
function decodeLzma(inp: Uint8Array, props: Uint8Array, want: number): Uint8Array {
  if (props.length < 5) throw corrupt("LZMA coder properties are shorter than 5 bytes");
  const { lc, lp, pb } = lzmaProps(props[0]);
  const dict = checkedDictionary((props[1] | (props[2] << 8) | (props[3] << 16) | (props[4] << 24)) >>> 0);
  const out = new Uint8Array(want);
  if (want === 0) return out;
  const reached = lzmaDecode(lzmaNew(lc, lp, pb), inp, 0, inp.length, out, 0, want, 0, dict);
  if (reached !== want) throw corrupt("LZMA stream ends before the declared size is reached");
  return out;
}

/**
 * Coder 21. props: one byte giving the dictionary size. The stream is a run of chunks, each led by
 * a control byte: 0 ends it, 1 and 2 are stored bytes (1 also starts a new dictionary), 0x80 and
 * above are LZMA with the sizes in the next four bytes; bits 5-6 say what is reset first (state,
 * state and properties, or those and the dictionary).
 */
function decodeLzma2(inp: Uint8Array, props: Uint8Array, want: number, whole: boolean): Uint8Array {
  if (props.length < 1) throw corrupt("LZMA2 coder has no properties byte");
  const d = props[0];
  if (d > 40) throw corrupt("LZMA2 dictionary size byte out of range");
  const dict = checkedDictionary(d === 40 ? 0xffffffff : (2 | (d & 1)) * 2 ** ((d >> 1) + 11));
  const out = new Uint8Array(want);
  const inEnd = inp.length;
  let ip = 0;
  let op = 0;
  let dicBase = 0;
  let needed = 0xe0; // the least control byte an LZMA chunk may have here
  let s: LzmaState | null = null;
  while (op < want) {
    if (ip >= inEnd) throw truncated("LZMA2 data ends before the declared size is reached");
    const control = inp[ip++];
    if (control === 0) throw corrupt("LZMA2 stream ends before the declared size is reached");
    if (control < 0x80) {
      if (control > 2) throw corrupt("LZMA2 control byte is not valid");
      if (control === 1) {
        needed = 0xc0;
        dicBase = op;
      } else if (needed === 0xe0) {
        throw corrupt("LZMA2 stream does not start a dictionary first");
      }
      if (ip + 2 > inEnd) throw truncated("LZMA2 chunk header is cut short");
      const size = ((inp[ip] << 8) | inp[ip + 1]) + 1;
      ip += 2;
      if (ip + size > inEnd) throw truncated("LZMA2 stored chunk is cut short");
      if (size > want - op) {
        if (whole) throw corrupt("LZMA2 chunk runs past the declared size");
        out.set(inp.subarray(ip, ip + (want - op)), op);
        break;
      }
      out.set(inp.subarray(ip, ip + size), op);
      ip += size;
      op += size;
      continue;
    }
    if (control < needed) throw corrupt("LZMA2 chunk is missing a reset it needs");
    needed = 0;
    const reset = (control >> 5) & 3;
    const headerSize = reset >= 2 ? 5 : 4;
    if (ip + headerSize > inEnd) throw truncated("LZMA2 chunk header is cut short");
    const unpacked = (((control & 0x1f) << 16) | (inp[ip] << 8) | inp[ip + 1]) + 1;
    const packed = ((inp[ip + 2] << 8) | inp[ip + 3]) + 1;
    if (reset === 3) dicBase = op;
    if (reset >= 2) {
      const { lc, lp, pb } = lzmaProps(inp[ip + 4]);
      if (lc + lp > 4) throw corrupt("LZMA2 properties byte out of range");
      if (s === null || s.lc + s.lp !== lc + lp) {
        s = lzmaNew(lc, lp, pb);
      } else {
        s.lc = lc;
        s.lp = lp;
        s.pb = pb;
        lzmaReset(s);
      }
    } else if (s === null) {
      throw corrupt("LZMA2 chunk is missing a reset it needs");
    } else if (reset === 1) {
      lzmaReset(s);
    }
    ip += headerSize;
    if (ip + packed > inEnd) throw truncated("LZMA2 chunk is cut short");
    let chunkEnd = op + unpacked;
    if (chunkEnd > want) {
      if (whole) throw corrupt("LZMA2 chunk runs past the declared size");
      chunkEnd = want;
    }
    const reached = lzmaDecode(s, inp, ip, ip + packed, out, op, chunkEnd, dicBase, dict);
    if (reached !== chunkEnd) throw corrupt("LZMA2 chunk ends before its declared size");
    ip += packed;
    op = chunkEnd;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Filters (both work in place)

/** Coder 03. Each byte is stored as its difference from the byte `distance` places before it. */
function undoDelta(data: Uint8Array, props: Uint8Array): void {
  const distance = (props.length > 0 ? props[0] : 0) + 1;
  for (let i = distance; i < data.length; i++) data[i] = (data[i] + data[i - distance]) & 0xff;
}

/**
 * Coder 03030103, the x86 call filter. The packer turned the relative target of each call or jump
 * (a byte E8 or E9 and four bytes whose top byte is 00 or FF) into an absolute one; this turns it
 * back. `recent` holds, in three bits, which of the three bytes before the current E8/E9 were
 * themselves E8/E9 and were not converted: such neighbours make some candidates be skipped and
 * others be read through a mask, exactly as the packer did.
 */
function undoX86(data: Uint8Array): void {
  const limit = data.length - 4; // an opcode needs four bytes after it
  const top = (b: number): boolean => b === 0 || b === 0xff;
  let recent = 0;
  let last = -1; // where the last E8/E9 seen was
  let i = 0;
  while (i < limit) {
    if ((data[i] & 0xfe) !== 0xe8) {
      i++;
      continue;
    }
    const gap = i - last;
    last = i;
    if (gap > 3) {
      recent = 0;
    } else {
      recent = (recent << (gap - 1)) & 7;
      if (recent !== 0) {
        // Masks 3, 5, 6 and 7 never convert; the others look at one byte of the operand.
        const allowed = recent === 1 || recent === 2 || recent === 4;
        const look = recent === 1 ? 3 : recent === 2 ? 2 : 1;
        if (!allowed || top(data[i + look])) {
          recent = ((recent << 1) & 7) | 1;
          i++;
          continue;
        }
      }
    }
    if (!top(data[i + 4])) {
      recent = ((recent << 1) & 7) | 1;
      i++;
      continue;
    }
    let value = ((data[i + 4] << 24) | (data[i + 3] << 16) | (data[i + 2] << 8) | data[i + 1]) >>> 0;
    let target = 0;
    for (let guard = 0; guard < 8; guard++) {
      target = (value - (i + 5)) >>> 0;
      if (recent === 0) break;
      const shift = (recent === 1 ? 1 : recent === 2 ? 2 : 3) * 8; // which byte of the target to test
      if (!top((target >>> (24 - shift)) & 0xff)) break;
      value = (target ^ ((1 << (32 - shift)) - 1)) >>> 0;
    }
    data[i + 4] = (target & 0x1000000) !== 0 ? 0xff : 0;
    data[i + 3] = (target >>> 16) & 0xff;
    data[i + 2] = (target >>> 8) & 0xff;
    data[i + 1] = target & 0xff;
    i += 5;
  }
}

/** Reads the header's fields with every access checked against the end. */
class Reader {
  readonly data: Uint8Array;
  pos: number;
  readonly end: number;

  constructor(data: Uint8Array, pos: number, end: number) {
    this.data = data;
    this.pos = pos;
    this.end = end;
  }

  u8(): number {
    if (this.pos >= this.end) throw truncated("the header ends in the middle of a field");
    return this.data[this.pos++];
  }

  u32(): number {
    if (this.pos + 4 > this.end) throw truncated("the header ends in the middle of a field");
    const d = this.data;
    const p = this.pos;
    this.pos = p + 4;
    return (d[p] | (d[p + 1] << 8) | (d[p + 2] << 16) | (d[p + 3] << 24)) >>> 0;
  }

  /** A 7z number: the count of leading one bits in the first byte says how many bytes follow. */
  num(): number {
    const first = this.u8();
    let mask = 0x80;
    let value = 0;
    for (let i = 0; i < 8; i++) {
      if ((first & mask) === 0) {
        value += (first & (mask - 1)) * 2 ** (8 * i);
        break;
      }
      value += this.u8() * 2 ** (8 * i);
      mask >>= 1;
    }
    if (value > Number.MAX_SAFE_INTEGER) throw corrupt("a number in the header is too large");
    return value;
  }

  /** A number that counts things which each take room in the header, so it cannot exceed `most`. */
  count(most: number, what: string): number {
    const n = this.num();
    if (n > most) throw corrupt(`the header declares ${n} ${what}`);
    return n;
  }

  skip(n: number): void {
    if (n > this.end - this.pos) throw truncated("the header ends in the middle of a field");
    this.pos += n;
  }

  bytes(n: number): Uint8Array {
    const start = this.pos;
    this.skip(n);
    return this.data.subarray(start, start + n);
  }

  /** n flags, eight to a byte, highest bit first. */
  bits(n: number): boolean[] {
    const flags: boolean[] = new Array<boolean>(n);
    let byte = 0;
    let mask = 0;
    for (let i = 0; i < n; i++) {
      if (mask === 0) {
        byte = this.u8();
        mask = 0x80;
      }
      flags[i] = (byte & mask) !== 0;
      mask >>= 1;
    }
    return flags;
  }

  /** n optional CRCs: -1 where none is given. */
  digests(n: number): number[] {
    const defined = this.u8() !== 0 ? null : this.bits(n);
    const crcs: number[] = new Array<number>(n);
    for (let i = 0; i < n; i++) crcs[i] = defined === null || defined[i] ? this.u32() : -1;
    return crcs;
  }
}

// Property ids of the header (7zFormat.txt).
const K_END = 0x00;
const K_HEADER = 0x01;
const K_ARCHIVE_PROPERTIES = 0x02;
const K_ADDITIONAL_STREAMS = 0x03;
const K_MAIN_STREAMS = 0x04;
const K_FILES = 0x05;
const K_PACK_INFO = 0x06;
const K_UNPACK_INFO = 0x07;
const K_SUBSTREAMS = 0x08;
const K_SIZE = 0x09;
const K_CRC = 0x0a;
const K_FOLDER = 0x0b;
const K_CODERS_UNPACK_SIZE = 0x0c;
const K_NUM_UNPACK_STREAM = 0x0d;
const K_EMPTY_STREAM = 0x0e;
const K_EMPTY_FILE = 0x0f;
const K_ANTI = 0x10;
const K_NAMES = 0x11;
const K_CTIME = 0x12;
const K_MTIME = 0x14;
const K_ENCODED_HEADER = 0x17;

const ID_COPY = "00";
const ID_DELTA = "03";
const ID_LZMA = "030101";
const ID_LZMA2 = "21";
const ID_X86 = "03030103";
const ID_AES = "06F10701";
const OTHER_CODERS: Record<string, string> = {
  "0303011B": "BCJ2",
  "030401": "PPMd",
  "040108": "Deflate",
  "040109": "Deflate64",
  "040202": "BZip2",
  "04": "BCJ x86 (new id)",
  "05": "PowerPC filter",
  "07": "ARM filter",
  "08": "ARM Thumb filter",
  "0A": "ARM64 filter",
  "03030205": "PowerPC filter",
  "03030501": "ARM filter",
  "03030701": "ARM Thumb filter",
  "04F71101": "Zstandard",
};

interface Coder {
  id: string;
  props: Uint8Array;
  simple: boolean;
}

interface Folder {
  coders: Coder[];
  /** Pairs: coder bindIn[k] reads what coder bindOut[k] writes. */
  bindIn: number[];
  bindOut: number[];
  /** The coder that reads the packed stream; -1 when the folder has several packed streams. */
  first: number;
  packStreams: number;
  /** Index of this folder's first packed stream among all of them. */
  packIndex: number;
  unpackSizes: number[];
  /** The size of what the folder finally yields. */
  size: number;
  crc: number;
}

interface Streams {
  packPos: number;
  packSizes: number[];
  folders: Folder[];
  /** One entry for each file that has data, in order. */
  subFolder: number[];
  subOffset: number[];
  subSize: number[];
  subCrc: number[];
}

interface Entry {
  name: string;
  size: number;
  /** Index into the Streams' sub arrays; -1 for an empty file. */
  stream: number;
}

function readFolder(r: Reader): Folder {
  const numCoders = r.count(32, "coders in one folder");
  if (numCoders === 0) throw corrupt("a folder has no coder");
  const coders: Coder[] = [];
  let totalIn = 0;
  let totalOut = 0;
  let simple = true;
  for (let i = 0; i < numCoders; i++) {
    const flags = r.u8();
    if ((flags & 0xc0) !== 0) throw corrupt("a coder uses reserved flag bits");
    const idBytes = r.bytes(flags & 0x0f);
    let id = "";
    for (let k = 0; k < idBytes.length; k++) id += (idBytes[k] < 16 ? "0" : "") + idBytes[k].toString(16).toUpperCase();
    let ins = 1;
    let outs = 1;
    if ((flags & 0x10) !== 0) {
      ins = r.count(32, "input streams for one coder");
      outs = r.count(32, "output streams for one coder");
    }
    const props = (flags & 0x20) !== 0 ? r.bytes(r.count(r.end - r.pos, "bytes of coder properties")) : new Uint8Array(0);
    if (ins !== 1 || outs !== 1) simple = false;
    totalIn += ins;
    totalOut += outs;
    coders.push({ id, props, simple: ins === 1 && outs === 1 });
  }
  if (totalOut === 0) throw corrupt("a folder has no output stream");
  const numBind = totalOut - 1;
  if (totalIn < numBind) throw corrupt("a folder binds more streams than it has");
  const bindIn: number[] = [];
  const bindOut: number[] = [];
  for (let i = 0; i < numBind; i++) {
    bindIn.push(r.count(totalIn - 1, "as an input stream index"));
    bindOut.push(r.count(totalOut - 1, "as an output stream index"));
  }
  const packStreams = totalIn - numBind;
  let first = -1;
  if (packStreams === 1) {
    for (let i = 0; i < totalIn; i++) if (!bindIn.includes(i)) first = i;
    if (first < 0) throw corrupt("a folder has no packed stream");
  } else {
    for (let i = 0; i < packStreams; i++) r.count(totalIn - 1, "as an input stream index");
  }
  if (!simple) first = -1;
  return { coders, bindIn, bindOut, first, packStreams, packIndex: 0, unpackSizes: new Array<number>(totalOut).fill(0), size: 0, crc: -1 };
}

function readStreams(r: Reader): Streams {
  const s: Streams = { packPos: 0, packSizes: [], folders: [], subFolder: [], subOffset: [], subSize: [], subCrc: [] };
  let type = r.u8();
  if (type === K_PACK_INFO) {
    s.packPos = r.num();
    const n = r.count(r.end - r.pos, "packed streams");
    let haveSizes = false;
    for (type = r.u8(); type !== K_END; type = r.u8()) {
      if (type === K_SIZE) {
        for (let i = 0; i < n; i++) s.packSizes[i] = r.num();
        haveSizes = true;
      } else if (type === K_CRC) {
        r.digests(n);
      } else {
        throw corrupt("unknown field in the packed stream table");
      }
    }
    if (!haveSizes && n > 0) throw corrupt("the packed stream table has no sizes");
    type = r.u8();
  }
  if (type === K_UNPACK_INFO) {
    if (r.u8() !== K_FOLDER) throw corrupt("the folder table is missing");
    const n = r.count(r.end - r.pos, "folders");
    if (r.u8() !== 0) throw new SevenZipError("7z archive keeps its folder table in a separate stream, which is not supported");
    let packIndex = 0;
    for (let i = 0; i < n; i++) {
      const folder = readFolder(r);
      folder.packIndex = packIndex;
      packIndex += folder.packStreams;
      s.folders.push(folder);
    }
    if (packIndex > s.packSizes.length) throw corrupt("folders use more packed streams than the archive has");
    if (r.u8() !== K_CODERS_UNPACK_SIZE) throw corrupt("the folders' unpacked sizes are missing");
    for (const folder of s.folders) {
      const sizes = folder.unpackSizes;
      for (let i = 0; i < sizes.length; i++) sizes[i] = r.num();
      // The folder's result is the one output no other coder reads.
      let main = -1;
      for (let i = 0; i < sizes.length; i++) if (!folder.bindOut.includes(i)) main = i;
      if (main < 0) throw corrupt("a folder has no final output");
      folder.size = sizes[main];
    }
    type = r.u8();
    if (type === K_CRC) {
      const crcs = r.digests(n);
      for (let i = 0; i < n; i++) s.folders[i].crc = crcs[i];
      type = r.u8();
    }
    if (type !== K_END) throw corrupt("unknown field in the folder table");
    type = r.u8();
  }

  const counts: number[] = s.folders.map(() => 1);
  let sizesGiven = false;
  let crcsGiven: number[] | null = null;
  const sizeLists: number[][] = [];
  if (type === K_SUBSTREAMS) {
    type = r.u8();
    if (type === K_NUM_UNPACK_STREAM) {
      let total = 0;
      for (let i = 0; i < counts.length; i++) {
        counts[i] = r.count(0x100000, "files in one folder");
        total += counts[i];
        if (total > 0x100000) throw corrupt(`the header declares ${total} files with data`);
      }
      type = r.u8();
    }
    if (type === K_SIZE) {
      for (let f = 0; f < counts.length; f++) {
        const list: number[] = [];
        for (let j = 0; j + 1 < counts[f]; j++) list.push(r.num());
        sizeLists.push(list);
      }
      sizesGiven = true;
      type = r.u8();
    }
    while (type !== K_END) {
      if (type === K_CRC) {
        let unknown = 0;
        for (let f = 0; f < counts.length; f++) if (!(counts[f] === 1 && s.folders[f].crc >= 0)) unknown += counts[f];
        crcsGiven = r.digests(unknown);
      } else {
        r.skip(r.num());
      }
      type = r.u8();
    }
    type = r.u8();
  }
  if (type !== K_END) throw corrupt("unknown field in the stream tables");

  let nextCrc = 0;
  for (let f = 0; f < counts.length; f++) {
    const folder = s.folders[f];
    const n = counts[f];
    if (n > 1 && !sizesGiven) throw corrupt("a folder holds several files but their sizes are missing");
    const known = n === 1 && folder.crc >= 0;
    let offset = 0;
    for (let j = 0; j < n; j++) {
      const size = j + 1 < n ? sizeLists[f][j] : folder.size - offset;
      if (size < 0 || offset + size > folder.size) throw corrupt("the files in a folder are larger than the folder");
      s.subFolder.push(f);
      s.subOffset.push(offset);
      s.subSize.push(size);
      s.subCrc.push(known ? folder.crc : crcsGiven !== null ? crcsGiven[nextCrc++] : -1);
      offset += size;
    }
  }
  return s;
}

function readNames(r: Reader, end: number, n: number): string[] {
  if (r.u8() !== 0) throw new SevenZipError("7z archive keeps its file names in a separate stream, which is not supported");
  const names: string[] = [];
  const d = r.data;
  let p = r.pos;
  for (let i = 0; i < n; i++) {
    let name = "";
    for (;;) {
      if (p + 2 > end) throw corrupt("a file name is cut short");
      const unit = d[p] | (d[p + 1] << 8);
      p += 2;
      if (unit === 0) break;
      name += String.fromCharCode(unit === 0x5c ? 0x2f : unit);
    }
    names.push(name);
  }
  return names;
}

/** `seen.timed` becomes true when the archive stores any file time (created, accessed, modified). */
function readFiles(r: Reader, s: Streams, seen: { timed: boolean }): Entry[] {
  const n = r.count((r.end - r.pos) * 8, "files");
  let names: string[] | null = null;
  let emptyStream: boolean[] | null = null;
  let emptyFile: boolean[] | null = null;
  let anti: boolean[] | null = null;
  let numEmpty = 0;
  for (;;) {
    const type = r.u8();
    if (type === K_END) break;
    const size = r.num();
    if (size > r.end - r.pos) throw truncated("the file table is cut short");
    const end = r.pos + size;
    const part = new Reader(r.data, r.pos, end);
    if (type === K_EMPTY_STREAM) {
      emptyStream = part.bits(n);
      numEmpty = 0;
      for (let i = 0; i < n; i++) if (emptyStream[i]) numEmpty++;
    } else if (type === K_EMPTY_FILE) {
      emptyFile = part.bits(numEmpty);
    } else if (type === K_ANTI) {
      anti = part.bits(numEmpty);
    } else if (type === K_NAMES) {
      names = readNames(part, end, n);
    } else if (type >= K_CTIME && type <= K_MTIME) seen.timed = true;
    r.pos = end;
  }
  const entries: Entry[] = [];
  let stream = 0;
  let empty = 0;
  for (let i = 0; i < n; i++) {
    const name = names !== null ? names[i] : "";
    if (emptyStream !== null && emptyStream[i]) {
      const isFile = emptyFile !== null && emptyFile[empty] === true;
      const isAnti = anti !== null && anti[empty] === true;
      empty++;
      if (isFile && !isAnti) entries.push({ name, size: 0, stream: -1 }); // otherwise a directory
      continue;
    }
    if (stream >= s.subSize.length) throw corrupt("the file table lists more files than there is data for");
    entries.push({ name, size: s.subSize[stream], stream });
    stream++;
  }
  return entries;
}

/** Runs one folder's coders over its packed stream and returns at least `need` bytes of its result. */
function decodeFolder(bytes: Uint8Array, s: Streams, f: number, need: number, limit = SOLID_LIMIT): Uint8Array {
  const folder = s.folders[f];
  for (const coder of folder.coders) {
    if (coder.id === ID_AES) throw new SevenZipError("7z archive is encrypted (AES, coder 06F10701); encrypted archives are not supported");
  }
  for (const coder of folder.coders) {
    const known = coder.id === ID_COPY || coder.id === ID_DELTA || coder.id === ID_LZMA || coder.id === ID_LZMA2 || coder.id === ID_X86;
    if (!known || !coder.simple) {
      const label = OTHER_CODERS[coder.id];
      throw new SevenZipError(
        `7z archive uses an unsupported coder: ${coder.id === "" ? "(no id)" : coder.id}${label !== undefined ? ` (${label})` : ""}`,
      );
    }
  }
  if (folder.first < 0) throw new SevenZipError("7z archive uses a folder with several packed streams, which is not supported");
  for (const size of folder.unpackSizes) {
    if (size > limit) throw new SevenZipLimitError(`7z archive declares ${mb(size)} MB of unpacked data; the limit is ${mb(limit)} MB`);
  }

  let start = 32 + s.packPos;
  for (let i = 0; i < folder.packIndex; i++) start += s.packSizes[i];
  const packSize = s.packSizes[folder.packIndex];
  if (start + packSize > bytes.length) throw truncated("the packed data runs past the end of the file");
  let data = bytes.subarray(start, start + packSize);
  let owned = false; // whether `data` is ours to change in place

  // A filter needs a few bytes beyond the part wanted, so ask each coder for a little more.
  const whole = need + 8 >= folder.size;
  const want = whole ? folder.size : need + 8;
  let coder = folder.first;
  let used = 0;
  for (;;) {
    if (++used > folder.coders.length) throw corrupt("a folder's coders are bound in a loop");
    const { id, props } = folder.coders[coder];
    const size = folder.unpackSizes[coder];
    if (size < want) throw corrupt("a coder yields less than the folder's size");
    const take = whole ? size : want;
    if (id === ID_LZMA) {
      data = decodeLzma(data, props, take);
      owned = true;
    } else if (id === ID_LZMA2) {
      data = decodeLzma2(data, props, take, whole);
      owned = true;
    } else {
      if (data.length < take) throw truncated("a stored stream is shorter than its declared size");
      data = owned ? data.subarray(0, take) : data.slice(0, take);
      owned = true;
      if (id === ID_DELTA) undoDelta(data, props);
      else if (id === ID_X86) undoX86(data);
    }
    const pair = folder.bindOut.indexOf(coder);
    if (pair < 0) break;
    coder = folder.bindIn[pair];
  }
  if (used !== folder.coders.length) throw corrupt("a folder has coders that are not part of its chain");
  if (whole) {
    if (data.length !== folder.size) throw corrupt("a folder unpacked to the wrong size");
    if (folder.crc >= 0 && crc32(data, 0, data.length) !== folder.crc) {
      throw new SevenZipError("7z archive is corrupt: CRC mismatch in the unpacked data");
    }
  }
  return data;
}

interface Archive {
  streams: Streams;
  entries: Entry[];
  /** True when the file table stores file times. */
  timed?: boolean;
}

function readArchive(bytes: Uint8Array): Archive {
  if (!(bytes instanceof Uint8Array)) throw new SevenZipError("7z reader needs a Uint8Array");
  if (bytes.length < 32) throw truncated("shorter than the 32-byte signature header");
  const sig = [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c];
  for (let i = 0; i < 6; i++) if (bytes[i] !== sig[i]) throw new SevenZipError("not a 7z archive (the signature is missing)");
  if (bytes[6] !== 0) throw new SevenZipError(`7z archive has format version ${bytes[6]}.${bytes[7]}, which is not supported`);
  const start = new Reader(bytes, 8, 32);
  const startCrc = start.u32();
  if (crc32(bytes, 12, 32) !== startCrc) throw new SevenZipError("7z archive is corrupt: CRC mismatch in the start header");
  const u64 = (): number => {
    const low = start.u32();
    const high = start.u32();
    if (high > 0x1fffff) throw corrupt("an offset in the start header is too large");
    return high * 4294967296 + low;
  };
  const nextOffset = u64();
  const nextSize = u64();
  const nextCrc = start.u32();
  const empty: Archive = {
    streams: { packPos: 0, packSizes: [], folders: [], subFolder: [], subOffset: [], subSize: [], subCrc: [] },
    entries: [],
  };
  if (nextSize === 0) return empty;
  if (32 + nextOffset + nextSize > bytes.length) {
    throw new SevenZipError(
      "7z archive is incomplete: its end header lies beyond the end of the file (a truncated file, or one part of a multi-volume archive)",
    );
  }
  let header = bytes.subarray(32 + nextOffset, 32 + nextOffset + nextSize);
  if (crc32(header, 0, header.length) !== nextCrc) throw new SevenZipError("7z archive is corrupt: CRC mismatch in the end header");

  // A packed header unpacks to another header; a real archive nests once.
  for (let depth = 0; ; depth++) {
    const r = new Reader(header, 0, header.length);
    const type = r.u8();
    if (type === K_ENCODED_HEADER) {
      if (depth >= 4) throw corrupt("the header is packed too many times over");
      const s = readStreams(r);
      if (s.folders.length === 0) return empty;
      if (s.folders[0].coders.some((c) => c.id === ID_AES)) {
        throw new SevenZipError("7z archive has an encrypted header (AES, coder 06F10701); encrypted archives are not supported");
      }
      header = decodeFolder(bytes, s, 0, s.folders[0].size, LIMIT);
      continue;
    }
    if (type !== K_HEADER) throw corrupt("the end header does not start with a header mark");
    let streams = empty.streams;
    let entries: Entry[] = [];
    const seen = { timed: false };
    let field = r.u8();
    if (field === K_ARCHIVE_PROPERTIES) {
      for (let p = r.u8(); p !== K_END; p = r.u8()) r.skip(r.num());
      field = r.u8();
    }
    if (field === K_ADDITIONAL_STREAMS) {
      readStreams(r);
      field = r.u8();
    }
    if (field === K_MAIN_STREAMS) {
      streams = readStreams(r);
      field = r.u8();
    }
    if (field === K_FILES) {
      entries = readFiles(r, streams, seen);
      field = r.u8();
    }
    if (field !== K_END) throw corrupt("unknown field in the header");
    return { streams, entries, timed: seen.timed };
  }
}

/** Turns anything that is not already a SevenZipError (an allocation failure, say) into one. */
function guarded<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (error instanceof SevenZipError) throw error;
    throw new SevenZipError(`7z archive could not be read: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** The files in the archive (directories are left out), with "/" between folder names. */
export function list7z(bytes: Uint8Array): { name: string; size: number }[] {
  return guarded(() => readArchive(bytes).entries.map((e) => ({ name: e.name, size: e.size })));
}

/** True when the archive stores file times (which say when it was made); false when it stores none. */
export function sevenZipHasTimes(bytes: Uint8Array): boolean {
  return guarded(() => readArchive(bytes).timed === true);
}

/** The bytes of one file, by the name list7z gives it. Its CRC-32 is checked when the archive has one. */
export function unpack7zEntry(bytes: Uint8Array, name: string): Uint8Array {
  return unpack7zEntries(bytes, [name])[0];
}

/**
 * The bytes of several files, in the order of `names`; any file that fails throws (unpack7zEach
 * says which failed instead).
 */
export function unpack7zEntries(bytes: Uint8Array, names: string[]): Uint8Array[] {
  return unpack7zEach(bytes, names).map((got) => {
    if (got instanceof Error) throw got;
    return got;
  });
}

/** The bytes to be decoded in all for one call, refused at once when over WORK_LIMIT. */
export function checkedWork(needs: number[]): number {
  const work = needs.reduce((sum, n) => sum + n, 0);
  if (work > WORK_LIMIT)
    throw new SevenZipLimitError(`7z archive would need ${mb(work)} MB decoded for these files; the limit is ${mb(WORK_LIMIT)} MB`);
  return work;
}

/**
 * The bytes of several files, in the order of `names`, or the error of each that could not be had.
 * Each folder is decoded once, only as far as the last file wanted in it, so the files of a solid
 * archive cost one pass, not one pass each; and it is let go before the next folder is decoded.
 * A folder that fails is tried again one file at a time, so the files before the damage can still
 * be taken. Sizes are checked before any decoding: one file over 64 MB, one folder over 256 MB, or
 * more than WORK_LIMIT in all throws a SevenZipLimitError at once.
 */
export function unpack7zEach(bytes: Uint8Array, names: string[]): (Uint8Array | SevenZipError)[] {
  return guarded(() => {
    const { streams, entries } = readArchive(bytes);
    const wanted = names.map((name) => {
      const entry = entries.find((e) => e.name === name);
      if (entry === undefined) throw new SevenZipError(`7z archive has no file named "${name}"`);
      if (entry.stream >= 0) {
        const size = streams.subSize[entry.stream];
        if (size > LIMIT) throw new SevenZipLimitError(`7z archive declares ${mb(size)} MB of unpacked data; the limit is 64 MB`);
      }
      return { name, stream: entry.stream };
    });
    // How far each folder must be decoded, and the files wanted in it.
    const need = new Map<number, number>();
    for (const w of wanted) {
      if (w.stream < 0) continue;
      const f = streams.subFolder[w.stream];
      need.set(f, Math.max(need.get(f) ?? 0, streams.subOffset[w.stream] + streams.subSize[w.stream]));
    }
    for (const f of need.keys()) {
      const size = streams.folders[f].size;
      if (size > SOLID_LIMIT) throw new SevenZipLimitError(`7z archive declares ${mb(size)} MB of unpacked data; the limit is 256 MB`);
    }
    let work = checkedWork([...need.values()]);

    const out: (Uint8Array | SevenZipError)[] = wanted.map(() => new Uint8Array(0));
    const take = (folder: Uint8Array, at: number) => {
      const { name, stream } = wanted[at];
      const size = streams.subSize[stream];
      const offset = streams.subOffset[stream];
      if (offset + size > folder.length) return corrupt("a file lies outside its folder");
      const data = folder.slice(offset, offset + size);
      const crc = streams.subCrc[stream];
      if (crc >= 0 && crc32(data, 0, data.length) !== crc) return new SevenZipError(`7z archive is corrupt: CRC mismatch in "${name}"`);
      return data;
    };
    const failed = (e: unknown) =>
      e instanceof SevenZipError ? e : new SevenZipError(`7z archive could not be read: ${e instanceof Error ? e.message : String(e)}`);
    for (const [f, upTo] of need) {
      const here = wanted.flatMap((w, i) => (w.stream >= 0 && streams.subFolder[w.stream] === f ? [i] : []));
      try {
        const folder = decodeFolder(bytes, streams, f, upTo);
        for (const i of here) out[i] = take(folder, i);
      } catch (e) {
        if (e instanceof SevenZipLimitError) throw e;
        // Damaged somewhere: each file again, decoded only as far as itself, within the work left.
        const why = failed(e);
        for (const i of here) {
          const end = streams.subOffset[wanted[i].stream] + streams.subSize[wanted[i].stream];
          if (end >= upTo || work + end > WORK_LIMIT) {
            out[i] = why;
            continue;
          }
          work += end;
          try {
            out[i] = take(decodeFolder(bytes, streams, f, end), i);
          } catch (again) {
            out[i] = failed(again);
          }
        }
      }
    }
    return out;
  });
}
