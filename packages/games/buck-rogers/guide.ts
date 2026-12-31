// Buck Rogers: Countdown to Doomsday: the two choices for the map panel, and the guide notes, in our
// own words. It holds spoilers; a note reaches the player only at the level they chose. Pure.
//
// The first two areas were walked in the running game: the squares below were stepped on and the scene
// met there was compared with the note. The notes of the others come from the game's own scripts and
// maps, unpacked by its own loader: which square runs which scene, and what that scene does. The same
// reading gives every square of the two walked areas. The full layout is offered for the walked areas only.

import type { PanelDisplaySetting } from "../../companion-kit/src/pagepanels.ts";

export type Layer = "explored" | "full";
export type NoteLevel = "off" | "seen" | "hints" | "full";

/** The player's choices: two settings, each by itself (kept by the player's menu under these keys). */
export const choices: { map: Layer; notes: NoteLevel } = { map: "explored", notes: "off" };

export const DISPLAY_SETTINGS: readonly PanelDisplaySetting[] = [
  {
    key: "buck-rogers.map",
    label: "Map",
    normal: "explored",
    choices: [
      { value: "explored", label: "Explored" },
      { value: "full", label: "Full layout" },
    ],
    hint: () => "Explored tracks your steps. Full layout reveals the current floor where available, without marking it visited.",
    changed: (v) => {
      choices.map = v === "full" ? "full" : "explored";
    },
  },
  {
    key: "buck-rogers.notes",
    label: "Guide notes",
    normal: "off",
    choices: [
      { value: "off", label: "Off" },
      { value: "seen", label: "Seen" },
      { value: "hints", label: "Hints" },
      { value: "full", label: "Full (spoilers)" },
    ],
    hint: () => "Seen covers places you visited. Choose Hints for clues elsewhere or Full for locations and solutions.",
    changed: (v) => {
      choices.notes = v === "seen" || v === "hints" || v === "full" ? v : "off";
    },
  },
];

export interface Note {
  x: number;
  y: number;
  /** What the place is, for a player who has been there or asked for everything. */
  name: string;
  /** The plain note. */
  full: string;
  /** For a player who has been there and has not asked for more: only what is met on that very square. Absent when `full` says no more than that. */
  seen?: string;
  /** A nudge that names no answer; absent for a place not worth one. */
  hint?: string;
}

/** The areas whose layout was compared with the running game. */
const LAYOUTS = new Set(["10", "11"]);

