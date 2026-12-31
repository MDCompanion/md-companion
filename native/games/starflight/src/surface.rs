// SPDX-License-Identifier: GPL-3.0-only
//! A planet's surface as a map: the whole ground as the game's own Map shows it (the vehicle's Map command), with the ship,
//! the vehicle, the fixed sites, the mineral deposits and the ore the scanner shows.
//!
//! - The ground is two levels of blocks. Work RAM has a byte for each 32 by 32 cells; it names a block of 64 bytes in the
//!   cartridge, each the kind of ground of 4 by 4 cells. The Map draws one tile for each of those, the kind counted from the
//!   first tile, in the first palette line.
//! - The tiles come from one of three sets in the cartridge, by a byte in work RAM. The colours are the first palette line
//!   as work RAM keeps it; they change with the hour of the planet's day.
//! - Where all this is kept is read from the game's own code, after checking that the code is the one expected.

use crate::addresses::Addresses;
use crate::point::{at, Point};
use crate::sites::{wrapped, Things};
use mdpages::ui::{Colour, Land};
use shared::Bytes;
use std::sync::Arc;

/// Pixels of the world to a tile of the map.
const TILE: i32 = 32;
/// Pixels of the world to one of the map's picture.
pub const SCALE: i32 = 4;

/// Stands for an operand that is read from the code, or differs between copies.
const ANY: i32 = -1;
/// The terrain routine at $3014, as far as it is needed.
const ROUTINE: &[i32] = &[
    0x31c0, ANY, 0x31c1, ANY, 0x2f08, 0x4280, 0x4281, 0x3005, 0xea48, 0x3206, 0xea49, 0x31c2, ANY, 0x3438, ANY, 0xe568,
    0x3438, ANY, 0xd041, 0x0680, 0xffff, ANY, 0x2040, 0x4240, 0x1010, 0xed48, 0x3205, 0xe449, 0x0241, 0x0007, 0xe749, 0xd041,
    0x3206, 0xe449, 0x0241, 0x0007, 0xd041, 0x41f9, ANY, ANY, 0x1030, 0x0000, 0x4a07, 0x6700, 0x000c, 0x1e00,
];
/// The loader of the tiles at $A690.
const LOADER: &[i32] = &[
    0x4a38, ANY, 0x6700, 0x001c, 0x0c38, 0x0001, ANY, 0x6700, 0x000a, 0x203c, ANY, ANY, 0x600e, 0x203c, ANY, ANY, 0x6006,
    0x203c, ANY, ANY, 0x323c, 0xc000, 0x343c, ANY, 0x4ef8, 0x2982,
];
/// The Map's draw at $2EDA, and the copy of the palette at $3170.
const ZOOM: &[i32] = &[
    0x4eb9, 0x0000, ANY, 0x0647, ANY,
];
const PALETTE: &[i32] = &[
    0x40e7, 0x46fc, 0x2700, 0x41f8, ANY, 0x23fc, 0xc000, 0x0000,
];

/// Work RAM of revision 01: the vehicle's place on the screen (1/64 pixel, 128 at the edge), the ship's in the world, whether
/// the zoomed-out view is on, and the cell landed on.
const VEHICLE: i32 = 0x85b8;
const SHIP: i32 = 0x85da;
const ZOOMED: i32 = 0x82eb;
const LANDING: i32 = 0x939a;
const PLACE_LANDED: i32 = 0xba46;

/// What the scanner ($66AC) and the dig ($93DC) read, in revision 01: a byte for each 256 by 256 pixels in the grids of ore
/// and of digging, 64 for each pattern of ore, the vehicle's equipment, the planet's four elements.
mod ore {
    pub const GRID: i32 = 0x380a;
    pub const PATTERNS: i32 = 0x3c0a;
    pub const DIG: i32 = 0x3fca;
    pub const MASK: i32 = 0x9426;
    pub const SHIFT: i32 = 0x9430;
    pub const KIT: i32 = 0x9a2c;
    pub const ELEMENTS: i32 = 0x9580;
}

/// A place where the scanner shows ore: a square of 32 by 32 pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ore {
    /// Its number, row by row over the planet.
    pub cell: i32,
    /// How likely a dig is to work, 0 to 15.
    pub chance: i32,
    /// Which of the planet's four elements.
    pub slot: usize,
}

