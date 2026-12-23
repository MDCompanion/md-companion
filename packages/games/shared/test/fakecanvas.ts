// A stand-in for a canvas and the page's `document`, for testing the map panels' painting and
// pointer handling in Node: it records the drawing calls and lets a test fire pointer events.
// Not a test file itself.

export interface FakeCall {
  name: string;
  args: unknown[];
}

export interface FakeCanvas {
  canvas: HTMLCanvasElement;
  /** Every method called on the canvas's 2D context, in order. */
  calls: FakeCall[];
  /** Calls every listener of `type` with `event`. */
  fire(type: string, event: Record<string, unknown>): void;
}

export function fakeCanvas(): FakeCanvas {
  const calls: FakeCall[] = [];
  const listeners = new Map<string, ((e: unknown) => void)[]>();
  const own: Record<string | symbol, unknown> = {
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
  };
  const ctx = new Proxy(own, {
    get(target, name) {
      if (name in target) return target[name];
      return (...args: unknown[]) => {
        calls.push({ name: String(name), args });
      };
    },
    set(target, name, value) {
      target[name] = value;
      return true;
    },
  });
  const canvas = {
    width: 0,
    height: 0,
    hidden: false,
    style: {} as Record<string, string>,
    dataset: {} as Record<string, string>,
    setAttribute() {},
    setPointerCapture() {},
    addEventListener(type: string, fn: (e: unknown) => void) {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  };
  return {
    canvas: canvas as unknown as HTMLCanvasElement,
    calls,
    fire(type, event) {
      for (const fn of listeners.get(type) ?? []) fn({ preventDefault() {}, ...event });
    },
  };
}

/** Runs `fn` with a `document` whose `createElement` makes fake canvases, then puts the old one back. */
export function withFakeDocument<T>(fn: () => T): T {
  const g = globalThis as { document?: unknown };
  const before = g.document;
  g.document = { createElement: () => fakeCanvas().canvas };
  try {
    return fn();
  } finally {
    if (before === undefined) delete g.document;
    else g.document = before;
  }
}
