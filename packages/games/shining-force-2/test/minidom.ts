// A small stand-in for the browser's page, enough for the panels to build themselves in Node: elements
// with attributes, classes, data and style; innerHTML parsed from the panels' own markup; the CSS
// selectors the panels use (tags, classes, ids, attributes, descendants, `:scope >`, lists); events
// by hand; a canvas whose drawing calls do nothing. Every element measures 640 by 400.
// No layout and no real CSS; a test that needs real sizes or styles needs a browser.

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
type Listener = (e: FakeEvent) => void;

export class FakeEvent {
  defaultPrevented = false;
  readonly type: string;
  target: El | null;
  constructor(type: string, target: El | null = null) {
    this.type = type;
    this.target = target;
  }
  preventDefault(): void {
    this.defaultPrevented = true;
  }
  stopPropagation(): void {}
}

export class Text {
  parent: El | null = null;
  data: string;
  constructor(data: string) {
    this.data = data;
  }
  get textContent(): string {
    return this.data;
  }
}

/** A canvas context whose every call does nothing and returns nothing useful. */
const noContext = new Proxy({} as Record<string, unknown>, {
  get: (t, k) => (k in t ? t[k as string] : k === "measureText" ? () => ({ width: 0 }) : () => undefined),
  set: () => true,
});

export class El {
  readonly tagName: string;
  parent: El | null = null;
  nodes: (El | Text)[] = [];
  attrs = new Map<string, string>();
  style: Record<string, string> & { setProperty(k: string, v: string): void } = Object.assign(Object.create(null), {
    setProperty(this: Record<string, string>, k: string, v: string) {
      this[k] = v;
    },
  });
  value = "";
  hidden = false;
  scrollTop = 0;
  readonly clientWidth = 640;
  readonly clientHeight = 400;
  readonly offsetWidth = 640;
  readonly scrollWidth = 640;
  readonly scrollHeight = 400;
  naturalWidth = 0;
  naturalHeight = 0;
  width = 0;
  height = 0;
  private listeners = new Map<string, Listener[]>();
  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }
  get children(): El[] {
    return this.nodes.filter((n): n is El => n instanceof El);
  }
  get id(): string {
    return this.attrs.get("id") ?? "";
  }
  set id(v: string) {
    this.attrs.set("id", v);
  }
  get className(): string {
    return this.attrs.get("class") ?? "";
  }
  set className(v: string) {
    this.attrs.set("class", v);
  }
  get classList() {
    const get = () => new Set(this.className.split(/\s+/).filter(Boolean));
    const put = (s: Set<string>) => (this.className = [...s].join(" "));
    return {
      contains: (c: string) => get().has(c),
      add: (...cs: string[]) => put(new Set([...get(), ...cs])),
      remove: (...cs: string[]) => {
        const s = get();
        for (const c of cs) s.delete(c);
        put(s);
      },
      toggle: (c: string, force?: boolean) => {
        const s = get();
        const on = force ?? !s.has(c);
        if (on) s.add(c);
        else s.delete(c);
        put(s);
        return on;
      },
    };
  }
  get dataset(): Record<string, string> {
    const key = (k: string) => "data-" + k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
    return new Proxy({} as Record<string, string>, {
      get: (_t, k) => (typeof k === "string" ? this.attrs.get(key(k)) : undefined),
      set: (_t, k, v) => (this.attrs.set(key(String(k)), String(v)), true),
      has: (_t, k) => this.attrs.has(key(String(k))),
    });
  }
  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, String(v));
  }
  removeAttribute(k: string): void {
    this.attrs.delete(k);
  }
  hasAttribute(k: string): boolean {
    return this.attrs.has(k);
  }
  get textContent(): string {
    return this.nodes.map((n) => n.textContent).join("");
  }
  set textContent(v: string) {
    this.replaceChildren(new Text(String(v)));
  }
  get innerHTML(): string {
    return this.nodes.map(serialise).join("");
  }
  set innerHTML(html: string) {
    this.replaceChildren(...parse(String(html)));
  }
  appendChild<T extends El | Text>(n: T): T {
    n.parent?.nodes.splice(n.parent.nodes.indexOf(n), 1);
    n.parent = this;
    this.nodes.push(n);
    return n;
  }
  append(...ns: (El | Text | string)[]): void {
    for (const n of ns) this.appendChild(typeof n === "string" ? new Text(n) : n);
  }
  prepend(...ns: (El | Text)[]): void {
    for (const n of ns.reverse()) this.insertBefore(n, this.nodes[0] ?? null);
  }
  insertBefore<T extends El | Text>(n: T, ref: El | Text | null): T {
    if (!ref) return this.appendChild(n);
    n.parent?.nodes.splice(n.parent.nodes.indexOf(n), 1);
    n.parent = this;
    this.nodes.splice(this.nodes.indexOf(ref), 0, n);
    return n;
  }
  replaceChildren(...ns: (El | Text)[]): void {
    for (const n of this.nodes) n.parent = null;
    this.nodes = [];
    for (const n of ns) this.appendChild(n);
  }
  remove(): void {
    this.parent?.nodes.splice(this.parent.nodes.indexOf(this), 1);
    this.parent = null;
  }
  contains(n: El | Text | null): boolean {
    for (let p: El | Text | null = n; p; p = p.parent) if (p === this) return true;
    return false;
  }
  all(): El[] {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  querySelectorAll<T = El>(sel: string): T[] {
    return this.all().filter((e) => e.matches(sel, this)) as T[];
  }
  querySelector<T = El>(sel: string): T | null {
    return (this.querySelectorAll<T>(sel)[0] ?? null) as T | null;
  }
  closest(sel: string): El | null {
    for (let e: El | null = this; e; e = e.parent) if (e.matches(sel)) return e;
    return null;
  }
  matches(sel: string, scope: El | null = null): boolean {
    return sel.split(",").some((s) => matchChain(this, s.trim().split(/\s+/), scope));
  }
  addEventListener(type: string, fn: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((f) => f !== fn),
    );
  }
  /** Sends the event here and up through the parents, as a click bubbles. */
  dispatchEvent(e: FakeEvent): boolean {
    e.target ??= this;
    for (let p: El | null = this; p; p = p.parent) for (const fn of p.listeners.get(e.type) ?? []) fn(e);
    return !e.defaultPrevented;
  }
  click(): void {
    this.dispatchEvent(new FakeEvent("click", this));
  }
  focus(): void {}
  blur(): void {}
  scrollIntoView(): void {}
  setPointerCapture(): void {}
  releasePointerCapture(): void {}
  getBoundingClientRect() {
    return {
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width: this.clientWidth,
      height: this.clientHeight,
      right: this.clientWidth,
      bottom: this.clientHeight,
    };
  }
  getContext(): unknown {
    return noContext;
  }
  toDataURL(): string {
    return "data:,";
  }
  /** All the text under this element, with a space between elements. */
  text(): string {
    return this.nodes
      .map((n) => (n instanceof El ? ` ${n.text()} ` : n.data))
      .join("")
      .replace(/\s+/g, " ")
      .trim();
  }
}

