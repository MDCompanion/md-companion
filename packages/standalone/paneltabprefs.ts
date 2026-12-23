// Device preferences for companion navigation, independent of the current game.
export type OptionalPanel = "saves" | "tweaks";

const prefix = "psc.showAsTab.";

export class PanelTabPreferences {
  private readonly values = { saves: false, tweaks: false };
  private readonly listeners = new Set<() => void>();

  private readonly host: Pick<Window, "localStorage" | "addEventListener"> | undefined;

  constructor(host?: Pick<Window, "localStorage" | "addEventListener">) {
    this.host = host;
    this.read();
    host?.addEventListener("storage", (event) => {
      if (event.key === null) this.read();
      else if (event.key === prefix + "saves") this.update("saves", event.newValue === "1");
      else if (event.key === prefix + "tweaks") this.update("tweaks", event.newValue === "1");
    });
  }

  has(id: string): boolean {
    return (id === "saves" || id === "tweaks") && this.values[id];
  }

  set(id: OptionalPanel, on: boolean): void {
    try {
      this.host?.localStorage.setItem(prefix + id, on ? "1" : "0");
    } catch {
      // Keep this choice for the session when storage is unavailable.
    }
    this.update(id, on);
  }

  onChange(listener: () => void): void {
    this.listeners.add(listener);
  }

  private read(): void {
    try {
      if (!this.host) return;
      for (const id of ["saves", "tweaks"] as const) {
        this.update(id, this.host.localStorage.getItem(prefix + id) === "1");
      }
    } catch {
      // The current choices still work without storage.
    }
  }

  private update(id: OptionalPanel, on: boolean): void {
    if (this.values[id] === on) return;
    this.values[id] = on;
    for (const listener of this.listeners) listener();
  }
}

export const panelTabPreferences = new PanelTabPreferences(typeof window === "undefined" ? undefined : window);
