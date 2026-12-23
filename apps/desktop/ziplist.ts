// The list the Windows archiver (bsdtar) packs the download from, in mtree form: every file by name,
// with one fixed time. Without it each entry carries the build machine's clock and time zone.
import { readdirSync } from "node:fs";
import { relative } from "node:path";

/** 1 January 2026 00:00 UTC, in seconds. */
const TIME = 1767225600;

/** mtree writes a character outside plain letters, digits and `_ . / -` as a backslash and three octal digits. */
function quoted(name: string): string {
  // The archiver would read other letters in the PC's own code page and miss the file.
  if (/[^\x20-\x7e]/.test(name)) throw new Error(`only plain ASCII names can be packed: ${name}`);
  return name.replace(/[^\w./-]/g, (c) => `\\${c.charCodeAt(0).toString(8).padStart(3, "0")}`);
}

/** Every file under `folder`, sorted by name, each named from that folder. */
export function zipList(folder: string): string {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => relative(folder, `${f.parentPath}/${f.name}`).replaceAll("\\", "/"))
    .sort();
  const from = folder.replaceAll("\\", "/");
  return `#mtree\n${files.map((f) => `${quoted(f)} type=file mode=0644 time=${TIME} contents=${quoted(`${from}/${f}`)}\n`).join("")}`;
}
