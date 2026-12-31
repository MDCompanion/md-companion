// SPDX-License-Identifier: GPL-3.0-only
use crate::{Reader, Status};
use mdengine::renderer::{name_table_a, name_table_b};
use mdpages::console::{colour, is_dark, tile};
use mdpages::ui::{when, Colour, Own, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Shelf, Style};
use shared::{Bytes, View};

struct Item {
    name: String,
    icon: Vec<Colour>,
}

impl Item {
    // The US cartridge's icons are four rows of four cells from a 40-cell-wide map.
    fn read(rom: &[u8], id: i32) -> Option<Item> {
        let from = 0x6c440 + id as usize * 16;
        let name = std::str::from_utf8(rom.get(from..from + 16)?).ok()?.trim_matches([' ', '\0']);
        let map = rom.address(0x2780 + id * 4).checked_sub(0x880000)?;
        if !(0x54f8..=0x5648).contains(&map) {
            return None;
        }
        let mut icon = vec![[0; 4]; 32 * 32];
        for cell in 0..16 {
            let entry = rom.u16(map + 80 * (cell / 4) + 2 * (cell % 4)) as u16;
            if entry & 0x7ff >= 326 {
                return None;
            }
            for (i, pixel) in tile(&rom[0x2c38..0x54f8], entry).into_iter().enumerate() {
                if pixel != 0 {
                    let x = cell as usize % 4 * 8 + i % 8;
                    let y = cell as usize / 4 * 8 + i / 8;
                    // The palette table starts at colour 1. Items use the second palette.
                    icon[y * 32 + x] = colour(rom.u16(0x5dba + (15 + i32::from(pixel)) * 2) as u16);
                }
            }
        }
        Some(Item { name: mdpages::sentence::case(name), icon })
    }
}

pub struct Inventory {
    items: Vec<Item>,
    status: Option<Status>,
    changed: bool,
}

impl Inventory {
    pub fn new(rom: &[u8]) -> Option<Self> {
        let items = (0..=10).map(|id| Item::read(rom, id)).collect::<Option<_>>()?;
        Some(Inventory { items, status: None, changed: true })
    }
}

// A previous level's values can outlive its picture. Look for the top of the gold
// inventory frame in the visible columns of the console's own tile maps.
fn has_frame(c: &Console) -> bool {
    let v = c.vdp;
    if is_dark(v) || !v.h40() {
        return false;
    }
    let window = i32::from(v.reg[3] & 0x3c) << 10;
    [name_table_a(v), name_table_b(v), window].into_iter().any(|base| {
        (32..40).all(|x| v.vram[..].u16(base + 2 * x) & 0x7ff == c.rom.u16(0x54f8 + 2 * x) & 0x7ff)
    })
}