/** One compound selector (`button.rc[data-g="x"]`, `#id`, `*`) against one element. */
function matchOne(e: El, s: string): boolean {
  const m = /^([a-zA-Z*][\w-]*)?((?:[.#][\w-]+|\[[^\]]+\])*)$/.exec(s);
  if (!m) throw new Error(`selector not handled: ${s}`);
  if (m[1] && m[1] !== "*" && e.tagName !== m[1].toUpperCase()) return false;
  for (const part of m[2].match(/[.#][\w-]+|\[[^\]]+\]/g) ?? []) {
    if (part[0] === ".") {
      if (!e.classList.contains(part.slice(1))) return false;
    } else if (part[0] === "#") {
      if (e.id !== part.slice(1)) return false;
    } else {
      const [k, v] = part.slice(1, -1).split("=");
      if (!e.attrs.has(k)) return false;
      if (v !== undefined && e.attrs.get(k) !== v.replace(/^["']|["']$/g, "")) return false;
    }
  }
  return true;
}

/** A chain of compound selectors joined by descendant spaces or `>`, `:scope` being the element searched from. */
function matchChain(e: El, parts: string[], scope: El | null): boolean {
  const last = parts[parts.length - 1];
  if (last === ":scope") return e === scope;
  if (!matchOne(e, last)) return false;
  const rest = parts.slice(0, -1);
  if (!rest.length) return true;
  if (rest[rest.length - 1] === ">") return !!e.parent && matchChain(e.parent, rest.slice(0, -1), scope);
  for (let p = e.parent; p; p = p.parent) if (matchChain(p, rest, scope)) return true;
  return false;
}

const fromHtml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
const toHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function serialise(n: El | Text): string {
  if (n instanceof Text) return toHtml(n.data);
  const tag = n.tagName.toLowerCase();
  const attrs = [...n.attrs].map(([k, v]) => ` ${k}="${v.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`).join("");
  return VOID.has(tag) ? `<${tag}${attrs}>` : `<${tag}${attrs}>${n.nodes.map(serialise).join("")}</${tag}>`;
}

/** The panels' own markup: elements, attributes (quoted, bare or none), text, void elements, comments. */
export function parse(html: string): (El | Text)[] {
  const root = new El("root");
  let at: El = root;
  const re = /<!--[\s\S]*?-->|<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g;
  for (let m: RegExpExecArray | null; (m = re.exec(html)); ) {
    if (m[1]) {
      for (let p: El | null = at; p && p !== root; p = p.parent)
        if (p.tagName === m[1].toUpperCase()) {
          at = p.parent!;
          break;
        }
    } else if (m[2]) {
      const el = new El(m[2]);
      for (const a of m[3].matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g))
        el.attrs.set(a[1], fromHtml(a[2] ?? a[3] ?? a[4] ?? ""));
      if (el.tagName === "INPUT" || el.tagName === "OPTION") el.value = el.attrs.get("value") ?? "";
      at.appendChild(el);
      if (!m[4] && !VOID.has(m[2].toLowerCase())) at = el;
    } else if (m[5]) at.appendChild(new Text(fromHtml(m[5])));
  }
  return [...root.nodes];
}

/** Puts the stand-in page on globalThis: document, storage, canvas pictures, frames. */
export function installDom(): { document: Record<string, unknown> } {
  const html = new El("html");
  const head = new El("head");
  const body = new El("body");
  html.append(head, body);
  const store = new Map<string, string>();
  const document = {
    documentElement: html,
    head,
    body,
    title: "",
    createElement: (tag: string) => new El(tag),
    createTextNode: (s: string) => new Text(s),
    getElementById: (id: string) => html.all().find((e) => e.id === id) ?? null,
    querySelector: (s: string) => html.querySelector(s),
    querySelectorAll: (s: string) => html.querySelectorAll(s),
    addEventListener() {},
  };
  Object.assign(globalThis, {
    document,
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
    },
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    Image: class extends El {
      constructor() {
        super("img");
      }
    },
    ImageData: class {
      data: Uint8ClampedArray;
      width: number;
      height: number;
      constructor(data: Uint8ClampedArray, width: number, height: number) {
        this.data = data;
        this.width = width;
        this.height = height;
      }
    },
  });
  return { document };
}
