// What the archive readers hand back, and the one kind of error they throw. Plain, browser and
// Node alike; nothing in packages/archive depends on the rest of the project.

/** One file taken out of an archive: its name inside the archive (folders included) and its bytes. */
export interface ArchiveEntry {
  name: string;
  bytes: Uint8Array;
}

/** An archive that cannot be read, with a plain sentence saying why (shown to the player as it is). */
export class ArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ArchiveError";
  }
}

/** Inflates raw deflate data (no zlib or gzip header) to exactly `size` bytes. */
export type InflateRaw = (data: Uint8Array, size: number) => Promise<Uint8Array>;
/** The same, at once (Node's zlib), for code that cannot wait. */
export type InflateRawSync = (data: Uint8Array, size: number) => Uint8Array;
