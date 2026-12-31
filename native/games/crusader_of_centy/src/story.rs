// SPDX-License-Identifier: GPL-3.0-only
//! Spoilers: the whole story, step by step. Each step ends on a flag of the game's own, read from its scripts. The way
//! through is in our own words, after RPGClassics' walkthrough (shrines.rpgclassics.com/genesis/centy/walkthrough.shtml)
//! and what the cartridge's scripts ask for.

use crate::places::{flag, joined};
use Done::{Animal, Flag};

/// Done once this flag is set, or once this animal has joined.
#[derive(Clone, Copy)]
enum Done {
    Flag(i32),
    Animal(i32),
}

#[derive(Clone, Copy)]
pub struct Step {
    done: Done,
    /// Where: the area and the pixel in it.
    pub area: i32,
    pub x: i32,
    pub y: i32,
    pub title: &'static str,
    pub text: &'static str,
    /// The one way out that leads there, for a hero still in the land before it: area and pixel.
    pub via: Option<(i32, i32, i32)>,
}

const fn step(done: Done, area: i32, x: i32, y: i32, title: &'static str, text: &'static str) -> Step {
    Step { done, area, x, y, title, text, via: None }
}

const fn by(mut to: Step, area: i32, x: i32, y: i32) -> Step {
    to.via = Some((area, x, y));
    to
}

