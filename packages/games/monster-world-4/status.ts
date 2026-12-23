import { u16, u32 } from "../shared/bytes.ts";
import { roomName } from "./rooms.ts";

// Descriptive English labels in menu index order. The three equipment bytes
// already include their category offsets. The medicine has a slot of its own.
const blades = ["Starter", "Khan", "Shah", "Cyrus", "Caliph", "Ishtar", "Babel", "Legend"];
const shields = ["Basic", "Fire", "Lightning", "Ice", "Steel", "Rainbow", "Magic", "Legend"];
const armour = ["Traveller", "Warrior", "Knight", "Hero", "Legend", "Debug", "Debug", "Debug"];
const items = [
  "Healing herb",
  "Medicine",
  "Genie's lamp",
  "Companion egg",
  "Crystal of courage",
  "Door key",
  "Explosive",
  "Empty pail",
  "Water pail",
  "Gold ingot",
  "Statue 1",
  "Statue 2",
  "Statue 3",
  "Statue 4",
  "Statue 5",
  "Dungeon map",
  "Earth medal",
  "Moon medal",
  "Sun medal",
  "Wind medal",
  "Flying carpet",
];

export function inventory(ram: Uint8Array) {
  const hearts = u16(ram, 0xda76),
    capacity = u16(ram, 0xda74),
    red = u16(ram, 0xda78),
    blue = u16(ram, 0xda7a);
  const sword = blades[ram[0xde24]],
    shield = shields[ram[0xde25] - 8],
    armor = armour[ram[0xde26] - 16];
  if (!sword || !shield || !armor || !red || red + blue !== capacity || hearts > capacity) return null;
  const carried: string[] = [];
  for (const id of ram.subarray(0xde1a, 0xde24)) {
    if (id !== 0xff) carried.push(items[id - 0x1b] ?? `Item ${id}`);
  }
  return {
    hearts,
    capacity,
    red,
    blue,
    drops: u16(ram, 0xda7c),
    gold: u32(ram, 0xda7e),
    sword,
    shield,
    armor,
    medicine: !!ram[0xdaa8],
    carried,
  };
}

export function room(ram: Uint8Array) {
  const area = u16(ram, 0xcbb2),
    number = u16(ram, 0xcbb4);
  const width = (u16(ram, 0xc72e) - 0xfff) / 16,
    height = (u16(ram, 0xc730) - 0xfff) / 16;
  const stride = 8 << ram[0xc717];
  const x = u16(ram, 0xa122) - 4096,
    y = u16(ram, 0xa226) - 4096;
  const left = u16(ram, 0xc73a) - 4096,
    top = u16(ram, 0xc746) - 4096;
  // Check the foreground pointer and padded size before using the layout. During
  // door changes the script can select a new room while the old layer is still up.
  if (
    ram[0xc716] !== 0xc0 ||
    ram[0x96c1] !== 0 ||
    (ram[0x9f1a] & 0xc0) !== 0xc0 ||
    u32(ram, 0xc722) !== 0xffff0000 ||
    area !== u16(ram, 0xcbb6) ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    ram[0xc717] > 7 ||
    width > stride ||
    stride * height > 8192 ||
    x < 0 ||
    y < 0 ||
    x >= width * 16 ||
    y >= height * 16
  )
    return null;
  const name = roomName(area, number);
  return { name, key: area * 65536 + number, width, height, stride, x, y, left, top, playing: ram[0x9f1a] === 0xc0 };
}