const STYLE: &str = "
.bt { height: 100%; overflow-y: auto; font-size: calc(4.5 * var(--mm)); line-height: 1.2; color: #fff7dc; }
.bt .line { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 0.5em; font-size: calc(5 * var(--mm)); }
.bt b { font-weight: bold; color: #ffcf55; }
.bt .track { height: 0.7em; background: #222e46; margin: 0.2em 0 0.5em; }
.bt .energy { height: 100%; background: #598fff; }
.bt .bag { display: grid; grid-template-columns: 1fr 1fr; gap: 0.25em; margin-top: 0.4em; }
.bt .small { grid-template-columns: 1fr; }
.bt .slot { display: flex; align-items: center; gap: 0.3em; min-height: calc(10 * var(--mm)); padding: 0 0.2em; background: #080910; border: 2px solid #434350; }
.bt .ready { border-color: #ffcf55; background: #36230b; }
";

impl shared::pages::Follows for Inventory {}

impl Game for Inventory {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[STYLE], letters: [4.5, 5.0], look: &[] };

    fn after_frame(&mut self, c: &Console, _: &mut Kept) {
        let next = Reader.read(c.rom, c.ram, c.frame).filter(|_| has_frame(c));
        self.changed |= self.status != next;
        self.status = next;
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("inventory", "Inventory")]
    }

    fn pictures(&self, shelf: &mut Shelf<()>) {
        if let Some(status) = self.status {
            for id in status.items.into_iter().filter(|&id| id != 0) {
                let item = &self.items[id as usize];
                shelf.add(&item.name, 32, 32, |x, y| item.icon[y * 32 + x]);
            }
        }
    }

    fn page<'a>(&'a self, _: &str, room: Room<'a>, p: &mut Page<'a, Act<()>>) {
        p.el("div", &["bt"], |p| {
            let Some(s) = self.status else {
                p.text("Energy and items appear with the inventory in a level.");
                return;
            };
            let held = s.items.iter().filter(|&&id| id != 0).count();
            let active = s.items[s.selected];
            p.el("div", &["line"], |p| {
                const HEAL_POTION: i32 = 4;
                // Only the six-mark gauge is known. The reader clamps negative energy to zero.
                if active == HEAL_POTION && s.capacity == 6 && s.energy > 0 {
                    let missing = s.capacity - s.energy;
                    if missing == 0 {
                        p.say("b", &[], "Full energy");
                    } else {
                        p.say("b", &[], &format!("Energy · {missing} missing"));
                    }
                } else {
                    p.say("b", &[], "Energy");
                }
                p.say("span", &[], &format!("{} / {}", s.energy, s.capacity));
            });
            p.el("div", &["track"], |p| {
                let fill = Own::percent(100.0 * s.energy as f32 / s.capacity as f32);
                p.sized("div", &["energy"], fill, |_| {});
            });
            p.el("div", &["line"], |p| {
                if active != 0 {
                    p.say("b", &[], &format!("Ready · {}", self.items[active as usize].name));
                } else {
                    p.say("b", &[], if held == 0 { "Empty" } else { "No item selected" });
                }
                p.say("span", &[], &format!("{held} / 8 slots"));
            });
            p.el("div", &["bag", when(room.units() < 84.0, "small")], |p| {
                for (slot, id) in s.items.into_iter().enumerate() {
                    p.el("div", &["slot", when(id != 0 && slot == s.selected, "ready")], |p| {
                        let item = &self.items[id as usize];
                        if let Some(icon) = room.picture(&item.name) {
                            p.picture(&[], icon, room.unit * 10.0, room.unit * 10.0);
                        }
                        p.text(&item.name);
                    });
                }
            });
        });
    }

    fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
        None
    }
}

#[test]
fn read_selected_item_and_clear_the_page_when_the_frame_goes() {
    use mdengine::vdp::Vdp;
    use mdpages::{ui::Screen, Surface};

    // Synthetic cartridge, console layer and SDRAM. The selected item is not the first.
    let mut rom = vec![0; 0x70000];
    for id in 0..=10 {
        let at = 0x2780 + 4 * id;
        rom[at..at + 4].copy_from_slice(&0x8854f8u32.to_be_bytes());
    }
    rom[0x6c450..0x6c454].copy_from_slice(b"TOOL");
    rom[0x6c490..0x6c494].copy_from_slice(b"PACK");
    let mut vdp = Vdp::new(false);
    vdp.reg[1] = 0x40;
    vdp.reg[12] = 1;
    vdp.cram[2] = 0xeee;
    for x in 32..40 {
        rom[0x54f8 + x * 2 + 1] = x as u8;
        vdp.vram[x * 2 + 1] = x as u8;
    }
    let mut ram = vec![0; 0x40000];
    ram[0x39b9c..0x39ba0].copy_from_slice(&0x06000020u32.to_be_bytes());
    ram[0x21] = 4;
    ram[0x3c277] = 6;
    ram[0x3c431] = 2;
    ram[0x3c433] = 1;
    ram[0x3c435] = 5;
    let page = Inventory::new(&rom).unwrap();
    let screen = Screen { width: 800.0, height: 600.0, unit: 6.0, ratio: 1.0 };
    let mut surface = Surface::new(page, screen, Kept::default()).unwrap();
    let mut show = |vdp: &Vdp, ram: &[u8]| {
        surface.after_frame(&Console { vdp, ram, more: &[], rom: &rom, frame: 3, battery: &[] }, 0.0);
        surface.show(0.0);
        assert!(surface.ui().faults().is_empty(), "{:?}", surface.ui().faults());
        surface.ui().said()
    };
    let bag = show(&vdp, &ram);
    assert!(bag.contains("4 / 6") && bag.contains("Ready · Pack") && bag.contains("Tool"), "{bag}");
    assert!(bag.contains("2 / 8 slots") && bag.matches("picture").count() == 2);
    vdp.vram.fill(0);
    assert!(!show(&vdp, &ram).contains("Pack"));
    assert!(Reader.read(&rom, &ram[..0x10000], 0).is_none());
}
