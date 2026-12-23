// The translations share product codes with other builds and often keep the original
// checksum. Only the measured files get the panels. Keep the official English copies first.
import { catalogued } from "../catalogue/catalogue.ts";
import type { GameModule } from "../../machine/src/game.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

const files: Record<string, string> = {
  "7896311B5CCB3CEF49D73A0A91F5B4566D6CC92D": "Official English (Genesis Mini)",
  "6C90E14B6DD1CE6FC33F74DC624EDC2E00FC5038": "Official English (Virtual Console)",
  "46BA5E8775A2223FE5056F54555D9CAA7D04F4E1": "Japan",
  "9ACE4F764FA9F66AAD11C52DD7E5F3A2A6CABB03": "Fan English 1.02",
  "35910C20FF610072DA75F56364E68E6E6E8E3E1E": "Fan English 1.0",
  "9B494C054800DA7206F2E7BB4ECC2E2E89FE4421": "Fan English (f1)",
  "0802DD5E90825D613DF25986AC5925AFE2F902F6": "Fan English (f2)",
  "4C320A393F5AB943BD3919F1181E140A535B714E": "Fan French",
  "4048823B013E48B11F69726279314BF97F6941EA": "Fan Russian",
  "11DDA44294B0817AC936DDF87AAE44A36985E8A1": "Japan (f1+1C)",
  C42E6D28C420C1834B122C03BD006A105CFCA6CA: "Japan (f1+2C)",
  FD0010A0BE5FE7DFDBAE0EB6426D1ABF68A4C086: "Japan (f1)",
  "77856977F491821BBC30239119F5BC8C76A17A85": "Japan (f2)",
  "930E3482EC330B3985BFC4E5775021464941F98C": "Japan (f3)",
  F57A7D39A65D99EAF16241DE5E24827743707822: "Japan (h1C)",
};
const base = catalogued({
  id: "monster-world-4",
  title: "Monster World IV",
  codes: ["G-5519", "G-9999"],
  size: 0x200000,
  files,
  save: "ram",
  runs: "runs",
});
export const game: GameModule = {
  ...base,
  wideView,
  houseRules: HOUSE_RULES,
  identify(rom) {
    const id = base.identify(rom);
    if (id.support === "supported" || id.support === "not-this-game") return id;
    return { ...id, support: "not-this-game", version: null, message: "Unknown Monster World IV build." };
  },
  // The original region check also survives in English patches marked UE.
  region(rom) {
    return rom[0x3187] === 0x39 && rom[0x3194] === 0x08 && rom[0x3198] === 0x67 ? "japan" : undefined;
  },
};
