// The place each map number is, in plain words: the map numbers are the public disassembly's
// (squidfeatures/ps4disasm, ps4.constants.asm, the MapID constants), the names our own reading of them.
// An unused number, or one whose meaning is unclear, has no name.

const NAMES = (
  "Motavia field|Dezolis field|Rykros field||||||||||||||Piata|Piata Academy|" +
  "Piata Academy near Basement|Piata Academy 2F|Academy Principal's Office|Academy Basement|" +
  "Academy Basement B1|Academy Basement B2|Piata Dorm|Piata Inn|Piata House 1|Piata Item Shop|" +
  "Piata House 2|Mile|Mile|Mile Weapon Shop|Mile House 1|Mile Item Shop|Mile House 2|Mile Inn|Zema|" +
  "Zema House 1|Zema Weapon Shop|Zema Inn|Zema House 2|Zema House 2 B1|Zema Item Shop|Birth Valley|" +
  "Birth Valley B1|||||||||||||Krup|Krup Kindergarten|Krup Weapon Shop|Krup Item Shop|Krup House|" +
  "Krup Inn|Krup Inn 2F|Molcum|Tonoe|Tonoe Storage Room|Tonoe, Gryz's House|Tonoe House 1|" +
  "Tonoe House 2|Tonoe Inn|Tonoe Basement|Tonoe Basement B1|Tonoe Basement B2|Tonoe Basement B3|" +
  "Nalya|Nalya House 1|Nalya House 2|Nalya Item Shop|Nalya House 3|Nalya House 4|Nalya House 5|" +
  "Nalya Inn|Nalya Inn 2F|Aiedo|Aiedo Bakery|Aiedo Bakery B1|Hunters' Guild|Hunters' Guild Storage|" +
  "Club Dressing Room|Club|Aiedo Weapon Shop|Aiedo Prison|Aiedo House 1|Chaz's House|Aiedo House 2|" +
  "Aiedo House 3|Aiedo House 4|Aiedo House 5|Aiedo Supermarket|Aiedo Pub|Rocky's House|" +
  "Aiedo House 6|Aiedo House 7|Kadary|Kadary Church|Kadary Pub|Kadary Pub 2F|Kadary Storage Room|" +
  "Kadary House 1|Kadary House 2|Kadary House 3|Kadary Item Shop|Kadary Inn|Kadary Inn 2F|Monsen|" +
  "Monsen Inn|Monsen House 1|Monsen House 2|Monsen House 3|Monsen House 4|Monsen House 5|" +
  "Monsen Item Shop|Termi|Termi Item Shop|Termi House 1|Termi Weapon Shop|Termi Inn|Termi House 2|" +
  "Passageway|Zio Fort|Zio Fort|Zio Fort 2F|Zio Fort 3F West|Zio Fort West Tunnel|" +
  "Zio Fort, Juza's Room|Zio Fort East Tunnel|Zio Fort 3F East|Zio Fort 4F|Zio Fort 5F|Ladea Tower|" +
  "Ladea Tower 2F|Ladea Tower 3F|Ladea Tower 4F|Ladea Tower 5F|Ladea Tower 6F|Island Cave|" +
  "Island Cave 2F|Island Cave 2F|Island Cave|Island Cave B1|Island Cave 3F|Island Cave 4F|" +
  "Soldiers' Temple, Outside|Soldiers' Temple|Valley Maze|Valley Maze|Valley Maze|Valley Maze|" +
  "Valley Maze|Valley Maze|Valley Maze|Bio-plant|Bio-plant|Bio-plant||Bio-plant B1|Bio-plant B2|" +
  "Bio-plant B2|Bio-plant B3|Bio-plant B3|Bio-plant B4|Bio-plant B4|Bio-plant B4|Wreckage|Wreckage|" +
  "Wreckage|Wreckage 2F|Wreckage 2F|Wreckage 3F|Wreckage 3F|Wreckage 3F|Wreckage 3F|Machine Center|" +
  "Machine Center B1|Machine Center B1|Plate System|Plate System 2F|Plate System 3F|" +
  "Plate System 4F|Plate System 5F|Motavia Spaceport|Climate Center|Climate Center 2F|" +
  "Climate Center 3F|Climate Center 4F|Weapon Plant|Weapon Plant 2F|Weapon Plant 3F|" +
  "Weapon Plant 4F|Vahal Fort|Vahal Fort 2F|Vahal Fort 3F|Vahal Fort 4F|Nurvus|Nurvus|Nurvus B1|" +
  "Nurvus B2|Nurvus B3|Nurvus B1 Tunnel|Nurvus B4|Nurvus B4|Dezolis Spaceport|Nurvus B5|" +
  "Nurvus B3 Tunnel|Nurvus|Valley Maze Outside|Valley Maze Outside|Passageway near Aiedo|" +
  "Passageway near Kadary|||||Uzo|Uzo House 1|Uzo House 2|Uzo Inn|Uzo House 3|Uzo Item Shop|" +
  "Torinco|Culver's House|Torinco House 1|Torinco House 2|Torinco Item Shop|Torinco Inn|" +
  "Monsen Cave|Rappy Cave|||Le Roof's Room||Strength Tower|Strength Tower 2F|Strength Tower 3F|" +
  "Strength Tower 4F|Strength Tower 5F|Courage Tower|Courage Tower 2F|Courage Tower 3F|" +
  "Courage Tower 4F|Courage Tower 5F|Anger Tower|Anger Tower 2F|Anger Tower 3F||The Edge|The Edge|" +
  "The Edge|The Edge|The Edge|The Edge|The Edge|The Edge|The Edge||||||||||||||||||||||||Tyler|" +
  "Tyler House 1|Tyler Weapon Shop|Tyler Item Shop|Tyler House 2|Tyler Inn|Zosa|Zosa House 1|" +
  "Zosa House 2|Zosa Weapon Shop|Zosa Item Shop|Zosa Inn|Zosa House 3|Meese|Meese House 1|" +
  "Meese Item Shop 2|Meese Item Shop 1|Meese Weapon Shop|Meese Inn|Meese Clinic|Meese Clinic 2F||" +
  "Jut|Jut House 1|Jut House 2|Jut House 3|Jut House 4|Jut House 5|Jut Weapon Shop|Jut Item Shop|" +
  "Jut House 6|Jut House 6 2F|Jut House 7|Jut House 8|Jut Inn|Jut Church|Ryuon|Ryuon Item Shop|" +
  "Ryuon Weapon Shop|Ryuon House 1|Ryuon House 2|Ryuon House 3|Ryuon Pub|Ryuon Inn|Raja Temple|" +
  "Reshel 1|Reshel 2|Reshel 3|Reshel 2 House|Reshel 2 Weapon Shop|Reshel 3 House 1|" +
  "Reshel 3 Item Shop|Reshel 3 House 2|Reshel 3 Weapon Shop|Reshel 3 Inn|Reshel 3 House 3|" +
  "Myst Vale|Myst Vale|Myst Vale|Myst Vale|Myst Vale|Elsydeon Cave|Elsydeon Cave B1|Hangar|" +
  "Gumbious Entrance|Gumbious|Gumbious 2F|Gumbious B1|Gumbious B2|Gumbious B2|" +
  "Esper Mansion Entrance|Esper Mansion|Esper Mansion West Room|Esper Mansion East Room|" +
  "Esper Mansion North|Esper Mansion North East Room|Esper Mansion North West Room|" +
  "Esper Mansion Courtyard|Inner Sanctuary|Inner Sanctuary B1|Air Castle|Air Castle|Air Castle|" +
  "Air Castle|Air Castle|Air Castle|Air Castle 2F|Air Castle 2F|Air Castle 2F|Air Castle 2F|" +
  "Air Castle Inner|Air Castle 2F|Air Castle 2F|Air Castle 2F|Air Castle|Air Castle|Air Castle 2F|" +
  "Air Castle 2F|Air Castle 2F|Air Castle 3F|Air Castle, XeA-Thoul's Room|Air Castle Inner B1|" +
  "Air Castle Inner B1|Air Castle Inner B1|Air Castle Inner B2|Air Castle Inner B3|" +
  "Air Castle Inner B4|Air Castle Inner B5|Zelan Space|Zelan|Zelan 2F|Kuran Space|Kuran|Kuran 2F|" +
  "Kuran 3F|Kuran 2F|Kuran 2F|Kuran 2F|Kuran 3F|Kuran 2F|Kuran 4F|Garuberk Tower|Garuberk Tower|" +
  "Garuberk Tower|Garuberk Tower|Garuberk Tower|Garuberk Tower|Garuberk Tower|Air Castle Space"
).split("|");

/** The place's name for a map number (AreaView.map), or null when it has none. */
export function mapName(map: number): string | null {
  return NAMES[map] || null;
}
