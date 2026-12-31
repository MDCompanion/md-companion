// The test report's mark (F6, Select + Y, or the Mark button) and saving the report: the
// settings in force go with each mark; the report goes to the app, or downloads as a file.

import { effectiveEffect, effectiveFilter } from "./filters.ts";
import type { PresentMode } from "./filters.ts";
import type { GlPresenter } from "./present.ts";
import { folderBridge } from "./folders.ts";
import { reportBridge, reportFileName } from "./report.ts";
import type { TestReport } from "./report.ts";
import type { PlayerState } from "./state.ts";

export interface MarkParts {
  state: PlayerState;
  settings: Record<string, string>;
  report: TestReport;
  /** The log's lines, which a mark copies the last seconds of. */
  logLines: string[];
  present: GlPresenter | null;
  presentMode: () => PresentMode;
  effectiveZoom: () => number;
  fillZoom: () => number;
  worldZoom: { active: boolean };
  /** The touch buttons' box (touch.ts), which has the Mark button. */
  touchEl: HTMLElement;
  say: (text: string, ms?: number) => void;
  log: (text: string) => void;
}

export function markReport(parts: MarkParts) {
  const { state, settings, report, logLines, present, presentMode, effectiveZoom, fillZoom, worldZoom, touchEl, say, log } = parts;
  /** The settings in force, in one line, for a mark in the test report. */
  const settingsLine = (): string => {
    const tweaks = Object.keys(settings)
      .filter((k) => k.startsWith("house.") && settings[k] !== "off")
      .map((k) => `${k.slice(6)} ${settings[k]}`);
    return [
      `view ${settings.view}`,
      `zoom ${effectiveZoom() === 0 ? `Auto (${fillZoom()}x)` : `${effectiveZoom()}x`}${worldZoom.active ? " (world map)" : ""}`,
      `filter ${effectiveFilter(settings.filter, presentMode())}`,
      `effect ${effectiveEffect(settings.effect, presentMode())}`,
      `shape ${settings.shape}`,
      `game speed ${settings.gameSpeed}`,
      `even scrolling ${settings.evenScroll}`,
      `presenter ${presentMode() === "gl" ? present!.kind : "2D canvas"}`,
      state.paused ? "paused" : "",
      tweaks.length ? `tweaks: ${tweaks.join(", ")}` : "tweaks: none",
    ]
      .filter(Boolean)
      .join(", ");
  };
  /** "Mark this moment": the last seconds and the settings go into the report (report.ts, TestReport.mark). */
  function markNow(): void {
    const n = report.mark(state.machine ? state.machine.frame : 0, settingsLine());
    log(`test report: mark ${n}`);
    say(`Marked ${n}`, 1000);
  }
  /** Saves the report: through the Android app's save dialog where there is one, else as a download. */
  function saveReport(): void {
    const when = new Date();
    const name = reportFileName(when);
    const text = report.text(logLines, when);
    const bridge = reportBridge();
    if (bridge && typeof bridge.saveTextFile === "function") {
      try {
        bridge.saveTextFile(name, text); // the app answers through megadriveReportSaved
        log(`test report: handed to the app (${text.length} characters)`);
      } catch (error) {
        log(`test report: the app did not take it (${String(error)})`);
        say("Could not save the report.");
      }
      return;
    }
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    log(`test report: given to the system as ${name} (${text.length} characters)`);
    // The PC program says how its save dialog ended (megadriveReportSaved); a browser says nothing.
    say(folderBridge() ? "Saving report…" : `Downloading ${name}.`);
  }
  // The Android app says how its save dialog ended: "ok", "cancel", "fail", "lost" or "unfinished" (MainActivity, PendingExport).
  (window as unknown as Record<string, unknown>).megadriveReportSaved = (result: string) => {
    log(`test report: app says ${result}`);
    say(
      {
        ok: "Report saved.",
        cancel: "Report not saved.",
        lost: "Save failed. Any file you replaced is lost. Save the report under a new name.",
        unfinished: "The report is incomplete. Save it again under a new name.",
      }[result] ?? "Could not save the report.",
    );
  };
  const markTouch = touchEl.querySelector(`[data-touch="mark"]`) as HTMLElement;
  const syncMarkButton = () => {
    markTouch.hidden = settings.markbutton !== "on";
  };
  syncMarkButton();
  return { markNow, saveReport, syncMarkButton };
}
