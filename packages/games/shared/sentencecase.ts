// Text from a game whose font has capitals only, made easy to read: sentence case. Pure, so the
// same file runs in the page and in Node (tests).
//
// The first letter of each sentence is a capital and the rest is lower case, except for:
// - "I" on its own (and I'm, I'll, I've, I'd);
// - names the caller knows (people, ships, places, races: whatever the game's own data names),
//   given in the form to show ("Kirk", or "KIRK", which is shown as "Kirk"); a name of several
//   words is matched as a whole;
// - anything with a digit in it ("123,45", "M3", "4X"), but ordinal endings go lower ("12th");
// - Roman numerals of two letters or more ("II", "IV");
// - a compass letter before a number ("N 12");
// - initials with points ("M.U."), which do not end a sentence either.
// A number at the start of a sentence (a date, a list's "1.") leaves the capital to the word after it.
// A sentence ends at ".", "!" or "?" (and any closing quotes after it) followed by a space, a
// line break or the end; not at "..." and not after a known abbreviation ("Mr.", "e.g."). An
// opening quote starts a sentence too. Text that already holds a lower-case letter is the
// game's (or someone's) own mixed case and comes back unchanged.

/** Abbreviations that do not end a sentence, in the form to show them. */
const ABBREVIATIONS: Record<string, string> = {
  MR: "Mr",
  MRS: "Mrs",
  DR: "Dr",
  ST: "St",
  MT: "Mt",
  VS: "vs",
  CAPT: "Capt",
  LT: "Lt",
  CMDR: "Cmdr",
  SGT: "Sgt",
  "E.G": "e.g",
  "I.E": "i.e",
};
const PRONOUN_I = new Set(["I", "I'M", "I'LL", "I'VE", "I'D", "I’M", "I’LL", "I’VE", "I’D"]);
const ROMAN = /^(?=[IVX]{2,}$)X{0,3}(?:IX|IV|V?I{0,3})$/;
const ORDINAL = /^(\d+)(ST|ND|RD|TH)$/;
const OPEN_QUOTES = new Set(['"', "“", "‘", "«"]);
const CLOSE_QUOTES = new Set(['"', "”", "’", "'", "»", ")"]);
/** A word: letters and digits, with apostrophes and inner points ("E.G") inside it. */
const WORD = /[A-Za-z0-9]+(?:['’.][A-Za-z0-9]+)*/g;

/** A name in capitals with a capital to each word: "STAR RIDER" as "Star Rider", "NOVA II" as "Nova II", "U.S.S. KIRK'S" as "U.S.S. Kirk's". */
export function titleCase(name: string): string {
  return name
    .toLowerCase()
    .replace(
      /(^|[\s\-.])([a-z]+)/g,
      (_, a: string, w: string) => a + (ROMAN.test(w.toUpperCase()) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)),
    )
    .replace(/\b([A-HJ-Z]['’])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase()); // a capital after an apostrophe only when one letter other than I stands before it ("O'Brien", "D'Arcy"; not "Don't", "Kirk's")
}

/** "KIRK" and "kirk" as "Kirk"; a name with a lower-case letter already is kept as given. */
function nameForm(name: string): string {
  return /[a-z]/.test(name) ? name : titleCase(name);
}

/** The known names, by their capitals, split into words as the text is (`WORD`), with what lies between them; longest first. */
function nameTable(names: Iterable<string>): { words: string[]; gaps: string[]; form: string[] }[] {
  const seen = new Map<string, string>();
  for (const raw of names) {
    const name = String(raw).trim().replace(/\s+/g, " ");
    if (!name || !/[A-Za-z]/.test(name)) continue;
    const key = name.toUpperCase();
    if (!seen.has(key) || /[a-z]/.test(name)) seen.set(key, nameForm(name));
  }
  const split = (text: string) => {
    const found = [...text.matchAll(WORD)];
    return { words: found.map((m) => m[0]), gaps: found.slice(1).map((m, j) => text.slice(found[j].index! + found[j][0].length, m.index)) };
  };
  return [...seen]
    .map(([key, form]) => ({ ...split(key), form: split(form).words }))
    .filter((n) => n.words.length > 0 && n.form.length === n.words.length)
    .sort((a, b) => b.words.length - a.words.length);
}

/** True when the text between two words ends a sentence: a stop, any closing quotes, then white space. */
function endsSentence(between: string, before: string): boolean {
  const t = between.replace(/\s+$/, "");
  if (t.length === between.length) return false;
  let j = t.length;
  while (j > 0 && CLOSE_QUOTES.has(t[j - 1])) j--;
  const stop = t[j - 1];
  if (stop !== "." && stop !== "!" && stop !== "?") return false;
  if (stop === "." && t[j - 2] === ".") return false; // "..." goes on
  if (stop === "." && j === 1 && (ABBREVIATIONS[before.toUpperCase()] !== undefined || /^[A-Z](?:\.[A-Z])+$/i.test(before))) return false;
  return true;
}

/**
 * The text in sentence case. `names` are the proper nouns to keep (each in the form to show, or
 * in capitals to be shown with a capital first letter). Text with any lower-case letter is
 * returned as it is.
 */
export function sentenceCase(text: string, names: Iterable<string> = []): string {
  if (!text || /[a-z]/.test(text) || !/[A-Z]/.test(text)) return text;
  const table = nameTable(names);
  const words: { at: number; word: string }[] = [];
  for (const m of text.matchAll(WORD)) words.push({ at: m.index!, word: m[0] });
  const out: string[] = [];
  let pos = 0;
  let start = true;
  let i = 0;
  while (i < words.length) {
    const w = words[i];
    const between = text.slice(pos, w.at);
    if (i > 0 && endsSentence(between, words[i - 1].word)) start = true;
    // An opening quote right before the word starts a sentence ("He said, "come in."" reads as "Come in.").
    if (
      between.length > 0 &&
      OPEN_QUOTES.has(between[between.length - 1]) &&
      (between.length === 1 || /[\s(]/.test(between[between.length - 2]) || i === 0)
    )
      start = true;
    out.push(between);
    // A known name, of one word or several, with the same marks between its words ("NOVA-II", "U.S.S. KIRK").
    let matched = 0;
    for (const n of table) {
      const k = n.words.length;
      if (i + k > words.length) continue;
      let ok = true;
      for (let j = 0; j < k && ok; j++) {
        const word = words[i + j].word.toUpperCase();
        const bare = word.replace(/['’](S|)$/, "");
        if (j > 0 && text.slice(words[i + j - 1].at + words[i + j - 1].word.length, words[i + j].at) !== n.gaps[j - 1]) ok = false;
        else if (word !== n.words[j] && !(j === k - 1 && bare === n.words[j])) ok = false;
      }
      if (!ok) continue;
      for (let j = 0; j < k; j++) {
        const word = words[i + j].word;
        if (j > 0) out.push(n.gaps[j - 1]);
        out.push(n.form[j] + word.slice(n.words[j].length).toLowerCase());
      }
      matched = k;
      break;
    }
    if (matched) {
      const last = words[i + matched - 1];
      pos = last.at + last.word.length;
      i += matched;
      start = false;
      continue;
    }
    out.push(caseWord(w.word, start, words[i + 1] && text.slice(w.at + w.word.length, words[i + 1].at) === " " ? words[i + 1].word : ""));
    pos = w.at + w.word.length;
    // A number at the start of a sentence (a date, a list's "1") leaves the capital to the next word.
    if (!/^[\d,.]+$/.test(w.word) && !/^\d+-/.test(text.slice(w.at))) start = false;
    i++;
  }
  out.push(text.slice(pos));
  return out.join("");
}

/** One word that is not a known name. */
function caseWord(word: string, start: boolean, next: string): string {
  const upper = word.toUpperCase();
  if (PRONOUN_I.has(upper)) return "I" + word.slice(1).toLowerCase();
  const ordinal = ORDINAL.exec(upper);
  if (ordinal) return ordinal[1] + ordinal[2].toLowerCase();
  if (/\d/.test(word)) return word;
  // Initials with points ("M.U", as in "M.U."), but not the Latin abbreviations.
  if (/^[A-Z](?:\.[A-Z])+$/i.test(word) && ABBREVIATIONS[upper] === undefined) return upper;
  if (ROMAN.test(upper)) return upper;
  if (/^[NSEW]$/.test(upper) && /^\d/.test(next)) return upper;
  const abbreviation = ABBREVIATIONS[upper];
  if (abbreviation !== undefined) return start ? abbreviation[0].toUpperCase() + abbreviation.slice(1) : abbreviation;
  const lower = word.toLowerCase();
  return start ? lower[0].toUpperCase() + lower.slice(1) : lower;
}

/** True when `query` is found in `text` whatever the case of either (search matches the game's form and the readable one). */
export function includesAnyCase(text: string, query: string): boolean {
  return text.toUpperCase().includes(query.toUpperCase());
}

/** A line that opens an item of a numbered list: "1. ", "2) ", "12. " (not a date or a number in a sentence). */
const ITEM = /^\s*\d{1,2}[.)]\s+\S/;

/**
 * The lines a game showed as one message, joined into paragraphs for reading: each numbered item
 * ("1. ...", "2. ...") starts a new paragraph; what follows the last item stays with it (nothing
 * in the text says where a list ends). One lone "1." is not a list: the lines are then one
 * paragraph. The lines themselves are not changed.
 */
export function paragraphs(lines: readonly string[]): string[] {
  const items = lines.filter((l) => ITEM.test(l)).length;
  if (items < 2) return [lines.join(" ")];
  const out: string[] = [];
  let now: string[] = [];
  for (const line of lines) {
    if (ITEM.test(line) && now.length) {
      out.push(now.join(" "));
      now = [];
    }
    now.push(line.trim());
  }
  if (now.length) out.push(now.join(" "));
  return out;
}
