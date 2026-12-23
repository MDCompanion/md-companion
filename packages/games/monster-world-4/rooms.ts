// Area and room names for Monster World IV, keyed by the area ($CBB2) and room ($CBB4)
// words read from work RAM. Covers all 14 distinct playable areas in the room table.

const AREAS: Record<number, string> = {
  0: "Estafan",
  1: "Rapadagna City",
  4: "Royal Palace",
  5: "Altar Road",
  6: "Sky Castle Approach",
  7: "Stream Sanctuary Approach",
  8: "Handera Volcano Approach",
  10: "Ice Pyramid Approach",
  12: "Underground Fort",
  13: "Tower of Silence",
  14: "Stream Sanctuary",
  15: "Handera Volcano",
  16: "Sky Castle",
  17: "Ice Pyramid",
};

const ROOMS: Record<number, Record<number, string>> = {
  0: {
    0: "Estafan Village",
    1: "Asha’s house",
    2: "Clifftop",
    3: "Estafan Road · West",
    4: "Estafan Road · Mid",
    5: "Estafan Road · East",
    6: "Estafan Road · Save point",
    7: "Estafan Road · Gate",
    8: "Grandmother’s room",
  },
  1: {
    0: "Rapadagna · East Market",
    1: "Rapadagna · West Market",
    2: "Rapadagna · Upper Terrace",
    3: "Rapadagna · Castle Gate",
    4: "Rapadagna · Castle Courtyard",
    5: "Rapadagna · West Street",
    6: "Rapadagna · Elemental Gate Hall",
    7: "Rapadagna · Palace Steps",
    8: "Rapadagna · Central Square",
    9: "Rapadagna · Central Square",
    10: "Rapadagna · Castle Promenade",
    11: "Rapadagna · East Street",
    12: "Rapadagna · Lower Market",
    13: "Rapadagna · Upper Walk",
    14: "Rapadagna · Town Outskirts",
    15: "Rapadagna · South Street",
  },
  4: {
    0: "Royal Palace · Great Hall",
    1: "Royal Palace · Upper Hall",
    2: "Royal Palace · Entrance",
    3: "Royal Palace · West Wing",
    4: "Royal Palace · Gallery",
    5: "Royal Palace · Study",
    6: "Royal Palace · West Corridor",
    7: "Royal Palace · Side Chamber",
    8: "Royal Palace · Throne Hall",
    9: "Royal Palace · East Wing",
    10: "Royal Palace · Inner Hall",
    11: "Royal Palace · Lower Passage",
    12: "Royal Palace · Fort Entrance",
    13: "Royal Palace · Fort Entrance",
    14: "Royal Palace · Queen’s Wing",
    15: "Royal Palace · Secret Descent",
  },
  5: {
    0: "Altar Road · West",
    1: "Altar Road · Upper Path",
    2: "Altar of Courage",
    3: "Altar Road · Ridge",
    4: "Altar Road · Crossing",
    5: "Altar Road · Ruins",
    6: "Altar Road · Approach",
    7: "Altar Road · Shrine",
    8: "Altar Road · Outskirts",
  },
  6: {
    0: "Sky Castle Approach · West",
    1: "Sky Castle Approach · Summit",
    2: "Sky Castle Approach · Wind Gate",
    3: "Sky Castle Approach · Clouds",
  },
  7: {
    0: "Stream Sanctuary Approach · West",
    1: "Stream Sanctuary Approach · Bridge",
    2: "Stream Sanctuary Approach · Shallows",
    3: "Stream Sanctuary Approach · Falls",
    4: "Stream Sanctuary · Entrance",
    5: "Stream Sanctuary Approach · Cove",
    6: "Stream Sanctuary Approach · Moon Gate",
    7: "Stream Sanctuary Approach · Path",
    8: "Stream Sanctuary Approach · Shore",
    9: "Stream Sanctuary Approach · Crossing",
  },
  8: {
    0: "Handera Volcano Approach · West",
    1: "Handera Volcano Approach · Foothills",
    2: "Handera Volcano Approach · Slope",
    3: "Handera Volcano Approach · Ledge",
    4: "Handera Volcano Approach · Earth Gate",
    5: "Handera Volcano Approach · Ridge",
    6: "Handera Volcano Approach · Trail",
    7: "Handera Volcano Approach · Save point",
    8: "Handera Volcano · Entrance",
  },
  10: {
    0: "Ice Pyramid Approach · Dunes",
    1: "Ice Pyramid · Entrance",
    2: "Ice Pyramid Approach · Sun Gate",
    3: "Ice Pyramid Approach · Oasis",
    4: "Ice Pyramid Approach · Sands",
    5: "Ice Pyramid Approach · Ridge",
    6: "Ice Pyramid Approach · Crossing",
    7: "Ice Pyramid Approach · Basin",
  },
  12: {
    0: "Underground Fort · Entrance",
    1: "Underground Fort · Entry Hall",
    2: "Underground Fort · Inner Hall",
  },
  13: {
    0: "Tower of Silence · Entrance",
    1: "Tower of Silence · Save room",
    3: "Tower of Silence · Upper Save room",
    18: "Tower of Silence · Chamber",
  },
  14: {
    0: "Stream Sanctuary · Entrance",
    17: "Stream Sanctuary · Save room",
  },
  15: {
    0: "Handera Volcano · Entrance",
    2: "Handera Volcano · Save room",
    26: "Handera Volcano · Deep Save room",
  },
  16: {
    0: "Sky Castle · Entrance",
    1: "Sky Castle · Courtyard",
    14: "Sky Castle · Save room",
    20: "Sky Castle · Upper Save room",
  },
  17: {
    0: "Ice Pyramid · Entrance",
    28: "Ice Pyramid 2 · Save room",
    52: "Ice Pyramid 2 · Save room",
    69: "Ice Pyramid 3 · Save room",
    71: "Ice Pyramid 1 · Save room",
  },
};

export function areaName(area: number): string | null {
  return AREAS[area] ?? null;
}

export function roomName(area: number, room: number): string {
  const exact = ROOMS[area]?.[room];
  if (exact) return exact;
  const place = AREAS[area];
  if (place) return `${place} · Room ${room}`;
  return `Area ${area} · Room ${room}`;
}
