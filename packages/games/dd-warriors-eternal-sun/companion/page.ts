// Warriors of the Eternal Sun's party beside the game. Browser only. Read from /companion/panels
// (?panels=1 shows the panel without the game).

interface MemberView {
  name: string;
  job: string;
  level: number;
  hp: number;
  hpMax: number;
  attributes: number[];
  experience: number;
  gold: number;
}

const $ = (id: string) => document.getElementById(id)!;
const alone = new URLSearchParams(location.search).get("panels") === "1";
const ATTRIBUTE_NAMES = ["STR", "INT", "WIS", "DEX", "CON", "CHA"];

function add(host: HTMLElement, tag: string, cls: string, text = ""): HTMLElement {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  el.textContent = text;
  host.appendChild(el);
  return el;
}

let drawn = "";
function drawParty(party: MemberView[]): void {
  const key = JSON.stringify(party);
  if (key === drawn) return;
  drawn = key;
  const host = $("party");
  host.textContent = "";
  if (party.length === 0) {
    add(host, "div", "dim", "No party yet");
    return;
  }
  for (const m of party) {
    const row = add(host, "div", "member");
    add(add(row, "div", ""), "b", "", m.name);
    const state = m.hp === 0 ? "down" : m.hp * 2 <= m.hpMax ? "hurt" : "";
    add(row, "div", `nums ${state}`, `HP ${m.hp}/${m.hpMax}`);
    const bar = add(row, "div", `bar ${state}`);
    add(bar, "i", "").style.width = `${Math.max(0, Math.min(100, (100 * m.hp) / Math.max(1, m.hpMax)))}%`;
    add(row, "div", "more", `${m.job}, level ${m.level}; experience ${m.experience}; gold ${m.gold}`);
    add(row, "div", "more", m.attributes.map((v, i) => `${ATTRIBUTE_NAMES[i]} ${v}`).join("  "));
  }
}

async function tick(): Promise<void> {
  try {
    const panels = (await (await fetch("/companion/panels")).json()) as { party: MemberView[] };
    drawParty(panels.party);
  } catch {
    drawn = "";
    $("party").textContent = "Waiting for the game";
  }
  setTimeout(() => void tick(), 250);
}

if (!alone) {
  document.body.classList.add("native");
  const player = (await import("/packages/player/player.ts" as string)) as {
    mountPlayer(el: HTMLElement, game: unknown, place?: { storagePrefix?: string; canChangeGame?: boolean }): void;
  };
  const chosen = (await import("/game.js" as string)) as {
    game: { title: string };
    place: { storagePrefix?: string; canChangeGame?: boolean };
  };
  document.title = chosen.game.title;
  player.mountPlayer($("gamehost"), chosen.game, chosen.place);
}
void tick();