const STORY: &[Step] = &[
    step(Flag(16), 38, 256, 72, "See the king", "The castle is north of the fountain. Watch the ceremony, then walk up to the king and talk."),
    step(Flag(19), 51, 160, 96, "Learn to throw your sword", "Go north to Rafflesia School. The house inside the gate teaches it for 20 malins. The beginners' course has more than that in its grass and boxes."),
    step(Flag(20), 20, 344, 1240, "The house in Dahlia Valley", "Dahlia Valley is west of town. Climb the vines, go left between the rocks and throw your sword straight ahead. In the house, throw it at the wolf."),
    step(Flag(24), 58, 160, 120, "The fortune teller", "Take the west road out of Soleil Town to the plaza. The first house there is the fortune teller's."),
    step(Flag(29), 1, 1864, 416, "Find Mac", "You understand animals now. Your dog Mac is outside your own house, at the east end of town."),
    step(Flag(35), 20, 648, 288, "Learn to jump", "Climb to the top of Dahlia Valley and talk to the hare until he gives in. Mac speaks up for you."),
    by(step(Flag(41), 55, 160, 128, "Learn to lift", "Go through Anemone Beach to the village of Water Lily. Jump three times in front of the elephant's hut, on the left, to open it."), 20, 664, 0),
    step(Flag(44), 57, 160, 112, "Beat the octopus", "Lift the big rock north of the village and cross the windy cape. Throw your sword at the octopus until he gives up. Chilly joins you."),
    by(step(Flag(49), 66, 64, 104, "Through Hot Daisy and Burn Daisy", "Hot Daisy is far to the north. Chilly's ice stops fire dragons and geysers. At the end the Shuffler hides among copies: hit the one that flashes."), 34, 4072, 264),
    step(Animal(10), 27, 480, 112, "Race the cheetah", "Go through Iris to the village of Medium Lily. The race track is at its top right and costs 20 malins. Give Flash 50 first and he runs slowly."),
    step(Flag(68), 29, 128, 416, "Play with the slimes", "South of Medium Lily, run with Flash and jump the gap into the wood. The slimes play on its west side. Go and join them."),
    step(Flag(75), 77, 160, 120, "Tell the slime mother", "You look like a slime now. Talk to the mother in the hut you ran into and tell her the truth."),
    step(Flag(80), 63, 144, 112, "Ask Klin", "Klin lives in the big house in the middle of the wood. Tell him the mother found out."),
    step(Flag(81), 77, 160, 120, "Back to the slime mother", "Klin's magic was not enough. Tell the mother."),
    step(Flag(96), 62, 144, 368, "The witch's puzzle", "Step on the middle of the star in the south east of the wood ten times: the gate opens. In the witch's second room, never leave the caterpillar alone with the flower or the bird."),
    step(Animal(16), 62, 216, 320, "Take Pieces along", "The caterpillar in the witch's house wants to come with you."),
    by(step(Flag(94), 71, 256, 704, "Cross the desert to Babel", "Camellia Desert is south of Iris. Its way out to the tower is far in the south. In the tower take the lift on the right. At the top, stay right under the rope and strike when its heart shows."), 41, 344, 1000),
    step(Animal(11), 41, 1008, 528, "Ask Dippy to come", "Go back to the animals at the pool in the south of the desert. Talk to Dippy and start to leave."),
    step(Animal(8), 69, 464, 352, "Free the lion", "Dippy carries you over the sea. Freesia is the island in the south east. With Cecil, bounce your sword off the wall onto the lion's switch."),
    step(Flag(105), 107, 248, 72, "The giant seed", "Go through Castle Freesia. Inferno's fire melts what is frozen. Open the chest in the last room. Then fight Georama: Chilly while it is red, Inferno while it is blue."),
    step(Flag(111), 88, 168, 32, "Through Root Temple", "The west door of the penguins' hall in Castle Freesia leads under the sea. Come up for air in time. Guard your mother's image from Leviathan and knock his shots back."),
    step(Flag(116), 71, 256, 1792, "Plant the seed", "Climb the Tower of Babel on foot, floor by floor. Plant the seed in the mound on the roof."),
    step(Flag(125), 39, 512, 520, "Through the Place of Peace", "Climb the vine and go on to the end. In the ring of paths hit the switch in each corner and beat Maldra, throwing past her shield. Then go through the door at the top."),
    step(Flag(115), 71, 256, 704, "Pieces wakes up", "Your friend waits at the foot of the Tower of Babel. Talk to the man there, then talk again."),
    step(Flag(161), 73, 168, 128, "Hear grandma's story", "It snows in Iris. In the lower house of Iris village, talk to Chai, hear her grandmother out, then ask Chai about the magic shoes."),
    step(Flag(164), 32, 400, 224, "The flower's secret", "Go up to the great hole above Iris village. The flower beside it sells what it knows for 50 malins."),
    step(Animal(17), 99, 472, 360, "Get Rio out of the pool", "Stand at the top edge of the great hole: it carries you into the past. In Medium Lily throw a plank into the water, jump on it and talk to the armadillo."),
    step(Flag(174), 98, 384, 168, "The Magic Shoes", "In the Iris village of the past, throw Rio into the water and jump on him to reach the chest."),
    step(Flag(185), 47, 552, 704, "The awakening powder", "Camellia Desert is now as it was long ago. Go to the palace north of the old town. Some walls upstairs cast no shadow: walk through them. Rio reaches switches and gaps."),
    step(Flag(188), 16, 160, 40, "Wake Moa", "The door left of the chest leads to the Chameleon. Keep away from its tongue. Then use the powder."),
    step(Flag(207), 103, 792, 704, "Out of prison", "Slash the wall of your cell. In the old town outside, talk to the man who plants."),
    step(Animal(12), 116, 1792, 320, "Help the bird", "The way on is Burn Daisy, from its east entrance. The bird that lay dead is alive here. His name is Dodo."),
    step(Flag(215), 117, 64, 104, "The Puppet Master", "Hook the puppet in the hall with Dodo. Beat it, then throw your sword at its master while he gathers the pieces."),
    step(Flag(231), 110, 512, 408, "The monkey's village", "In Water Lily, promise the old monkey your help. Ask everyone, in the huts too, then go back to him."),
    step(Flag(239), 109, 440, 1512, "Fight Baron", "On Anemone Beach, jump into the middle of the ring of starfish where nobody leaves footprints. Baron comes up from the sand."),
    step(Flag(260), 114, 160, 144, "See the monkey", "He lies in his hut in Water Lily. Talk to everyone there until he has spoken his last."),
    step(Flag(269), 20, 520, 1992, "Into Dahlia Valley", "Near the south entrance there is a way down into the valley itself. Dippy crosses what burns. At the end, strike the heart with Chilly and Inferno together."),
    step(Flag(274), 135, 144, 376, "Save the king", "Monsters broke out in Soleil Castle. Go up the stairs to the king's room."),
    step(Flag(288), 133, 184, 312, "Follow the monsters", "They fled into the church. Talk to all four, leave, and come back in."),
    step(Flag(292), 134, 256, 72, "Back to the king", "The king is on his throne again. Talk to him."),
    step(Flag(293), 119, 1008, 656, "The sign at the fountain", "Read the sign where the fountain is being built. It takes you home."),
    step(Flag(306), 121, 1064, 480, "Black Night", "A new place stands north of Soleil Town. Push the block to lead the water and use every animal you have. Show the Mother of Monsters her horn."),
];
/// The five doors before the last one, by the flag each guardian leaves.
const DOORS: [Step; 5] = [
    step(Flag(358), 121, 1064, 136, "Smell", "Take the top door."),
    step(Flag(360), 121, 968, 200, "Hearing", "Take the upper left door."),
    step(Flag(362), 121, 1160, 200, "Taste", "Take the upper right door."),
    step(Flag(359), 121, 1000, 328, "Sight", "Take the lower left door."),
    step(Flag(361), 121, 1128, 328, "Touch", "Take the lower right door."),
];
const LAST: Step = step(Flag(63), 121, 1064, 216, "The middle door", "All five guardians are beaten. Open the eye with Dodo, then throw your sword into it.");

