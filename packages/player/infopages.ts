// The menu's other pages: the Advanced section (help, the console, the diagnostics), the test report, About, and a question to confirm.

import { OFF_ON } from "./choices.ts";
import { keyLabel, MARK_KEY, PAD_BACK, PAD_MARK, padButtonLabel } from "./controls.ts";
import { folderBridge } from "./folders.ts";
import { aboutHtml, aboutInfo } from "./menu.ts";
import type { MenuPage } from "./menu.ts";
import { reportBridge } from "./report.ts";
import { esc, pageHelpers } from "./pagekit.ts";
import { systemRows } from "./settingpages.ts";
import { controllerFirst, touchOffered } from "./touch.ts";
import type { PageView } from "./pagekit.ts";

/** The Advanced section: how the player works and About, the console's rows, then the diagnostics for finding what went wrong. */
export function infoPage(id: string, v: PageView): MenuPage {
  const { wideAvailable, present } = v;
  const { choice, extraRows } = pageHelpers(v);
  return {
    id,
    title: "Advanced",
    items: [
      { id: "help", label: "Help", kind: "page", hint: "Controls, saving, speed and display." },
      { id: "about", label: "About", kind: "page", hint: "Version and licence." },
      ...(folderBridge()
        ? [
            {
              id: "folders",
              label: "Folders",
              kind: "page" as const,
              hint: "Find your ROMs, saves and settings.",
            },
          ]
        : []),
      ...systemRows(v),
      {
        ...choice("log", "Log", OFF_ON, "Show the input and error log under the game."),
        group: "Diagnostics",
      },
      choice("input", "Input display", OFF_ON, "Show the controller name and buttons the game receives."),
      choice("fps", "Frame rate", OFF_ON, "Show speed, frame timing, held and skipped frames and picture size."),
      ...(wideAvailable && present && present.gl2
        ? [choice("gpu", "Widescreen on GPU", OFF_ON, "Use the GPU for Fill. Turn off if edges look wrong.")]
        : []),
      {
        id: "report",
        label: "Test report",
        kind: "page",
        hint: "Mark glitches as you play, then save a report to share.",
      },
      ...extraRows("advanced"),
    ],
  };
}

export function reportPage(id: string, v: PageView): MenuPage {
  const { report } = v;
  const { choice } = pageHelpers(v);
  const marks = report.marksMade;
  return {
    id,
    title: "Test report",
    body: `<p>Check for game file names before sharing. The report includes your device, settings, speed, recent events and the 15 seconds before each mark. It excludes folder names, game data and saves.</p>`,
    items: [
      {
        id: "mark",
        label: "Mark this moment",
        kind: "action",
        detail: marks ? `${marks} so far` : "",
        hint: controllerFirst() ? "Mark a glitch in the report." : `Press ${keyLabel(MARK_KEY)} during play to mark a glitch.`,
      },
      {
        id: "savereport",
        label: "Save report",
        kind: "action",
        hint: reportBridge()?.saveTextFile ? "Save a text file on this device." : "Download a text file.",
      },
      choice(
        "markbutton",
        "Mark button",
        OFF_ON,
        `During play, ${touchOffered() ? "tap Mark or " : ""}press ${padButtonLabel(PAD_BACK)} + ${padButtonLabel(PAD_MARK)} on a controller.`,
      ),
      { id: "back", label: "Back", kind: "action" },
    ],
  };
}

export function aboutPage(id: string): MenuPage {
  return { id, title: "About", body: aboutHtml(aboutInfo()), items: [{ id: "back", label: "Back", kind: "action" }] };
}

/** A question with Cancel and its "yes" (the menu's `ask`). */
export function confirmPage(id: string, asking: NonNullable<PageView["asking"]>): MenuPage {
  return {
    id,
    title: asking.title,
    body: `<p>${esc(asking.body)}</p>`,
    items: [
      { id: "cancel", label: asking.no, kind: "action" },
      { id: "yes", label: asking.yes, kind: "action" },
    ],
  };
}
