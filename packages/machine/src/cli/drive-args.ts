// The command line of drive.ts, split into its options and its steps.
// Options (--rom, --state, --battery take a value; --no-sound does not) may come anywhere;
// everything else is a step, in order. Kept apart from drive.ts so it can be tested
// without a ROM or local/config.json.

export interface DriveArgs {
  rom?: string;
  state?: string;
  battery?: string;
  sound: boolean;
  steps: string[];
}

const WITH_VALUE = new Set(["--rom", "--state", "--battery"]);

export function parseDriveArgs(argv: readonly string[]): DriveArgs {
  const out: DriveArgs = { sound: true, steps: [] };
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i];
    if (WITH_VALUE.has(word)) {
      const value = argv[++i];
      if (value === undefined) throw new Error(`${word} needs a value`);
      if (word === "--rom") out.rom = value;
      else if (word === "--state") out.state = value;
      else out.battery = value;
    } else if (word === "--no-sound") out.sound = false;
    else out.steps.push(word);
  }
  return out;
}