fn ore_cells(ram: &[u8]) -> Vec<Ore> {
    let (side, shift) = (ram.u16(ore::MASK) + 1, ram.u16(ore::SHIFT));
    if !(2..=32).contains(&side) || shift > 5 || side != 1 << shift {
        return Vec::new();
    }
    // Without this piece of equipment the scanner shows only the stronger half ($6706).
    let least = if ram.u8(ore::KIT) & 0x80 != 0 { 1 } else { 5 };
    let mut out = Vec::new();
    for (y, x) in (0..side).flat_map(|y| (0..side).map(move |x| (y, x))) {
        let square = (y << shift) + x;
        let rich = ram.u8(ore::GRID + square) >> 4;
        if rich == 0 {
            continue;
        }
        let chance = ram.u8(ore::DIG + square) >> 4;
        // The dig looks the element up in the top row of the same column ($9458).
        let slot = (ram.u8(ore::DIG + x) >> 4 & 3) as usize;
        let shows = |c: &i32| ram.u8(ore::PATTERNS + (rich - 1) * 64 + c) >= least;
        out.extend((0..64).filter(shows).map(|c| Ore { cell: (y * 8 + (c >> 3)) * side * 8 + x * 8 + (c & 7), chance, slot }));
    }
    out
}

/// Where this copy of the game keeps what the map needs.
#[derive(Clone, Copy)]
struct Code {
    grid: i32,
    shift: i32,
    set: i32,
    palette: i32,
    blocks: i32,
    sets: [i32; 3],
    /// Tiles in a set.
    tiles: i32,
}

/// The words of the code when it is the one expected.
fn matched(rom: &[u8], from: i32, expected: &[i32]) -> Option<Vec<i32>> {
    let words: Vec<i32> = (0..expected.len() as i32).map(|n| rom.u16(from + n * 2)).collect();
    words.iter().zip(expected).all(|(&word, &e)| e == ANY || word == e).then_some(words)
}

impl Code {
    fn read(rom: &[u8], a: &Addresses) -> Option<Code> {
        let routine = matched(rom, a.code(0x003014), ROUTINE)?;
        let loader = matched(rom, a.code(0x00a690), LOADER)?;
        let zoom = matched(rom, a.code(0x002eda), ZOOM)?;
        let palette = matched(rom, a.code(0x003170), PALETTE)?;
        let long = |w: &[i32], n: usize| w[n] << 16 | w[n + 1];
        let tiles = loader[23] / 16;
        let code = Code {
            grid: routine[21],
            shift: routine[14],
            set: loader[1],
            palette: palette[4],
            blocks: long(&routine, 38),
            sets: [long(&loader, 18), long(&loader, 14), long(&loader, 10)],
            tiles,
        };
        let ends = code.sets.map(|s| s + tiles * 32).into_iter().chain([code.blocks + 256 * 64]);
        let fits = ends.into_iter().all(|end| end as usize <= rom.len());
        // The tiles go to $C000 in video memory, where the Map's first one must be.
        (loader[1] == loader[6] && zoom[4] == 0xc000 / 32 && (1..=256).contains(&tiles) && fits).then_some(code)
    }

    /// Tiles along each side of the map; none while no planet's ground is in memory.
    fn side(&self, ram: &[u8], a: &Addresses) -> Option<i32> {
        let (mask, shift) = (ram.u16(a.ram.mask_x), ram.u16(self.shift));
        let is_square = mask == ram.u16(a.ram.mask_y) && (31..=1023).contains(&mask) && mask & (mask + 1) == 0;
        let is_known = ram.u8(a.ram.location_class + 1) == 4 && is_square && (1..=5).contains(&shift) && 1 << shift == (mask + 1) >> 5;
        is_known.then_some((mask + 1) >> 2)
    }

    /// The kind of ground of each tile, row by row.
    fn ground(&self, rom: &[u8], ram: &[u8], side: i32) -> Vec<u16> {
        let shift = ram.u16(self.shift);
        let kind = |x: i32, y: i32| {
            let block = ram.u8(self.grid + ((y >> 3) << shift) + (x >> 3) & 0xffff);
            let kind = rom.u8(self.blocks + block * 64 + (y & 7) * 8 + (x & 7));
            if kind < self.tiles { kind as u16 } else { 0 }
        };
        (0..side * side).map(|n| kind(n % side, n / side)).collect()
    }

