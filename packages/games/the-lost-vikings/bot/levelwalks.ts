// Spoilers for all 42 levels of The Lost Vikings.
// A short walk from the start of each level, by its password: frames, then the buttons held. They show
// what they can near the start with the camera moving; they do not play the levels to the end.
import type { Buttons } from "./firstlevels.ts";

const WALKS: Record<string, string> = {
  STRT: "4 Z, 110, 4 X, 110, 4 X, 110, 4 A, 40, 4 C, 40",
  GR8T: "24 Right, 30 Right+B, 20 Right, 20, 24 Right, 30 Right+B, 20 Right, 20, 150 Left, 8, 4 A, 40, 4 A, 40",
  TLPT: "20 Right, 20, 230 Down, 20, 90 Right, 20, 58 Left, 30, 230 Up, 20",
  GRND: "24 Right, 30 Right+B, 20 Right, 20, 4 X, 110, 4 Z, 110, 150 Left, 8, 24 Left, 30 Left+B, 20 Left, 20, 4 X, 110, 60 Left, 8, 4 C, 40, 4 C, 40, 300 Right, 8, 90 Up, 8, 24 Right, 30 Right+B, 20 Right, 20, 4 Z, 110, 24 Right, 30 Right+B, 20 Right, 20, 24 Right, 30 Right+B, 20 Right, 20, 30 Right+B, 30 Right, 30 Right+B, 30 Right, 20, 30 Left+B, 30 Left, 30 Left+B, 30 Left, 20, 24 Left, 30 Left+B, 20 Left, 20",
  LLM0: "150 Right, 8, 4 C, 40, 4 A, 40, 4 C, 40, 60 Right, 8, 60 Right, 8, 90 Up, 8, 300 Right, 8, 30 Right+B, 30 Right, 30 Right+B, 30 Right, 20, 4 A, 40, 30 Left+B, 30 Left, 30 Left+B, 30 Left, 20, 4 Y, 40, 4 A, 40, 4 A, 40",
  FL0T: "90 Up, 8, 24 Left, 30 Left+B, 20 Left, 20, 150 Right, 8, 60 Left, 8, 4 Y, 40, 4 Y, 40, 30 Left+B, 30 Left, 30 Left+B, 30 Left, 20, 24 Right, 30 Right+B, 20 Right, 20, 30 Right+B, 30 Right, 30 Right+B, 30 Right, 20, 4 A, 40, 4 C, 40, 24 Left, 30 Left+B, 20 Left, 20",
  TRSS: "24 Right, 30 Right+B, 20 Right, 20, 24 Right, 30 Right+B, 20 Right, 20, 4 X, 110, 24 Right, 30 Right+B, 20 Right, 20, 4 Y, 40, 300 Right, 8, 4 X, 110, 300 Right, 8, 4 Y, 40, 4 C, 40, 4 C, 40",
  PRHS: "150 Right, 8, 60 Left, 8, 60 Right, 8, 4 C, 40, 4 Y, 40, 30 Left+B, 30 Left, 30 Left+B, 30 Left, 20, 24 Right, 30 Right+B, 20 Right, 20, 200 Down, 8, 300 Right, 8, 150 Right, 8, 4 C, 40, 4 Y, 40, 4 Y, 40",
  CVRN: "150 Right, 8, 24 Right, 30 Right+B, 20 Right, 20, 150 Right, 8, 24 Left, 30 Left+B, 20 Left, 20, 4 A, 40, 4 A, 40, 30 Right+B, 30 Right, 30 Right+B, 30 Right, 20, 300 Left, 8, 300 Right, 8, 300 Right, 8, 4 C, 40, 4 A, 40, 4 Y, 40",
  BBLS: "24 Right, 30 Right+B, 20 Right, 20, 60 Left, 8, 4 C, 40, 4 C, 40, 24 Left, 30 Left+B, 20 Left, 20, 24 Right, 30 Right+B, 20 Right, 20, 60 Right, 8, 150 Right, 8, 60 Right, 8, 4 C, 40",
  TR33: "24 Right, 30 Right+B, 20 Right, 20, 60 Left, 8, 4 Y, 40, 4 A, 40, 24 Left, 30 Left+B, 20 Left, 20, 24 Right, 30 Right+B, 20 Right, 20, 24 Right, 30 Right+B, 20 Right, 20, 30 Right+B, 30 Right, 30 Right+B, 30 Right, 20",
  VLCN: "150 Right, 8, 24 Left, 30 Left+B, 20 Left, 20, 4 Y, 40, 4 Y, 40, 30 Left+B, 30 Left, 30 Left+B, 30 Left, 20, 60 Right, 8, 24 Right, 30 Right+B, 20 Right, 20, 200 Up, 8, 24 Right, 30 Right+B, 20 Right, 20, 150 Left, 8, 300 Right, 8, 4 Y, 40, 4 C, 40",
  QCKS: "24 Right, 30 Right+B, 20 Right, 20, 60 Right, 8, 150 Right, 8, 150 Right, 8, 150 Right, 8, 150 Right, 8, 4 Y, 40, 4 C, 40",
  PHR0: "24 Left, 30 Left+B, 20 Left, 20, 60 Right, 8, 4 A, 40, 4 C, 40, 24 Right, 30 Right+B, 20 Right, 20, 4 Y, 40, 4 A, 40, 4 A, 40",
  C1R0: "150 Left, 8, 4 Z, 110, 4 Y, 40, 24 Right, 30 Right+B, 20 Right, 20, 4 X, 110, 150 Left, 8, 60 Right, 8, 4 X, 110, 4 Y, 40, 4 Z, 110",
  SPKS: "24 Left, 30 Left+B, 20 Left, 20, 24 Right, 30 Right+B, 20 Right, 20, 60 Right, 8, 4 A, 40, 300 Right, 8, 300 Right, 8, 60 Right, 8, 4 A, 40",
  JMNN: "150 Right, 8, 60 Left, 8, 60 Left, 8, 4 A, 40, 4 A, 40, 30 Left+B, 30 Left, 30 Left+B, 30 Left, 20, 24 Right, 30 Right+B, 20 Right, 20, 24 Right, 30 Right+B, 20 Right, 20, 24 Right, 30 Right+B, 20 Right, 20, 4 A, 40, 24 Left, 30 Left+B, 20 Left, 20, 4 Y, 40",
  SNDS: "150 Right, 8, 24 Right, 30 Right+B, 20 Right, 20, 4 X, 110, 4 Z, 110, 150 Right, 8, 4 Z, 110, 4 C, 40, 4 X, 110, 60 Left, 8, 24 Right, 30 Right+B, 20 Right, 20, 150 Right, 8, 150 Right, 8, 4 A, 40",
  TMPL: "150 Right, 8, 150 Right, 8, 4 Z, 110, 4 X, 110, 24 Right, 30 Right+B, 20 Right, 20, 60 Left, 8, 4 C, 40, 4 C, 40",
  TTRS: "150 Right, 8, 24 Right, 30 Right+B, 20 Right, 20, 4 Z, 110, 4 C, 40, 4 C, 40, 300 Right, 8, 90 Up, 8, 300 Left, 8, 90 Up, 8, 60 Right, 8, 300 Right, 8",
  JLLY: "150 Right, 8, 24 Left, 30 Left+B, 20 Left, 20, 4 Y, 40, 24 Left, 30 Left+B, 20 Left, 20, 150 Right, 8, 90 Up, 8, 30 Right+B, 30 Right, 30 Right+B, 30 Right, 20, 30 Right+B, 30 Right, 30 Right+B, 30 Right, 20",
  PLNG: "24 Left, 30 Left+B, 20 Left, 20, 4 C, 40, 4 Y, 40, 24 Right, 30 Right+B, 20 Right, 20, 4 Y, 40, 4 C, 40, 4 Y, 40",
  BTRY: "150 Right, 8, 150 Left, 8, 24 Right, 30 Right+B, 20 Right, 20, 24 Right, 30 Right+B, 20 Right, 20, 90 Up, 8, 150 Right, 8, 150 Left, 8, 150 Right, 8, 24 Left, 30 Left+B, 20 Left, 20, 4 Z, 110, 4 X, 110, 150 Left, 8, 150 Left, 8",
  JNKR: "24 Left, 30 Left+B, 20 Left, 20, 4 Y, 40, 24 Right, 30 Right+B, 20 Right, 20, 60 Right, 8, 90 Down, 8, 90 Up, 8, 4 Y, 40, 4 A, 40, 200 Down, 8, 150 Right, 8, 4 X, 110, 60 Right, 8, 4 Y, 40, 4 Y, 40, 4 A, 40",
  RVTS: "24 Left, 30 Left+B, 20 Left, 20, 60 Right, 8, 4 A, 40, 4 A, 40, 30 Right+B, 30 Right, 30 Right+B, 30 Right, 20, 24 Left, 30 Left+B, 20 Left, 20, 24 Left, 30 Left+B, 20 Left, 20, 4 C, 40, 4 A, 40, 4 A, 40",
  CBLT: "60 Right, 8, 60 Left, 8, 24 Right, 30 Right+B, 20 Right, 20, 90 Down, 8, 24 Left, 30 Left+B, 20 Left, 20, 200 Up, 8, 4 Z, 110, 24 Right, 30 Right+B, 20 Right, 20, 4 A, 40, 4 A, 40, 60 Left, 8",
  H0PP: "24 Right, 30 Right+B, 20 Right, 20, 60 Left, 8, 4 C, 40, 4 A, 40, 24 Right, 30 Right+B, 20 Right, 20, 30 Left+B, 30 Left, 30 Left+B, 30 Left, 20, 4 C, 40, 24 Left, 30 Left+B, 20 Left, 20",
  SMRT: "150 Left, 8, 24 Right, 30 Right+B, 20 Right, 20, 24 Right, 30 Right+B, 20 Right, 20, 24 Right, 30 Right+B, 20 Right, 20, 24 Left, 30 Left+B, 20 Left, 20, 4 A, 40, 4 A, 40, 60 Right, 8, 90 Up, 8, 24 Left, 30 Left+B, 20 Left, 20, 30 Right+B, 30 Right, 30 Right+B, 30 Right, 20, 30 Right+B, 30 Right, 30 Right+B, 30 Right, 20, 24 Left, 30 Left+B, 20 Left, 20, 4 A, 40, 4 Y, 40, 4 C, 40",
  V8TR: "150 Right, 8, 4 Z, 110, 4 C, 40, 4 C, 40, 300 Right, 8, 4 A, 40, 4 Y, 40, 4 A, 40",
  NFL8: "150 Right, 8, 4 C, 40, 4 A, 40, 30 Right+B, 30 Right, 30 Right+B, 30 Right, 20, 4 A, 40, 4 A, 40",
  WKYY: "150 Right, 8, 24 Left, 30 Left+B, 20 Left, 20, 24 Right, 30 Right+B, 20 Right, 20, 4 A, 40, 4 C, 40, 150 Right, 8, 4 A, 40, 4 C, 40, 4 Y, 40",
  CMB0: "24 Right, 30 Right+B, 20 Right, 20, 150 Left, 8, 150 Right, 8, 24 Right, 30 Right+B, 20 Right, 20, 4 C, 40",
  "8BLL": "24 Left, 30 Left+B, 20 Left, 20, 90 Up, 8, 24 Left, 30 Left+B, 20 Left, 20, 4 A, 40, 60 Right, 8, 4 A, 40, 4 Y, 40",
  TRDR: "60 Left, 8, 4 C, 40, 90 Down, 8, 60 Right, 8, 60 Left, 8, 4 C, 40, 24 Left, 30 Left+B, 20 Left, 20, 4 A, 40, 4 A, 40, 4 C, 40",
  FNTM: "150 Left, 8, 4 Z, 110, 150 Left, 8, 4 A, 40, 150 Left, 8, 30 Left+B, 30 Left, 30 Left+B, 30 Left, 20, 60 Left, 8",
  WRLR: "150 Right, 8, 4 X, 110, 4 Z, 110, 4 A, 40, 4 Y, 40, 24 Left, 30 Left+B, 20 Left, 20, 150 Left, 8, 150 Right, 8",
  PDDY: "24 Right, 30 Right+B, 20 Right, 20, 24 Left, 30 Left+B, 20 Left, 20, 4 C, 40, 90 Up, 8, 150 Right, 8, 150 Right, 8, 4 Z, 110, 4 X, 110, 24 Left, 30 Left+B, 20 Left, 20, 4 Z, 110, 4 C, 40, 150 Right, 8, 60 Left, 8, 4 A, 40, 4 A, 40",
  TRPD: "150 Left, 8, 4 X, 110, 4 Z, 110, 4 Y, 40, 4 C, 40",
  TFFF: "24 Right, 30 Right+B, 20 Right, 20, 24 Right, 30 Right+B, 20 Right, 20, 24 Left, 30 Left+B, 20 Left, 20, 60 Right, 8, 4 Z, 110, 4 C, 40, 60 Right, 8, 4 C, 40, 150 Right, 8, 30 Left+B, 30 Left, 30 Left+B, 30 Left, 20, 4 C, 40",
  FRGT: "60 Right, 8, 150 Left, 8, 60 Right, 8, 4 A, 40, 4 Y, 40, 24 Left, 30 Left+B, 20 Left, 20, 24 Right, 30 Right+B, 20 Right, 20, 4 C, 40",
  "4RN4": "150 Right, 8, 24 Left, 30 Left+B, 20 Left, 20, 4 Z, 110, 4 C, 40, 4 Y, 40",
  MSTR: "60 Right, 8, 150 Right, 8, 4 C, 40, 4 Y, 40, 30 Right+B, 30 Right, 30 Right+B, 30 Right, 20, 150 Right, 8, 24 Right, 30 Right+B, 20 Right, 20, 60 Left, 8, 300 Right, 8, 300 Right, 8, 4 C, 40",
};

export function levelWalk(password: string): Buttons {
  return WALKS[password].split(", ").map((part) => {
    const [frames, buttons = ""] = part.split(" ");
    return [Number(frames), buttons];
  });
}
