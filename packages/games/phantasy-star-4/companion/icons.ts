// Small pictures for the eight elements an attack can have, drawn for these panels (not the game's
// art): eleven by eleven pixels, shown at whole scales like the game's own letters.

const COLOURS: Record<string, string> = {
  W: "#eeeeee",
  L: "#aaaaaa",
  Y: "#eecc22",
  O: "#eeaa66",
  R: "#ee2266",
  C: "#44cccc",
  G: "#66dd66",
  P: "#aa66ee",
  V: "#5533aa",
  K: "#110022",
};

const ART: Record<string, string> = {
  // A sword: blows and blades.
  force: `
.........WW
........WLW
.......WLW.
......WLW..
.....WLW...
.Y..WLW....
.YYWLW.....
..YYW......
.OYYY......
OO..YY.....
O..........`,
  // A beam that bursts where it lands: guns.
  energy: `
...........
.......C...
...C...C..C
CC..C..C.C.
WWCCC.CWC..
WWWWWWWWWCC
WWCCC.CWC..
CC..C..C.C.
...C...C..C
.......C...
...........`,
  fire: `
.....R.....
.....RR....
....RRR....
.R.RROR....
.RRROORR.R.
.RROOORRRR.
RRROYOOORR.
RROOYYYOORR
RROYWWYOOR.
.RROWWYORR.
..RRRRRRR..`,
  // A heavy dark ball.
  gravity: `
...PPPPP...
.PPWWPPPPP.
.PWWPPPPVP.
PPWPPVVVVVP
PPPPVVKVVVP
PPPVVKKKVVP
PPPVVVKVVVP
PPPPVVVVVVP
.PPPPVVVVP.
.PPPPPPPPP.
...PPPPP...`,
  ice: `
.....W.....
.W..CWC..W.
..W..W..W..
...C.W.C...
.C..WWW..C.
WWWWWCWWWWW
.C..WWW..C.
...C.W.C...
..W..W..W..
.W..CWC..W.
.....W.....`,
  holy: `
....YYY....
....YWY....
....YWY....
YYYYYWYYYYY
YWWWWWWWWWY
YYYYYWYYYYY
....YWY....
....YWY....
....YWY....
....YWY....
....YYY....`,
  lightning: `
......YYYY.
.....YYYY..
....YYYY...
...YYYY....
..YYYYYYY..
.....YYYY..
....YYY....
...YYY.....
..YYY......
..YY.......
.Y.........`,
  // A star of light.
  Efess: `
.....G.....
.....G.....
....GWG....
....GWG....
..GGWWWGG..
GGWWWWWWWGG
..GGWWWGG..
....GWG....
....GWG....
.....G.....
.....G.....`,
};
export const ICON = 11;

const urls = new Map<string, string>();
/** An element's picture as an address, made once; null for an element with none. */
export function iconUrl(element: string): string | null {
  const art = ART[element];
  if (!art || typeof document === "undefined") return null;
  const had = urls.get(element);
  if (had) return had;
  const c = document.createElement("canvas");
  c.width = c.height = ICON;
  const g = c.getContext("2d");
  if (!g) return null;
  const rows = art.trim().split("\n");
  for (let y = 0; y < ICON; y++)
    for (let x = 0; x < ICON; x++) {
      const colour = COLOURS[rows[y]?.[x] ?? ""];
      if (!colour) continue;
      g.fillStyle = colour;
      g.fillRect(x, y, 1, 1);
    }
  const url = c.toDataURL();
  urls.set(element, url);
  return url;
}
