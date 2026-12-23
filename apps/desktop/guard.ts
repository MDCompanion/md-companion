// Path and window checks for the PC program. No Electron here: tests call these directly.
import { isAbsolute, relative, resolve, sep } from "node:path";

/** The name the window shows. The same words as the Android app. */
export const APP_TITLE = "MD Companion";

/** Origin of the page. A standard scheme, so the host is part of the address. */
export const APP_HOST = "play";
export const APP_ORIGIN = `app://${APP_HOST}`;

/**
 * The page writes its CSS into a style element, loads its audio thread from a blob
 * address, and shows pictures from blob addresses. Everything else stays on this origin.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "worklet-src 'self' blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "frame-src 'none'",
].join("; ");

// A climb, an encoded climb, a backslash, or a null. Checked on the raw address,
// because the URL parser folds ".." away before the path is visible.
const BAD_PATH = /\\|%5c|%2e%2e|%252e|%00|\.\./i;

/** The raw path of an app:// address (query and hash removed), or null when it is not ours. */
function rawPath(requestUrl: string): string | null {
  const cut = requestUrl.split("#")[0].split("?")[0];
  const match = /^app:\/\/([^/?#]*)(\/[^?#]*)?$/i.exec(cut);
  if (!match) return null;
  if (match[1].toLowerCase() !== APP_HOST) return null;
  return match[2] ?? "/";
}

/**
 * Absolute path of the file inside `root` for this request, or null when the address
 * leaves the build folder. A request for the folder itself is index.html.
 */
export function fileInside(root: string, requestUrl: string): string | null {
  const raw = rawPath(requestUrl);
  if (raw === null || BAD_PATH.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "app:" || url.hostname !== APP_HOST || url.username || url.password) return null;
  const pathname = url.pathname === "" ? "/" : url.pathname;
  if (!pathname.startsWith("/") || pathname.startsWith("//")) return null;
  if (pathname.includes("\\") || pathname.includes("\0") || pathname.includes("%") || pathname.includes(":")) return null;
  const segs = pathname.split("/");
  segs.shift();
  if (segs.length > 0 && segs[segs.length - 1] === "") segs.pop();
  for (const seg of segs) {
    if (seg === "" || seg === "." || seg === ".." || seg.includes(":") || seg.includes("%") || seg.includes("\\")) return null;
  }
  const wanted = segs.length === 0 ? ["index.html"] : segs;
  const base = resolve(root);
  const full = resolve(base, ...wanted);
  const back = relative(base, full);
  if (back === "" || back.startsWith("..") || isAbsolute(back) || back.split(sep).includes("..")) return null;
  return full;
}

/** A new window is allowed only for the player's own panel page. */
export function panelWindowAllowed(target: string): boolean {
  if (!staysInApp(target)) return false;
  const url = new URL(target);
  return url.searchParams.get("panels") === "1" || url.searchParams.get("panel") === "1";
}

export interface ScreenBox {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Where the companion window goes. A second display gets it at that display's full size.
 * With one display it sits just to the right of the game window.
 */
export function panelPlace(
  displays: ScreenBox[],
  gameDisplayId: number,
  game: { x: number; y: number; width: number; height: number },
): { x: number; y: number; width: number; height: number } {
  const other = displays.filter((d) => d.id !== gameDisplayId);
  if (displays.length > 1 && other.length > 0) {
    const screen = other[0];
    return { x: screen.x, y: screen.y, width: screen.width, height: screen.height };
  }
  return { x: game.x + game.width + 12, y: game.y, width: 1100, height: 800 };
}

/** True when at least a 100 x 50 pixel corner of the window's title bar area lies on one of the screens. */
export function onSomeScreen(
  win: { x: number; y: number; width: number; height: number },
  screens: { x: number; y: number; width: number; height: number }[],
): boolean {
  return screens.some(
    (s) =>
      Math.min(win.x + win.width, s.x + s.width) - Math.max(win.x, s.x) >= 100 &&
      Math.min(win.y + 50, s.y + s.height) - Math.max(win.y, s.y) >= 50,
  );
}

/** A top-level navigation may stay on the page's own origin and nowhere else. */
export function staysInApp(target: string): boolean {
  const path = rawPath(target);
  return path === "/" || path === "/index.html";
}

export function trustedSender(owned: boolean, current: { url: string }, sender: { url: string } | null): boolean {
  return owned && sender === current && staysInApp(sender.url);
}

export function allowFullscreen(permission: string, deck: boolean, mainFrame: boolean, url: string | undefined): boolean {
  return permission === "fullscreen" && !deck && mainFrame && !!url && staysInApp(url);
}

/** The Steam Deck's screen, in real pixels: the size of the page in the Deck test window. */
export const DECK_SIZE = { width: 1280, height: 800 } as const;

/** Whether the program was started as the Deck test window (`--deck`). */
export function deckWindowAsked(argv: readonly string[]): boolean {
  return argv.includes("--deck");
}

/**
 * Whether Steam says this is a Steam Deck: it sets `SteamDeck=1` for what it starts there, in Game
 * Mode and in Desktop Mode alike, as game developers report from the device (Valve does not
 * document it). The Deck's trackpads count as a mouse, so the page cannot tell by itself.
 */
export function onSteamDeck(env: Readonly<Record<string, string | undefined>>): boolean {
  return env.SteamDeck === "1";
}

/**
 * The page as a handheld gets it: the same mark the handheld build writes on the page's root
 * element (packages/standalone/cli/build.ts), so the page starts with a handheld's settings
 * where the player has chosen none and offers no panel window. Null when the mark has no place.
 */
export function handheldPage(html: string): string | null {
  const tag = '<html lang="en">';
  return html.includes(tag) ? html.replace(tag, '<html lang="en" data-defaults="handheld">') : null;
}
