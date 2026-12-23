// The first clue asks about a property of the object. The more pointed
// second clue and the answer use the same notes as the existing Full guide.
import { ITEM_NOTES, type CarriedView } from "../companion.ts";
import { QUEST_NOTES } from "../quest.ts";

export function packName(index: number): string {
  const name = (ITEM_NOTES[index] ?? QUEST_NOTES[index])?.name ?? "Item";
  if (index === 2) return "Forest lift key";
  if (index === 58) return "Golden egg";
  return name.replace(/^Lift key \((.*) lift\)$/, "$1 lift key");
}

const questions: [number[], string][] = [
  [[0], "What is keeping you indoors?"],
  [[4, 5, 7, 9, 14, 15], "Check the colour as well as the name. This one is for going inside."],
  [[1], "Which matters more, its length or its weight?"],
  [[2], "Where were you standing when you found this key?"],
  [[13, 16, 17], "Think up and down. A key can do more than let you in."],
  [[3], "A little of this goes a long way. What grows where it should not?"],
  [[6], "Would it be easier to wait than to chase?"],
  [[8], "If one end stayed put, what could you do with the other?"],
  [[10], "Could this be an ingredient?"],
  [[11], "What might turn with a better grip?"],
  [[12], "Where would something this valuable have come from?"],
  [[18], "Could a drink soften a bad mood?"],
  [[19], "What looks solid but might crack?"],
  [[20], "What would you run out of first?"],
  [[21], "Does salt change how things float?"],
  [[22], "What might be worth this much?"],
  [[23], "Think about how these change a kick."],
  [[24], "Does this earn its place in a pack of three?"],
  [[25], "Do you remember any fairy tales about frogs?"],
  [[26], "What could you reach from a safe distance?"],
  [[27, 36, 45, 57, 59], "Which pieces have a straight edge?"],
  [[28, 61], "Might a few coins save a long detour?"],
  [[29], "Could a good smell draw attention away from you?"],
  [[30], "What happens to dry straw near a spark?"],
  [[31], "A plant this unusual might have special properties."],
  [[32], "A small flame needs something to keep it going."],
  [[33], "Who might value luck more than money?"],
  [[34], "How far would the sound carry?"],
  [[35], "What looks sturdy but is made of wood?"],
  [[37], "Look for an edge with room to slip something under it."],
  [[38], "Which obstacle is too tough for an ordinary tool?"],
  [[39], "A wheel can turn something without going anywhere."],
  [[40], "What would be too heavy to raise by hand?"],
  [[41], "Imagine pulling down on one end of a line."],
  [[42], "What if the other ingredients are nearby?"],
  [[43], "Is the ground quite level everywhere?"],
  [[44], "Have all the locks taken ordinary keys?"],
  [[46], "What can you learn without setting it down?"],
  [[47], "Think back to anyone who seemed unwell."],
  [[48, 58], "What if the shape matters more than the gold?"],
  [[49], "Where might a seed get enough light?"],
  [[50], "Where might an extra spring in your step help?"],
  [[51], "Which way would you go if the ground continued?"],
  [[52], "What would this be worth to someone else?"],
  [[53], "Would someone enjoy the company?"],
  [[54], "What could you carry in this that you cannot hold?"],
  [[55], "What would a good soaking change?"],
  [[56], "How would the ground feel under this?"],
  [[60], "Have you seen a similar marker?"],
];

export type Tier = "nudge" | "more" | "answer";
export function clue(item: CarriedView, tier: Tier): string {
  const note = ITEM_NOTES[item.index] ?? QUEST_NOTES[item.index];
  if (!note) return "";
  if (tier === "nudge") return questions.find(([ids]) => ids.includes(item.index))?.[1] ?? "";
  return tier === "more" ? note.hint : note.full;
}