    fn colours(&self, ram: &[u8]) -> [i32; 16] {
        std::array::from_fn(|n| ram.u16(self.palette + n as i32 * 2) & 0x0eee)
    }

    fn land(&self, rom: &[u8], ram: &[u8], side: i32) -> Option<Land> {
        let source = self.sets[ram.u8(self.set).min(2) as usize];
        let level = |c: i32, shift: i32| (c >> shift & 7) as u8 * 34;
        let ink = self.colours(ram).map(|c| -> Colour { [level(c, 1), level(c, 5), level(c, 9), 255] });
        let dots = (0..self.tiles * 64).map(|n| {
            let byte = rom.u8(source + n / 2);
            ink[(if n % 2 == 1 { byte } else { byte >> 4 } & 15) as usize]
        });
        Land::new(side as usize, self.ground(rom, ram, side), dots.collect())
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Site {
    pub at: Point,
    /// 1 to 4: ruins, a pyramid, an artefact, a lost piece of gear.
    pub kind: i32,
    /// There is a message to read or a thing to take.
    pub says: bool,
}

/// What is on the planet now. Places are in pixels of the world.
#[derive(Clone, Debug, PartialEq)]
pub struct Surface {
    /// The planet and its ground: another one is another map.
    pub key: String,
    /// The length of a side.
    pub world: i32,
    pub ship: Point,
    /// With its heading in degrees, 0 north.
    pub vehicle: (Point, i32),
    pub sites: Vec<Site>,
    pub deposits: Vec<Point>,
    pub ore: Vec<Ore>,
    pub elements: Vec<i32>,
    /// Per cent of the tank that a square of the map has taken on this drive.
    pub burn: Option<f64>,
}

impl Surface {
    /// The nearer way from one place to another, to the east and to the south.
    pub fn apart(&self, from: Point, to: Point) -> (f64, f64) {
        let near = |d: i32| wrapped(d, self.world - 1) as f64;
        (near(to.x - from.x), near(to.y - from.y))
    }

    /// The vehicle's place as the game writes it (its own sum, $AEF8).
    pub fn place(&self) -> String {
        let from = |n: i32| wrapped(self.world / 2 - n, self.world - 1);
        let (north, west) = (from(self.vehicle.0.y) * 360 / (self.world * 2), from(self.vehicle.0.x) * 720 / (self.world * 2));
        format!("{}{} {}{}", north.abs(), if north >= 0 { "N" } else { "S" }, west.abs(), if west >= 0 { "W" } else { "E" })
    }
}

/// How far the vehicle has gone since its tank was last filled.
#[derive(Clone, Copy)]
struct Drive {
    at: Point,
    fuel: f64,
    squares: f64,
    used: f64,
}

/// Reads the surface, and keeps the picture of its ground.
pub struct Ground {
    code: Option<Code>,
    things: Things,
    pub surface: Option<Surface>,
    /// With the brightness it was made at. The game fades the colours with the planet's day; the map keeps the brightest it
    /// has seen, so that it does not pulse with them.
    made: Option<(String, i32, Arc<Land>)>,
    /// The colours at the last look: a fade is waited out.
    colours: [i32; 16],
    drive: Option<Drive>,
}

impl Ground {
    pub fn new(rom: &[u8], a: &Addresses) -> Ground {
        Ground { code: Code::read(rom, a), things: Things::new(rom, a), surface: None, made: None, colours: [-1; 16], drive: None }
    }

    /// Whether this cartridge's surface can be shown.
    pub fn reads(&self) -> bool {
        self.code.is_some()
    }

    /// Whether its places worth a visit can be listed too.
    pub fn lists_sites(&self) -> bool {
        self.reads() && self.things.lists_sites()
    }

    /// The ground of the planet on show.
    pub fn land(&self) -> Option<&Arc<Land>> {
        self.made.as_ref().map(|m| &m.2)
    }

    /// `fuel` is the vehicle's, in per cent.
    pub fn look(&mut self, rom: &[u8], ram: &[u8], a: &Addresses, fuel: Option<f64>) {
        self.surface = None;
        let Some((code, side)) = self.code.and_then(|c| Some((c, c.side(ram, a)?))) else {
            (self.colours, self.drive) = ([-1; 16], None);
            return;
        };
        let blocks = &ram[code.grid as usize..][..((side >> 3) * (side >> 3)) as usize];
        let key = format!("{}:{}:{}", ram.u16(a.work(PLACE_LANDED)), ram.u8(code.set), shared::fnv(blocks.iter().copied()));
        let colours = code.colours(ram);
        let bright = colours.iter().map(|c| (c >> 1 & 7) + (c >> 5 & 7) + (c >> 9 & 7)).sum();
        let is_still = std::mem::replace(&mut self.colours, colours) == colours;
        let old = self.made.as_ref().filter(|m| m.0 == key).map(|m| m.1);
        if is_still && old.is_none_or(|old| bright > old) {
            if let Some(land) = code.land(rom, ram, side) {
                self.made = Some((key.clone(), bright, Arc::new(land)));
            }
        }
        if self.made.as_ref().is_some_and(|m| m.0 == key) {
            self.surface = Some(self.read(ram, a, key, side * TILE, fuel));
        }
    }

    fn read(&mut self, ram: &[u8], a: &Addresses, key: String, world: i32, fuel: Option<f64>) -> Surface {
        let mask = world - 1;
        let place = |x: i32, y: i32| at(x & mask, y & mask);
        let two = |from: i32| [ram.u16(from), ram.u16(from + 2)];
        // Until the vehicle first leaves it, the ship's place is only known as the cell landed on.
        let ship = match two(a.work(SHIP)) {
            [0, 0] => {
                let [x, y] = two(a.work(LANDING));
                place(x * (world / 128) + 16, y * (world / 64) + 16)
            }
            [x, y] => place(x + 16, y + 16),
        };
        // In the zoomed-out view a pixel of the screen is four of the world.
        let scale = if ram.u8(a.work(ZOOMED)) == 1 { 4 } else { 1 };
        let [sx, sy] = two(a.work(VEHICLE)).map(|n| ((n >> 6) - 128 + 8) * scale);
        let vehicle = place(ram.u16(a.ram.fine_x) + sx, ram.u16(a.ram.fine_y) + sy);
        let heading = crate::numbers::round((ram.u16(a.ram.heading) & 127) as f64 * 360.0 / 128.0);
        let sites = self.things.sites(ram).map(|[x, y, kind, says]| Site { at: place(x + 8, y + 8), kind, says: kind > 2 || says != 0 });
        // The addresses of the ore are known for revision 01 only.
        let ore = if a.first { Vec::new() } else { ore_cells(ram) };
        let elements = if ore.is_empty() { Vec::new() } else { (0..4).map(|n| ram.u8(ore::ELEMENTS + n)).collect() };
        Surface {
            sites: sites.collect(),
            deposits: self.things.deposits(ram).map(|[x, y]| place(x + 8, y + 8)).collect(),
            burn: fuel.and_then(|fuel| self.burnt(vehicle, fuel, mask)),
            key,
            world,
            ship,
            vehicle: (vehicle, heading),
            ore,
            elements,
        }
    }

    /// A full tank again, or a jump across the planet, begins a new drive.
    fn burnt(&mut self, at: Point, fuel: f64, mask: i32) -> Option<f64> {
        let new = Drive { at, fuel, squares: 0.0, used: 0.0 };
        let on = |d: Drive| {
            let moved = (wrapped(at.x - d.at.x, mask) as f64).hypot(wrapped(at.y - d.at.y, mask) as f64);
            let goes_on = fuel <= d.fuel && moved <= 128.0;
            goes_on.then(|| Drive { squares: d.squares + moved / 32.0, used: d.used + d.fuel - fuel, ..new })
        };
        let drive = *self.drive.insert(self.drive.and_then(on).unwrap_or(new));
        (drive.used >= 5.0 && drive.squares >= 1.0).then(|| (drive.used / drive.squares * 10.0 + 0.5).floor() / 10.0)
    }
}
