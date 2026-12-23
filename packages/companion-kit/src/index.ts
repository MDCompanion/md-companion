// What every game's companion needs, whatever the game: the feed from our own runtime, the
// shape of what arrives on the channel, and (imported by their own paths because they use
// Node) the channel itself (sources/native.ts) and the playthrough log on disk (store.ts).
// This index holds only what can also be served to a browser page.

export { CompanionFeed } from "./feed.ts";
export type { FeedEvent } from "./feed.ts";
export { RamView, WORK_RAM_BASE, WORK_RAM_SIZE } from "./memory/source.ts";
export type { HookCallback, HookEvent, MemorySource, SnapshotCallback, SourceStatus } from "./memory/source.ts";
export type {
  PageContext,
  PageObserver,
  PagePanel,
  PagePanels,
  PanelLogic,
  PanelSetup,
  PanelSize,
  PanelStore,
  PanelTools,
} from "./pagepanels.ts";
export { PageLog, PageShelf } from "./pagelog.ts";
export type { PlaythroughLog } from "./pagelog.ts";