/// Worth doing beside the story: shown from the first mark until the step is done. The medals come one at a time.
const MEDALS: [(Done, Step); 3] = [
    (Flag(16), step(Flag(22), 4, 584, 168, "Bronze medal", "At the end of the beginners' course, past the blocks.")),
    (Animal(11), step(Flag(139), 22, 440, 368, "Silver medal", "The middle course, left at the school. Never give it to Billy.")),
    (Flag(115), step(Flag(140), 23, 1832, 200, "Gold medal", "The expert course, right at the school. Bring Flash and Monarchy.")),
];
const WONG: (Done, Step) = (Flag(125), step(Animal(14), 137, 160, 104, "Wong", "See the house for sale, then your mother, then the house again with Mac."));

fn done(ram: &[u8], done: Done) -> bool {
    match done {
        Flag(n) => flag(ram, n),
        Animal(n) => joined(ram, n),
    }
}

/// A line of the story: its name and what to do.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Line {
    pub title: &'static str,
    pub text: String,
}
say::fields!(Line { title, text });

pub struct Story {
    /// What comes next, and its name and words as shown.
    pub now: Option<(Step, Line)>,
    pub beside: Vec<Line>,
    /// How far the story is, in steps.
    pub at: usize,
    pub of: usize,
}

fn line(step: &Step) -> Line {
    Line { title: step.title, text: step.text.into() }
}

/// A step the player went past without it (a race not run) does not hold the page up.
pub fn story(ram: &[u8]) -> Story {
    let at = STORY.iter().rposition(|step| done(ram, step.done)).map_or(0, |i| i + 1);
    let mut beside = Vec::new();
    if !flag(ram, 63) {
        let open = |(from, step): &&(Done, Step)| done(ram, *from) && !done(ram, step.done);
        let medal = MEDALS.iter().find(open);
        beside.extend([medal, Some(&WONG).filter(open)].into_iter().flatten().map(|(_, step)| line(step)));
        if [22, 139, 140].into_iter().all(|n| flag(ram, n)) && !flag(ram, 143) {
            let text = "You have all three medals. Bring them to the king.".into();
            beside.insert(0, Line { title: "Holy Sword", text });
        }
    }
    let of = STORY.len() + 2;
    let next = |now, at| Story { now, beside, at, of };
    if let Some(step) = STORY.get(at) {
        return next(Some((*step, line(step))), at);
    }
    let shut: Vec<&Step> = DOORS.iter().filter(|door| !done(ram, door.done)).collect();
    if let Some((&&door, others)) = shut.split_first() {
        // Name the same door the map points to, whatever order the player took.
        let mut text = format!("{} You've beaten {} of {} guardians.", door.text, DOORS.len() - shut.len(), DOORS.len());
        if let Some((last, rest)) = others.split_last() {
            text.push_str(" You also need to beat ");
            if !rest.is_empty() {
                let names: Vec<&str> = rest.iter().map(|d| d.title).collect();
                text.push_str(&names.join(", "));
                text.push_str(" and ");
            }
            text.push_str(last.title);
            text.push('.');
        }
        return next(Some((door, Line { title: door.title, text })), at);
    }
    if !flag(ram, 63) {
        return next(Some((LAST, line(&LAST))), at + 1);
    }
    next(None, of)
}