/** The map's number (with the site's, in the asteroid belt) to its notes. */
const NOTES: Record<string, readonly Note[]> = {
  // Chicagorg spaceport.
  "10": [
    {
      x: 13,
      y: 9,
      name: "Staff door",
      full: "The missile controls are behind it. Heal and ready weapons first: a squad waits inside.",
      seen: "A sign says it is for authorised staff only.",
      hint: "One door in the east building is meant for staff alone. Rest before you open it.",
    },
    {
      x: 14,
      y: 9,
      name: "Missile controls",
      full: "Terrines attack at once, then a technician works on at the panel. Charge him: shooting can wreck the panel. Then someone who can stand must smother his grenade, or the base is lost.",
      seen: "The panel for the missiles, held by Terrines.",
      hint: "The panel matters more than the man beside it.",
    },
    {
      x: 1,
      y: 14,
      name: "Wounded officer",
      full: "He says the manual missile controls are to the east.",
      hint: "Someone in the west building knows where to go next.",
    },
    { x: 1, y: 13, name: "Canteen", full: "Three Terrines lie in ambush." },
    {
      x: 11,
      y: 10,
      name: "West door of the east building",
      full: "Terrines attack from this doorway and the fight fuses it shut. Go round by the south corridor.",
      seen: "Terrines attack from this doorway.",
    },
    {
      x: 4,
      y: 10,
      name: "Door of the west building",
      full: "Two recruits lie here. This is the way in to both buildings: a corridor along the south joins them.",
      seen: "Two recruits lie here, shot as they tried to get in.",
    },
    { x: 1, y: 10, name: "Shocked recruit", full: "An orderly looks after him. Nothing to do here." },
    { x: 13, y: 14, name: "Ward", full: "Full of wounded. The orderly sends you out." },
    { x: 10, y: 14, name: "Behind the waiting room", full: "Only the dead." },
    { x: 6, y: 7, name: "Fuel monitors", full: "The fuel tanks have been hit. Nothing to do here." },
    { x: 10, y: 5, name: "Garage", full: "Empty but for the dead." },
    { x: 10, y: 7, name: "Fire station", full: "Wrecked. Nothing to do here." },
  ],
  // Salvation III.
  "11": [
    {
      x: 1,
      y: 2,
      name: "Headquarters",
      full: "Carlton Turabian gives the next mission and the staff train anyone ready for a new level. There is no launch before a new briefing.",
      seen: "Carlton Turabian gives the missions, and the staff train the team.",
      hint: "No launch without orders.",
    },
    { x: 3, y: 0, name: "Depot", full: "Buy and sell weapons and armour." },
    { x: 6, y: 0, name: "Medical", full: "Heals the whole team." },
    { x: 9, y: 0, name: "Lounge", full: "Mingle to hear rumours." },
    { x: 12, y: 2, name: "Rocket bay", full: "Launch from here." },
    { x: 6, y: 3, name: "Closed door", full: "The rest of the station is off limits." },
  ],
  // The derelict ship: decks 1 and 2 in the north, 3 to 5 below them, 6 in the south.
  "20": [
    {
      x: 13,
      y: 5,
      name: "Body with one arm",
      full: "Its recorder and the tapes in the rooms round it tell what went wrong. One of them gives a name and a number that open the robot surgeon.",
      seen: "A body with a recorder. Bits of its tape float in the rooms round it.",
      hint: "The tapes on the arrival deck hold a name worth remembering.",
    },
    {
      x: 12,
      y: 7,
      name: "Tape of a doctor",
      full: "Doctor Williams reads out a number: the robot surgeon on deck 4 accepts it.",
      seen: "A tape on which Doctor Williams gives a number.",
    },
    {
      x: 11,
      y: 7,
      name: "Air pumps",
      full: "Join the argon tank to the pumps here.",
      seen: "The room where the ship's air is sampled.",
      hint: "One room on the arrival deck feeds air to the whole ship.",
    },
    {
      x: 11,
      y: 1,
      name: "Garden",
      full: "A plant sings the team to sleep. Attack it and free the member: to watch or to flee kills everyone.",
      seen: "A garden that makes you drowsy.",
      hint: "Do not stand and watch in the garden.",
    },
    { x: 15, y: 3, name: "Turret controls", full: "Switched off. Nothing to do here." },
    {
      x: 7,
      y: 6,
      name: "Equipment store",
      full: "The argon tank is here, once Scot has told you to look for one.",
      seen: "A store full of equipment.",
      hint: "Something in the lowest deck's store is worth a second visit.",
    },
    {
      x: 7,
      y: 3,
      name: "Engine controls",
      full: "Undo the override here. A good pilot does it best. Then stand, do not run.",
      seen: "The engines are off, and their controls are here.",
    },
    { x: 9, y: 9, name: "Mess hall", full: "RAM's crew made a stand here. Only the dead." },
    {
      x: 10,
      y: 12,
      name: "Folder",
      full: "Says the creatures leave parasites as they move. A member whose head aches has one.",
      seen: "A folder about the creatures and their parasites.",
    },
    { x: 8, y: 12, name: "Diary", full: "Scot's odd behaviour, told by one of the crew." },
    {
      x: 6,
      y: 12,
      name: "Log",
      full: "Vilnikov's log: his name also opens the robot surgeon.",
      seen: "A log with the name Vilnikov and a number.",
      hint: "The dead on deck 3 hold more than one key.",
    },
    {
      x: 5,
      y: 10,
      name: "Medical lab",
      full: "Take the small computer: Scot needs what is in it. Poison antidotes lie beside it.",
      seen: "A small computer stands on a table here.",
      hint: "Scot needs records from the doctors' rooms.",
    },
    {
      x: 4,
      y: 10,
      name: "Robot surgeon",
      full: "It removes parasites and heals the team. Say Vilnikov or Williams once you know the name. Conchitez is dead: the surgeons attack.",
      seen: "Robot surgeons that ask for a number.",
      hint: "The surgeon knows who is dead.",
    },
    {
      x: 0,
      y: 10,
      name: "Life signs",
      full: "It counts what is alive on each deck. A creature comes from the shaft if you watch.",
      seen: "A station that counts what is alive aboard.",
    },
    { x: 3, y: 8, name: "Tool room", full: "A hiding place is off to one side, with a doctor's last log." },
    {
      x: 13,
      y: 10,
      name: "Security console",
      full: "A rogue can shut the robots down. A failure brings six of them.",
      seen: "The console of the ship's security.",
      hint: "A rogue has work on deck 5.",
    },
    {
      x: 13,
      y: 8,
      name: "Scot",
      full: "A hologram who helps from here on. Join him to the next console.",
      seen: "Scot, a digital person, is shut in this console.",
    },
    {
      x: 14,
      y: 8,
      name: "Main computer",
      full: "Join Scot's console to this one. Come back with the records.",
      seen: "A fine computer, oddly joined to the next.",
    },
    { x: 3, y: 14, name: "Approach to the controls", full: "Five creatures attack here." },
    {
      x: 2,
      y: 13,
      name: "Control room",
      full: "Stops the countdown. Then shoot the creature in the airlock at once.",
      seen: "The ship's control room.",
    },
  ],
  // The mined asteroid.
  "23": [
    { x: 3, y: 6, name: "Bunks", full: "A note signed by Talon: the cylinders are his." },
    { x: 5, y: 3, name: "Dying miner", full: "He says Talon betrayed them." },
    { x: 4, y: 4, name: "Radio room", full: "Five creatures attack from every side." },
    {
      x: 7,
      y: 8,
      name: "Nest",
      full: "Five creatures guard it. There are credits inside.",
      seen: "A nest of things lashed together, guarded by creatures.",
    },
    {
      x: 9,
      y: 4,
      name: "Explosives",
      full: "Eight explosive grenades. Set the last charge to 30 or more and walk straight back to the ship.",
      seen: "A store of explosives and empty cylinders.",
      hint: "What you find in the far east can end this place.",
    },
    { x: 0, y: 6, name: "Airlock", full: "Creatures try to take the ship as you leave." },
  ],
  // The asteroid base near Ceres.
  "30": [
    {
      x: 5,
      y: 2,
      name: "RAM official",
      full: "He takes you for experts. Bluff with your best talker and the guards let you by all through the base.",
      seen: "An official who waits for some experts.",
      hint: "The welcome at the dock is worth a lie.",
    },
    { x: 2, y: 2, name: "Briefing room", full: "Children are trapped below. The lift is to the south." },
    {
      x: 1,
      y: 13,
      name: "Last guard",
      full: "If your bluff held he gives demolition charges, a rope, antidotes and a grenade.",
      seen: "A guard who hands out equipment.",
      hint: "Do not fight your way to the lift: someone there has gifts.",
    },
    {
      x: 2,
      y: 15,
      name: "Lift down",
      full: "It is blown up behind you. The way back is by rope, further east.",
      seen: "The lift to the lower level.",
    },
    {
      x: 4,
      y: 14,
      name: "Poisoned workers",
      full: "Your best medic can save them: much experience, and more at the dock.",
      seen: "Workers lie poisoned here.",
    },
    {
      x: 14,
      y: 11,
      name: "Jim's grandfather",
      full: "He joins the children. More experience at the dock.",
      seen: "An old man with a pistol.",
    },
    { x: 3, y: 6, name: "Medical office", full: "Heals the team." },
    {
      x: 3,
      y: 10,
      name: "Left behind",
      full: "Stun and dazzle grenades, a mini grenade and an ECM package.",
      seen: "Some equipment was left here.",
    },
    { x: 15, y: 10, name: "Spilled cart", full: "Two mist grenades, two antidotes and a rope.", seen: "A spilled cart." },
    { x: 9, y: 2, name: "Evacuation control", full: "Four guards. A map of the danger; nothing to take." },
    {
      x: 13,
      y: 4,
      name: "Power room",
      full: "With a sharp eye you can cut the robot guards' power here.",
      seen: "A room of displays.",
      hint: "Someone who notices things can switch the robots off.",
    },
    { x: 12, y: 5, name: "Personnel office", full: "The laser team has moved to Gradivus Mons." },
    {
      x: 13,
      y: 0,
      name: "Children's ship",
      full: "Bring the children here before you leave: more for each you saved.",
      seen: "The dock of the relief ship.",
    },
  ],
  // Its lower level.
  "31": [
    { x: 5, y: 12, name: "Barricaded lab", full: "A demolition charge opens it.", seen: "A barricaded door." },
    { x: 6, y: 14, name: "Laser plans", full: "Plans for a very strong laser." },
    { x: 5, y: 15, name: "Small laser", full: "It cuts rock. A test of what is to come." },
    {
      x: 7,
      y: 9,
      name: "The children",
      full: "They come with you. Creatures hear them when you hide.",
      seen: "The children hide here.",
      hint: "Look for the children in the middle of the south half.",
    },
    {
      x: 4,
      y: 6,
      name: "Room of mirrors",
      full: "A keycard for the computer lies here.",
      seen: "A room full of mirrors.",
      hint: "One keycard is lost among mirrors.",
    },
    {
      x: 12,
      y: 12,
      name: "Lab under attack",
      full: "Six creatures. Jim finds his father's card here if you have none.",
      seen: "Creatures search this lab.",
    },
    {
      x: 4,
      y: 10,
      name: "Notepad",
      full: "The password for the computer is on it: DNA.",
      seen: "A notepad with notes on a laser and the letters DNA.",
      hint: "The password is written down in the west.",
    },
    {
      x: 12,
      y: 10,
      name: "Rabbits",
      full: "Six creatures attack. Saving the rabbits pays now and at the dock.",
      seen: "A lab full of caged rabbits.",
    },
    { x: 9, y: 7, name: "Lost sappers", full: "Two demolition charges." },
    {
      x: 6,
      y: 0,
      name: "Base computer",
      full: "Put in the keycard and say DNA. A good programmer can do without, once.",
      seen: "The base's computer. It wants a card and a password.",
    },
    {
      x: 9,
      y: 15,
      name: "Broken lift",
      full: "Climb out here by rope. Jim has one if you do not.",
      seen: "A broken lift. The way up is by rope.",
      hint: "The way out is in the south, and you need something to climb.",
    },
  ],
  // Talon's cruiser.
  "32": [
    {
      x: 5,
      y: 5,
      name: "Hidden bag",
      full: "Two demolition charges, an ECM package and two stun grenades, once your friend is with you.",
      seen: "Some equipment was hidden here.",
    },
    {
      x: 3,
      y: 1,
      name: "Clinic",
      full: "Reprogram the machine first, or it calls ten pirates and breaks. Then it heals the team.",
      seen: "A healing machine that knows its own crew.",
      hint: "Do not lie down in the clinic before it knows you.",
    },
    { x: 1, y: 1, name: "Medical store", full: "Two poison antidotes." },
    { x: 10, y: 5, name: "Mess", full: "Ten pirates." },
    {
      x: 12,
      y: 4,
      name: "Galley",
      full: "Blow it up with a demolition charge: the guards in engineering and on the bridge thin out. Much experience.",
      seen: "The ship's galley.",
      hint: "A bang in the kitchen would draw the crew away.",
    },
    {
      x: 10,
      y: 1,
      name: "Talon's rooms",
      full: "The door is trapped: let your friend open it, or your best at security.",
      seen: "The door to Talon's rooms is trapped.",
    },
    {
      x: 8,
      y: 3,
      name: "Armoury",
      full: "Seven pirates, then more weapons and armour than you can carry.",
      seen: "The ship's armoury.",
      hint: "Look for the armoury before the last fights.",
    },
    {
      x: 2,
      y: 7,
      name: "Engineering panels",
      full: "Smash these and the panels at the two other sides. The airlock opens.",
      seen: "Panels of the power plant.",
    },
  ],
  // The desert runners' village.
  "41": [
    {
      x: 1,
      y: 7,
      name: "Gate",
      full: "Step forward to be tested. To attack brings a hard fight and RAM's shells; to talk brings a robot.",
      seen: "The desert runners stop you at their gate.",
      hint: "They respect courage, not words.",
    },
    {
      x: 8,
      y: 7,
      name: "Main square",
      full: "Tuskon, the war leader. Come back to him after every fight in the town.",
      seen: "Tuskon waits here.",
      hint: "The war leader is in the main square.",
    },
    { x: 9, y: 7, name: "Healer", full: "An old desert runner heals the team.", seen: "An old desert runner tends wounds here." },
    { x: 10, y: 1, name: "House under attack", full: "Ten RAM troopers." },
    {
      x: 1,
      y: 3,
      name: "Trapped house",
      full: "A bomb. Your best at demolition can disarm it for experience.",
      seen: "A house with a bomb in it.",
      hint: "Do not run through the houses in the north-west.",
    },
    {
      x: 15,
      y: 3,
      name: "Fallen trooper",
      full: "The homing radio is on the body.",
      seen: "A trooper lies here.",
      hint: "RAM's dead carry what you need.",
    },
    {
      x: 6,
      y: 13,
      name: "Storehouse",
      full: "Explosives for the trap.",
      seen: "A store of explosives.",
      hint: "Look through the south of the town.",
    },
  ],
  // Gradivus Mons.
  "42": [
    {
      x: 3,
      y: 11,
      name: "Cage controls",
      full: "Opens all four cages at once. With Tuskon the apes leave you alone and the guards run.",
      seen: "This panel opens the cages.",
      hint: "Let someone else fight the guards.",
    },
    { x: 1, y: 9, name: "Lab store", full: "Five stun grenades.", seen: "Lab equipment is kept here." },
    { x: 3, y: 9, name: "Guard post", full: "Seven guards, unless the apes are free." },
    { x: 7, y: 12, name: "Ambush", full: "Eight guards wait, unless the apes are free." },
    { x: 7, y: 14, name: "Ladder", full: "Up to the ground floor." },
    {
      x: 7,
      y: 1,
      name: "Intercom",
      full: "A false alarm sends some guards away. When the laser is about to blow, warn the desert runners here for more experience.",
      seen: "An intercom.",
      hint: "Remember the intercom when it is time to leave.",
    },
    {
      x: 10,
      y: 3,
      name: "Gate controls",
      full: "Opens the front doors. Expect seven foes, with ten desert runners at your side.",
      seen: "The panel for the front doors.",
      hint: "The front doors open from inside.",
    },
    { x: 10, y: 4, name: "Front doors", full: "The way out when the laser is about to blow.", seen: "The great front doors." },
    { x: 4, y: 6, name: "Atha", full: "She has the lift running.", seen: "Atha and her warriors." },
    { x: 6, y: 7, name: "Lift", full: "Up to the laser, once Atha's warriors have opened it.", seen: "A lift with a strong lock." },
    { x: 8, y: 6, name: "Medical station", full: "A programmer can make it heal the team.", seen: "A medical station." },
    { x: 15, y: 10, name: "Pile of equipment", full: "Four ECM packages and more.", seen: "A pile of equipment." },
    {
      x: 12,
      y: 10,
      name: "Laser controls",
      full: "Use them to destroy the laser. Then warn the others and leave by the front doors.",
      seen: "The controls of the small laser.",
    },
  ],
  // The rendezvous near Juno.
  "43s9": [
    {
      x: 2,
      y: 8,
      name: "Commander Gilbert",
      full: "She holds Atha here. One robot, then it is over. 2,000 credits and gear.",
      seen: "Commander Gilbert and her prisoner.",
      hint: "The voice says warmer or colder. Listen to it.",
    },
    { x: 7, y: 9, name: "Mined corridor", full: "A mine goes off. Go another way." },
    { x: 0, y: 14, name: "Under the tunnel", full: "Three robots come up." },
  ],
  // The listening post near Hygeia.
  "43s10": [
    {
      x: 0,
      y: 6,
      name: "Hidden grenades",
      full: "Chaff and explosive grenades for a sharp eye.",
      hint: "Someone who notices things should look along the west wall.",
    },
    { x: 7, y: 6, name: "Spare radio", full: "A robot guards it. Smash it." },
    { x: 7, y: 3, name: "Commander's room", full: "Nine guards." },
    { x: 6, y: 2, name: "Control panel", full: "Calls NEO. Then it is smashed." },
    { x: 6, y: 0, name: "Last room", full: "The commander's end. The base is silent after this." },
    { x: 3, y: 8, name: "Cages", full: "Eight desert apes." },
  ],
  // Talon's base near Aurora.
  "43s11": [
    { x: 12, y: 15, name: "RAM got here first", full: "Eight of RAM's soldiers." },
    { x: 9, y: 9, name: "Work room", full: "Ten foes: guards, technicians and dogs." },
    { x: 14, y: 13, name: "Commander's guard", full: "Seven guards. A grenade launcher, two explosive and four chaff grenades." },
    { x: 13, y: 14, name: "Last console", full: "Talon's last joke: a robot." },
  ],
  // The prison on Thule.
  "43s12": [
    {
      x: 13,
      y: 6,
      name: "Defence console",
      full: "A programmer can make the mine's weapons know you.",
      seen: "A console for the mine's defences.",
      hint: "Win over the weapons before you walk past them.",
    },
    { x: 15, y: 4, name: "Automatic weapons", full: "They drive you back until the console knows you." },
    { x: 9, y: 7, name: "Crushed man", full: "Chaff, stun and mini grenades." },
    {
      x: 14,
      y: 2,
      name: "Cells",
      full: "Jason Dupare is in one of these.",
      seen: "A row of cells.",
      hint: "The prisoners are past the weapons, in the north-east.",
    },
  ],
  // The lowlanders' village, and the tunnels that share its map.
  "51": [
    {
      x: 3,
      y: 15,
      name: "Supply shed",
      full: "A bag of frog food: take it.",
      seen: "A shed with a big canvas bag.",
      hint: "Not everything that smells is useless.",
    },
    {
      x: 13,
      y: 4,
      name: "Crying child",
      full: "Zane, the son of a man you will meet. Take him along.",
      seen: "A small lowlander cries here.",
      hint: "Follow the crying.",
    },
    {
      x: 6,
      y: 9,
      name: "Overrun store",
      full: "Free the frogs in the stockade first and they eat the hornets. Feed the frogs and they fight for you. Two demolition charges.",
      seen: "A store full of swamp hornets.",
      hint: "Let one pest deal with the other.",
    },
    {
      x: 10,
      y: 11,
      name: "Lone lowlander",
      full: "Talk: he tells of a lens and a lab in the south-west.",
      seen: "A lowlander with a rifle.",
    },
    {
      x: 14,
      y: 2,
      name: "Survivors",
      full: "They need the medical kit; they give a weapon, armour and the code 683. Bring the kit for a map of the base.",
      seen: "Survivors with a wounded woman.",
      hint: "Some still live in a corner of the village.",
    },
    {
      x: 10,
      y: 14,
      name: "Sleeping officer",
      full: "He has the keys. A rogue can take them without waking him.",
      seen: "A RAM officer snores here.",
      hint: "Quiet hands do better than loud guns.",
    },
    {
      x: 3,
      y: 12,
      name: "Medical closet",
      full: "Needs the keys and the code. Three antidotes, two weapons and the kit.",
      seen: "A locked medical closet.",
    },
    { x: 0, y: 0, name: "Way out", full: "Up to the jungle." },
    { x: 9, y: 0, name: "Tunnel", full: "Leads into the RAM base." },
    {
      x: 3,
      y: 5,
      name: "Outpost computer",
      full: "A technician. Question him: he gives a security card. Then tie him up; let go, he raises the alarm.",
      seen: "A technician at the computers.",
      hint: "He knows more than he can fight.",
    },
    { x: 2, y: 2, name: "Fallen cables", full: "Your best climber clears the way.", seen: "Cables block the way." },
  ],
  // The RAM base on Venus, its four floors.
  "52": [
    {
      x: 0,
      y: 9,
      name: "Prisoners",
      full: "Lowlander scientists. They teach you a code to tap on the wall for Landon.",
      seen: "Scientists are locked up here.",
      hint: "Look for prisoners on floor 3.",
    },
    {
      x: 15,
      y: 12,
      name: "Landon",
      full: "He tells where the lockpick is. With his son here he is glad to; bring the lockpick and the scientists for more.",
      seen: "A place to tap the code.",
      hint: "Someone hides on floor 4.",
    },
    {
      x: 1,
      y: 2,
      name: "Laboratory 2",
      full: "The retinal lockpick is under the floor, once Landon has told you.",
      seen: "A laboratory.",
      hint: "One laboratory hides something under its floor.",
    },
    { x: 10, y: 4, name: "Meeting room", full: "Nine officers. To surrender or run is worse.", seen: "A room full of RAM officers." },
    {
      x: 2,
      y: 14,
      name: "Three warriors",
      full: "A good talker can scare them. They know where the weapon is.",
      seen: "Three warriors who are not sure of themselves.",
    },
    { x: 12, y: 8, name: "Acidicium", full: "Five of them. Nothing else here." },
    { x: 12, y: 10, name: "Robots", full: "Seven guard robots." },
    { x: 9, y: 13, name: "Acid pool", full: "Nine ursadders if you look closer.", seen: "A deep pool of acid and a broken pump." },
  ],
  // Mariposa Three.
  "60": [
    { x: 2, y: 12, name: "Wilma", full: "She takes your passes. Keep away from the security gates." },
    {
      x: 8,
      y: 4,
      name: "Security gate",
      full: "A trap: go back. The guns do great harm.",
      seen: "A gate with guns above it.",
      hint: "Wilma said it: not through the gates.",
    },
    {
      x: 10,
      y: 13,
      name: "Stock exchange",
      full: "A trap: fourteen foes.",
      seen: "The stock exchange.",
      hint: "A friend's voice will warn you at one door.",
    },
    {
      x: 1,
      y: 9,
      name: "Muttering man",
      full: "Say you are the dancers: he tells of the king above.",
      seen: "A man who mutters a line of an old poem.",
    },
    { x: 3, y: 3, name: "Parrot", full: "It knows what the king likes to hear.", seen: "A noisy parrot.", hint: "A bird has heard a lot." },
    { x: 4, y: 2, name: "Old computer", full: "Scot tells what he has found in the stock exchange." },
  ],
  // Its core.
  "61": [
    { x: 8, y: 12, name: "Servant", full: "He tells what the king wants: three gifts.", seen: "A servant on his break." },
    {
      x: 0,
      y: 5,
      name: "Copper medallion",
      full: "Snatch it from the cleaning robot, or fight three robots for it.",
      seen: "A cleaning robot and something of copper.",
      hint: "The cleaning robot is about to swallow something.",
    },
    {
      x: 5,
      y: 13,
      name: "Silver medallion",
      full: "Keep searching the closet: it is the third thing you find.",
      seen: "A closet full of odds and ends.",
      hint: "Search a closet longer than you like.",
    },
    {
      x: 11,
      y: 5,
      name: "Gold medallion",
      full: "Your best at security takes it off the wall. A slip wakes two robots.",
      seen: "A gold medallion on the wall, wired.",
      hint: "One medallion hangs in plain sight.",
    },
    {
      x: 14,
      y: 2,
      name: "Sun King",
      full: "Say yes: to the French, to being the dancers, and to bringing him the weapon. He turns off the guns in the core.",
      seen: "The Sun King's door.",
      hint: "Agree with him, whatever he says.",
    },
    { x: 12, y: 14, name: "Chess player", full: "He says to tell the king you speak French.", seen: "An old man with a chessboard." },
    {
      x: 5,
      y: 0,
      name: "Weapons control",
      full: "Leave it: only the king can turn the guns off.",
      seen: "The controls of the core's guns.",
    },
  ],
  // The weapon.
  "62": [
    { x: 3, y: 12, name: "Top of the core", full: "The team comes in here." },
    {
      x: 0,
      y: 9,
      name: "Emergency stairs",
      full: "Take them, alarm or not.",
      seen: "Stairs, with an alarm on the door.",
      hint: "Never mind the alarm.",
    },
    {
      x: 1,
      y: 7,
      name: "Power room",
      full: "Your best climber cuts the power here. That stops the countdown.",
      seen: "Cables fill this room.",
      hint: "The weapon needs power.",
    },
    {
      x: 11,
      y: 14,
      name: "Weapons control",
      full: "Start the weapon's own destruction, then hold out against the technicians.",
      seen: "The controls of the weapon.",
    },
    { x: 5, y: 14, name: "Lift guards", full: "Ten of them. To surrender is the end: use the stairs.", seen: "Many guards at the lift." },
    {
      x: 13,
      y: 5,
      name: "Pod controls",
      full: "Scot gets you clearance here.",
      seen: "The controls of the escape pods.",
      hint: "The pods want clearance first.",
    },
    {
      x: 11,
      y: 3,
      name: "Escape pods",
      full: "With clearance, try each of the four: some are empty or wrecked.",
      seen: "A row of escape pods.",
    },
  ],
};

const mapOf = (key: string): string => key.split(":")[0];

/** Whether an area's whole layout may be shown. */
export const layoutChecked = (key: string): boolean => LAYOUTS.has(mapOf(key));

export interface ShownNote {
  x: number;
  y: number;
  /** The place's name, or "" for a hint, which does not say where. */
  name: string;
  text: string;
}

/** The notes for a floor plan at a level; `reached` says which squares the party has stood on. */
export function notesFor(key: string, level: NoteLevel, reached: (x: number, y: number) => boolean): ShownNote[] {
  if (level === "off") return [];
  const out: ShownNote[] = [];
  for (const { x, y, name, full, seen, hint } of NOTES[mapOf(key)] ?? []) {
    if (level === "full") out.push({ x, y, name, text: full });
    else if (reached(x, y)) out.push({ x, y, name, text: seen ?? full });
    else if (level === "hints" && hint) out.push({ x: -1, y: -1, name: "", text: hint });
  }
  return out;
}
