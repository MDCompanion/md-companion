// Inventory labels are identified by the game's lookup at $57C2, through
// $3E6D4 and the language block selected at $14506. Uses follow the object
// handlers and Nash's guide (linked below). Coordinates come from this ROM.
import type { ItemNote } from "./companion.ts";

export const QUEST_NOTES: Record<number, ItemNote> = {
  12: { name: "Treasure chest", hint: "Take it back to the bay.", full: "Set it down at the far end of the bay." },
  18: { name: "Rum", hint: "A drink might get you past an obstacle at the docks.", full: "Give it to the pirate guarding the ship." },
  19: { name: "Pickaxe", hint: "Look for a rock near the wreck.", full: "Break the rock beside the wreck." },
  20: { name: "Diving gear", hint: "Think about staying underwater longer.", full: "Carry it underwater for air." },
  21: { name: "Salt", hint: "Find the floating log.", full: "Pour it into the water by the log." },
  22: { name: "Large coin", hint: "Look for a trader.", full: "Take it to the town merchant." },
  23: { name: "Swim fins", hint: "Try a different way of moving underwater.", full: "Carry them into the water and jump to swim." },
  24: { name: "Umbrella", hint: "No special use has been verified.", full: "No specific use found." },
  28: { name: "Coin bag", hint: "A guard wants payment.", full: "Pay the guard on the way to Bridge Street." },
  29: { name: "Ham", hint: "A hungry animal blocks the way.", full: "Feed the boar near the falls." },
  30: {
    name: "Straw",
    hint: "Look for somewhere cold enough to need a fire.",
    full: "Set this by the ice in Denzil’s house, then use the match.",
  },
  32: { name: "Match", hint: "Something dry will burn.", full: "Light the straw beside Denzil." },
  34: { name: "Cymbals", hint: "Find a sleeper.", full: "Wake Dozy in his house." },
  37: { name: "Crowbar", hint: "Look for a hatch.", full: "Pry open the hatch aboard the ship." },
  38: { name: "Dynamite", hint: "Find a rock blocking the way.", full: "Clear the boulder in the mines." },
  39: { name: "Gate wheel", hint: "Look for the town gate.", full: "Fit the wheel to the town gate mechanism." },
  40: { name: "Gate winch", hint: "Save it for the castle.", full: "Raise the gate at Zak’s fortress." },
  41: { name: "Heavy weight", hint: "Look for somewhere to hang it.", full: "Hang it from the hook in the village." },
  43: { name: "Spade", hint: "Look for a hollow.", full: "Dig in the hollow at the graveyard." },
  44: { name: "Skeleton key", hint: "There is a platform inside the castle.", full: "Start the lift inside Zak’s castle." },
  50: { name: "Trampoline", hint: "Try it below a high ledge.", full: "Put it down and jump on it to reach a higher ledge." },
  51: { name: "Bridge kit", hint: "Look for the gap in the graveyard.", full: "Use the kit to bridge the gap in the graveyard." },
  54: { name: "Bucket", hint: "Find water underground.", full: "Carry it to the water in the cavern below the graveyard." },
  61: { name: "Coin bag", hint: "A guard wants payment.", full: "Pay the guard on the way to Bridge Street." },
};

// Nash's Mega Drive walkthrough (dogecandy.com/walkthroughs/fantastic-dizzy), in travel order.
// Check for the actual object, including a dropped reward. A star count
// alone cannot say which trades happened or which fork the player took.
export const errands: readonly [number, string][] = [
  [0, "Climb the dresser for the key"],
  [1, "Take the plank west of home and bridge the forest spikes"],
  [2, "Get the weedkiller beyond the bridge, then use the ground lift key"],
  [3, "Take the weedkiller across the spikes to the village weed"],
  [13, "Climb past Daisy’s key and start Denzil’s lift"],
  [4, "Take the straw and unlock Denzil’s house"],
  [30, "Lay straw beside frozen Denzil. Save the match for later"],
  [17, "Start Dylan’s lift above the village"],
  [15, "Unlock Dylan’s house for the Pogie trade"],
  [14, "Open Dora’s house and collect the frog"],
  [5, "Open Daisy’s house for the cage and Dozy’s key"],
  [6, "Catch Pogie with the cage near home"],
  [53, "Trade Pogie to Dylan for a cow. Keep it for town"],
  [41, "Hang the weight on the hook to reach Dozy"],
  [7, "Open Dozy’s house. Return later with cymbals"],
  [11, "Take the countryside wrench to the mine lift machine"],
  [16, "Bring the key from the mines to Grand Dizzy’s lift"],
  [9, "Take the key from the meeting hall to Grand Dizzy’s door"],
  [10, "Put the countryside mushroom in Grand Dizzy’s pot"],
  [31, "Add the magic star plant from the village to the pot"],
  [42, "Add the medicine bottle to Grand Dizzy’s pot"],
  [47, "Give Grand Dizzy the medicine. Save his egg for the dragon"],
  [25, "Give the frog to the prince west of the village for a crossbow"],
  [29, "Feed the ham to the boar at Crystal Falls"],
  [28, "Pay the tunnel guard with coins to reach Bridge Street"],
  [18, "Take rum and the crowbar to the pirate at the docks"],
  [37, "Open the ship hatch. Bring back dynamite and the winch"],
  [38, "Blast the lower mine boulder and press B at the switch"],
  [48, "Leave the golden egg by the dragon and take the clover"],
  [52, "Ride the minecart with a free slot. Trade the cow for a bean in town"],
  [43, "Dig in the graveyard hollow for the cavern entrance"],
  [54, "Fill the bucket in the cavern. Use the trampoline to leave"],
  [33, "Give the gold clover to the leprechaun in the grasslands"],
  [49, "Plant the bean at the sign. Fetch the match to the west"],
  [32, "Light the straw by Denzil and take the fins"],
  [19, "Swing to the ship’s wheel. Collect bubble stars, then dive with fins and air to break the wreck rock"],
  [35, "Chop through the countryside bridge and swim for the cymbals"],
  [34, "Wake Dozy with the cymbals and collect the rug"],
  [39, "Fit the wheel at the town gate. Press B with the crossbow ready"],
  [51, "Bring the castle bridge kit to the graveyard gap for the skeleton key"],
  [21, "Raise the log with salt. Gather the winch, skeleton key and water"],
  [40, "Climb the beanstalk and cross the clouds. Winch open Zak’s gate"],
  [44, "Start the castle lift with the skeleton key"],
  [55, "Put out the castle fire. Return for the rug and rope"],
  [56, "Cover the spikes above the lift with the rug and swing across"],
];

export function starGoal(left: number, full: boolean): string {
  if (left === 0) return full ? "All stars found. Climb the tower, jump as Zak fires, then jump to Daisy" : "All stars found";
  return "Find " + left + (left === 1 ? " more star" : " more stars");
}
