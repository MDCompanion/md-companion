// The look of Starflight's panels, written once for the PC page and the panel surfaces.
//
// The source below is in page units. `convert` turns every `rem` into the panel's base text size
// (`--r`) and every pixel length over 1 into `--u`, so that on the PC page (`.sf.desk`: --r 16px,
// --u 1px) the source's sizes hold, and on a second screen or the layer over the game (`.sf.touch`:
// text 5 layout units, nothing under 4 and targets 10 at Panel text Large; smaller at Medium and at
// Compact, the default) everything grows together. Pure text: tested in Node.

const SOURCE = `
  .sf { --bg: #0b0d12; --panel: #141821; --raised: #1c212d; --line: #262c3a; --text: #dfe4ec; --dim: #8a93a6; --accent: #7aa2ff; --warn: #e8c170; --bad: #ff8b82; --ok: #56d364;
    font-family: system-ui, "Segoe UI", Roboto, sans-serif; font-size: 1rem; line-height: normal; color: var(--text); box-sizing: border-box; }
  .sf * { box-sizing: border-box; }
  .sf [hidden] { display: none !important; }
  .sf .dim { color: var(--dim); }
  .sf button { font: inherit; color: var(--text); background: var(--raised); border: 1px solid var(--line); border-radius: 8px; cursor: pointer; }
  .sf button:active { background: #2a3142; }

  .sf header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 16px; padding: 10px 14px 8px; }
  .sf .date { font-size: 1.45rem; font-weight: 650; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .sf .where { font-size: 1.05rem; }
  .sf .pos { font-size: 1.05rem; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--accent); }
  .sf .pos small { color: var(--dim); font-weight: 400; }
  .sf .who { margin-left: auto; display: flex; align-items: center; gap: 10px; color: var(--dim); font-size: 0.9rem; }
  .sf .who button { padding: 4px 10px; min-height: 32px; font-size: 0.85rem; white-space: nowrap; }
  .sf .who .objnote { background: #1d2a1f; border-color: #2f6b3c; color: #b7f0c0; }
  .sf .who .link { display: flex; align-items: center; gap: 7px; background: none; border: none; padding: 6px 4px; color: var(--warn); font-size: 0.9rem; }
  .sf .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; background: var(--bad); flex: none; }
  .sf .dot.on { background: var(--ok); }
  .sf .linkinfo { flex-basis: 100%; color: var(--dim); font-size: 0.85rem; padding-top: 2px; }
  .sf .notice { margin: 0 10px 8px; background: #17251a; border: 1px solid #2f6b3c; border-radius: 8px; padding: 8px 12px; font-size: 0.95rem; }
  .sf .notice.warn, .sf .fuelwarn { background: #2a2412; border-color: #7d6a2c; }
  .sf .fuelwarn { margin: 0 10px 8px; border: 1px solid #7d6a2c; border-radius: 8px; padding: 8px 12px; font-size: 0.95rem; }
  .sf .opts { margin: 0 10px 8px; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 6px 12px; display: flex; flex-wrap: wrap; gap: 4px 18px; align-items: center; font-size: 0.9rem; }

  .sf main { flex: 1; min-height: 0; display: grid; gap: 8px 10px; padding: 0 10px 10px; }
  .sf.m-roomy main { grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.42fr) minmax(0, 0.58fr); grid-template-rows: auto auto minmax(0, 1fr); grid-template-areas: "map ship crew" "map tabs tabs" "map pane pane"; }
  .sf.m-wide main { grid-template-columns: minmax(0, 1.35fr) minmax(340px, 1fr); grid-template-rows: auto minmax(0, 1fr); grid-template-areas: "map tabs" "map pane"; }
  .sf.m-tall main { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(180px, 42%) auto minmax(0, 1fr); grid-template-areas: "map" "tabs" "pane"; }
  .sf.m-single main { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); grid-template-areas: "tabs" "pane"; }

  .sf .map { grid-area: map; position: relative; display: flex; min-width: 0; min-height: 0; background: #05070b; border-radius: 10px; overflow: hidden; }
  .sf.m-single .map { grid-area: pane; display: none; }
  .sf.m-single .map.on { display: flex; }
  .sf .cv { flex: 1; width: 100%; height: 100%; min-height: 0; display: block; touch-action: none; cursor: grab; }
  .sf .maptop { position: absolute; left: 8px; top: 8px; right: 8px; display: flex; align-items: center; gap: 10px; pointer-events: none; }
  .sf .seg { display: flex; background: #0b0d12d9; border: 1px solid var(--line); border-radius: 9px; padding: 2px; pointer-events: auto; }
  .sf .seg button { border: none; background: none; color: var(--dim); min-height: 34px; padding: 0 12px; border-radius: 7px; font-size: 0.9rem; font-weight: 600; }
  .sf .seg button.on { background: #2a3550; color: #fff; }
  .sf .seg button.vpins.on { background: #4a2440; color: #fbcfe8; }
  .sf .seg button.vrings.on { background: #1d3a4a; color: #cfe8ff; }
  .sf .maptitle { font-size: 0.9rem; color: var(--dim); text-shadow: 0 1px 2px #000; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sf .mapfoot { position: absolute; left: 8px; bottom: 8px; right: 124px; display: flex; flex-direction: column; align-items: flex-start; gap: 6px; pointer-events: none; }
  .sf .pick { position: relative; pointer-events: auto; max-width: min(460px, 100%); background: #0b0d12e6; border: 1px solid var(--line); border-radius: 8px; padding: 6px 34px 6px 10px; font-size: 0.95rem; line-height: 1.35; }
  .sf .range { font-size: 0.82rem; color: var(--dim); background: #05070bcc; border-radius: 6px; padding: 1px 6px; margin-left: -6px; }
  .sf .range:empty { display: none; }
  .sf .mapbtns { position: absolute; right: 8px; bottom: 8px; display: flex; gap: 4px; }
  .sf .mapbtns button { width: 34px; height: 44px; font-size: 1.15rem; background: #0b0d12d9; }
  @media (pointer: coarse) { .sf .mapbtns button { width: 44px; } .sf .mapfoot { right: 152px; } }

  .sf .tabs { grid-area: tabs; display: flex; background: var(--panel); border-radius: 10px; padding: 3px; gap: 2px; min-width: 0; }
  .sf .tabs button { flex: 1 1 0; min-width: 0; min-height: 40px; border: none; background: none; color: var(--dim); font-weight: 600; border-radius: 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0 6px; }
  .sf .tabs button.on { background: #2a3550; color: #fff; }
  .sf .tabs .count { font-weight: 400; opacity: 0.75; margin-left: 4px; font-variant-numeric: tabular-nums; }
  .sf.m-single .tabs button, .sf.m-tall .tabs button { padding: 0 2px; font-size: 0.9rem; }
  .sf.m-single .tabs button { font-size: 0.8rem; padding: 0 1px; }
  .sf.m-single .tabs .count, .sf.m-tall .tabs .count { display: none; }
  .sf.m-single .tabs .gcount, .sf.m-tall .tabs .gcount { display: inline; margin-left: 2px; }
  .sf .pane { grid-area: pane; display: none; flex-direction: column; min-width: 0; min-height: 0; background: var(--panel); border-radius: 10px; overflow: hidden; }
  .sf .pane.on { display: flex; }
  .sf .pane > h3 { display: none; margin: 0; padding: 10px 14px 0; font-size: 0.8rem; font-weight: 600; color: var(--dim); }
  .sf.m-roomy .pane.p-ship { grid-area: ship; display: flex; }
  .sf.m-roomy .pane.p-crew { grid-area: crew; display: flex; }
  .sf.m-roomy .pane.p-ship > h3, .sf.m-roomy .pane.p-crew > h3 { display: block; }
  .sf .scroll { flex: 1; min-height: 0; overflow: auto; }
  .sf .empty { color: var(--dim); padding: 14px; }
  .sf .unv { color: var(--warn); font-size: 0.7rem; font-weight: 400; border: 1px solid var(--warn); border-radius: 3px; padding: 0 3px; margin-left: 6px; vertical-align: middle; white-space: nowrap; }
  .sf .low { color: var(--bad); font-weight: 600; }

  .sf .shiphead { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 12px; padding: 12px 14px 4px; }
  .sf .shiphead .name { font-size: 1.35rem; font-weight: 650; }
  .sf .stats { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 8px; padding: 8px 14px; }
  .sf .stat { background: var(--raised); border-radius: 8px; padding: 7px 10px; min-width: 0; }
  .sf .stat .k { color: var(--dim); font-size: 0.78rem; }
  .sf .stat .v { font-size: 1.02rem; font-weight: 600; font-variant-numeric: tabular-nums; }
  .sf .stat .v small { color: var(--dim); font-weight: 400; font-size: 0.8rem; }
  .sf .stats.main .stat .v { font-size: 1.4rem; }
  .sf sup.q { color: var(--warn); font-size: 0.72rem; font-weight: 600; margin-left: 2px; cursor: help; }
  .sf .notes { color: var(--dim); font-size: 0.8rem; padding: 2px 14px 10px; }

  .sf table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  .sf .crew { margin: 4px 0; }
  .sf .crew td, .sf .crew th { padding: 6px 5px; text-align: right; border-bottom: 1px solid var(--line); }
  .sf .crew tr:last-child td { border-bottom: none; }
  .sf .crew th { color: var(--dim); font-weight: 500; font-size: 0.78rem; }
  .sf .crew td:first-child, .sf .crew th:first-child { text-align: left; padding-left: 14px; }
  .sf .crew td:last-child, .sf .crew th:last-child { padding-right: 14px; }
  .sf .hold { margin: 4px 0; }
  .sf .hold td, .sf .hold th { padding: 4px 5px; text-align: right; border-bottom: 1px solid var(--line); }
  .sf .hold tr:last-child td { border-bottom: none; }
  .sf .hold th { color: var(--dim); font-weight: 500; font-size: 0.78rem; }
  .sf .hold td:first-child, .sf .hold th:first-child { text-align: left; padding-left: 14px; }
  .sf .hold td:last-child, .sf .hold th:last-child { padding-right: 14px; }
  .sf .holdhead small { color: var(--dim); font-weight: 400; }
  .sf .prices { display: grid; grid-template-columns: 1fr auto 1fr auto; gap: 2px 12px; padding: 4px 14px; font-variant-numeric: tabular-nums; }
  .sf .prices b { text-align: right; font-weight: 600; }
  .sf .crew .name { font-weight: 600; }
  .sf .crew .sub { color: var(--dim); font-size: 0.82rem; }
  .sf .crew .vit { display: inline-block; width: 46px; height: 5px; border-radius: 3px; background: var(--raised); vertical-align: middle; margin-right: 6px; overflow: hidden; }
  .sf .crew .vit i { display: block; height: 100%; background: var(--ok); }
  .sf .crew .low .vit i { background: var(--bad); }

  .sf.m-tall .pcount { display: none; }
  .sf .ttools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; padding: 8px 10px 8px 14px; border-bottom: 1px solid var(--line); }
  .sf .ttotals { flex-basis: 100%; font-size: 0.9rem; color: var(--dim); font-variant-numeric: tabular-nums; }
  .sf .ttotals b { color: var(--text); font-weight: 600; }
  .sf .ttools input, .sf .jtools input { flex: 1 1 5em; min-width: 0; background: var(--bg); color: var(--text); border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; font: inherit; font-size: 0.95rem; min-height: 36px; }
  .sf .ttools .seg button { min-height: 34px; padding: 0 10px; font-size: 0.85rem; white-space: nowrap; }
  .sf .sys { border-bottom: 1px solid var(--line); }
  .sf .sys.here { box-shadow: inset 3px 0 0 var(--accent); }
  .sf .shead { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; padding: 8px 14px 2px 6px; cursor: pointer; }
  .sf .shead .stog { background: none; border: none; width: 34px; min-height: 34px; padding: 0; color: var(--dim); font-size: 0.9rem; flex: none; }
  .sf .stog i { display: inline-block; transition: transform 0.12s; font-style: normal; }
  .sf .sys.open .stog i { transform: rotate(90deg); }
  .sf .sdot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; flex: none; }
  .sf .shead .scoord { background: none; border: none; padding: 0 2px; color: var(--accent); font-size: 1.08rem; font-weight: 650; font-variant-numeric: tabular-nums; min-height: 34px; }
  .sf .shead .tag { border: 1px solid var(--accent); color: var(--accent); border-radius: 4px; padding: 0 5px; font-size: 0.75rem; white-space: nowrap; }
  .sf .smeta .scount { color: var(--text); font-size: 0.86rem; white-space: nowrap; }
  .sf .shead .splan { margin-left: auto; min-height: 32px; padding: 0 10px; font-size: 0.85rem; }
  .sf .smeta { color: var(--dim); font-size: 0.8rem; font-variant-numeric: tabular-nums; padding: 0 14px 0 48px; }
  .sf .sstrip { display: flex; flex-wrap: wrap; gap: 4px; padding: 5px 14px 9px 48px; }
  .sf .pn { display: inline-flex; align-items: center; justify-content: center; min-width: 22px; height: 22px; padding: 0 4px; border-radius: 11px; font-size: 0.78rem; font-weight: 700; color: #05070b; font-variant-numeric: tabular-nums; flex: none; }
  .sf .pn.unvisited { color: #05070b; opacity: 0.75; }
  .sf .pn.cur { outline: 2px solid #fff; outline-offset: 1px; }
  .sf .snote { color: var(--warn); font-size: 0.82rem; padding: 0 14px 8px 48px; }
  .sf .sbody { padding: 0 8px 8px 40px; }
  .sf .prow { border-top: 1px solid var(--line); }
  .sf .prow .phead { display: flex; align-items: center; gap: 8px; width: 100%; background: none; border: none; border-radius: 6px; padding: 5px 6px; min-height: 38px; text-align: left; }
  .sf .prow .phead:disabled { cursor: default; }
  .sf .phead .pst { font-weight: 600; white-space: nowrap; }
  .sf .phead .pmeta { color: var(--dim); font-size: 0.82rem; font-variant-numeric: tabular-nums; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
  .sf .phead .pmeta .tag { border: 1px solid var(--accent); color: var(--accent); border-radius: 4px; padding: 0 5px; }
  .sf .phead .pchev { color: var(--dim); font-size: 0.85rem; }
  .sf .pbody { padding: 2px 6px 8px 36px; }
  .sf .pbody .meta { color: var(--dim); font-size: 0.82rem; font-variant-numeric: tabular-nums; }
  .sf .pbody table { margin-top: 4px; }
  .sf .pbody td { padding: 2px 10px 2px 0; font-size: 0.95rem; vertical-align: top; }
  .sf .pbody td:first-child { color: var(--dim); width: 42%; }
  .sf .jtools { display: flex; align-items: center; gap: 12px; padding: 8px 10px 8px 14px; border-bottom: 1px solid var(--line); }
  .sf .jtools a { color: var(--accent); text-decoration: none; padding: 6px 2px; }
  .sf .jtools .dim { font-size: 0.85rem; white-space: nowrap; }
  .sf .jtools .jtext { margin-left: auto; min-height: 32px; padding: 0 10px; font-size: 0.85rem; white-space: nowrap; }
  .sf .lines { padding: 2px 14px 8px; }
  .sf .lines .msg { padding: 8px 0; border-bottom: 1px solid var(--line); line-height: 1.4; }
  .sf .lines .meta { color: var(--dim); font-size: 0.78rem; font-variant-numeric: tabular-nums; }
  .sf .lines .tag { border: 1px solid var(--line); border-radius: 3px; padding: 0 4px; margin-left: 6px; }
  .sf .lines .empty { padding: 12px 0; }

  .sf .ltools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 8px 10px 8px 14px; border-bottom: 1px solid var(--line); }
  .sf .rwarn { display: flex; align-items: center; gap: 6px; background: none; border: none; padding: 0; color: var(--dim); font-size: 0.88rem; min-height: 36px; text-align: left; }
  .sf .rwarn .box { flex: none; width: 18px; height: 18px; border: 2px solid var(--dim); border-radius: 3px; }
  .sf .rwarn .box.on { border-color: var(--accent); background: var(--accent); box-shadow: inset 0 0 0 2px var(--panel); }
  .sf .ltools button, .sf .lacts button, .sf .lnoteedit button, .sf .recap .rfoot button { min-height: 36px; padding: 0 12px; font-size: 0.88rem; }
  .sf .ltools .rwarn, .sf .recap .rfoot .rwarn, .sf .route .rwarn { padding: 0; }
  .sf .laddbtn { margin-left: auto; }
  .sf .laddform { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 14px; border-bottom: 1px solid var(--line); background: var(--raised); }
  .sf .laddform input, .sf .lnoteedit input { background: var(--bg); color: var(--text); border: 1px solid var(--line); border-radius: 8px; padding: 6px 8px; font: inherit; font-size: 0.95rem; min-height: 36px; }
  .sf .laddform input[type="number"] { width: 5.2em; }
  .sf .laddform input[name="note"] { flex: 1 1 10em; min-width: 0; }
  .sf .laddform .err { flex-basis: 100%; color: var(--bad); font-size: 0.85rem; }
  .sf .lead { padding: 10px 14px; border-bottom: 1px solid var(--line); }
  .sf .lead.sel { box-shadow: inset 3px 0 0 #f472b6; }
  .sf .lead.done { opacity: 0.62; }
  .sf .lhead { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; }
  .sf .lead .lcoord { background: none; border: none; padding: 0; color: var(--accent); font-size: 1.12rem; font-weight: 650; font-variant-numeric: tabular-nums; text-align: left; min-height: 32px; }
  .sf .lead .lcoord:disabled { color: var(--text); cursor: default; }
  .sf .lead .lstate { font-size: 0.75rem; border-radius: 4px; padding: 0 6px; border: 1px solid #f472b6; color: #f9a8d4; white-space: nowrap; }
  .sf .lead .lstate.visited { border-color: var(--ok); color: var(--ok); }
  .sf .lead .lstate.dismissed { border-color: var(--line); color: var(--dim); }
  .sf .lead .ldist { margin-left: auto; color: var(--dim); font-size: 0.88rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .sf .lead .lmeta { color: var(--dim); font-size: 0.8rem; font-variant-numeric: tabular-nums; }
  .sf .lead .lquote { margin: 4px 0 2px; line-height: 1.4; font-size: 0.95rem; }
  .sf mark { background: #f472b633; color: inherit; border-radius: 3px; padding: 0 2px; }
  .sf .lead .lmore { background: none; border: none; padding: 2px 4px; color: var(--accent); font-size: 0.82rem; min-height: 0; }
  .sf .lead .lnote { color: var(--warn); font-size: 0.9rem; margin: 2px 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .sf .lacts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
  .sf .lnoteedit { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
  .sf .lnoteedit input { flex: 1 1 12em; min-width: 0; }

  .sf .pintip { position: absolute; z-index: 3; max-width: min(340px, calc(100% - 16px)); background: #0b0d12f2; border: 1px solid #f472b6; border-radius: 8px; padding: 7px 10px; font-size: 0.88rem; line-height: 1.35; pointer-events: none; box-shadow: 0 4px 14px #000a; }
  .sf .pintip.pinned { pointer-events: auto; }
  .sf .pintip b { font-variant-numeric: tabular-nums; }
  .sf .pintip .dim { font-size: 0.8rem; }
  .sf .pintip button { margin-top: 6px; min-height: 32px; padding: 0 10px; font-size: 0.82rem; }

  .sf .pick .ptitle { font-weight: 600; font-variant-numeric: tabular-nums; }
  .sf .map.narrow .pick { font-size: 0.82rem; padding: 5px 30px 6px 8px; }
  .sf .map.narrow .pick .pacts { margin-top: 4px; flex-wrap: nowrap; }
  .sf .map.narrow .pick .pacts button { padding: 0 8px; font-size: 0.8rem; white-space: nowrap; }
  .sf .map.narrow .range { font-size: 0.75rem; }
  .sf .pick .pnum { font-variant-numeric: tabular-nums; }
  .sf .pick .phere { color: #f9a8d4; }
  .sf .pv { font-weight: 600; }
  .sf .pv.return { color: var(--ok); } .sf .pv.oneway { color: var(--warn); } .sf .pv.out { color: var(--bad); }
  .sf .pick .pacts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
  .sf .pick .pacts .pfly { border-color: var(--accent); }
  .sf .pick .pacts button:disabled, .sf .bcmds button:disabled { opacity: 0.4; cursor: default; }
  .sf .pick .pacts .pstop, .sf .bcmds .bstop { border-color: var(--bad); color: var(--bad); }
  .sf .pick .pline, .sf .bline { margin-top: 6px; font-size: 0.9rem; color: var(--dim); }
  .sf .pline.stopped, .sf .bline.stopped { color: var(--warn); }
  .sf .pline.done, .sf .bline.done { color: var(--ok); }
  .sf .bridge { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; padding: 8px 10px; }
  .sf .bstations { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
  .sf .bstations button { min-height: 36px; padding: 0 4px; font-size: 0.9rem; overflow: hidden; }
  .sf .bstations button.on { border-color: var(--accent); background: #1b2740; }
  .sf .bcmds { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .sf .bcmds button { min-height: 44px; font-size: 1.05rem; font-weight: 600; }
  .sf .bhead { margin: 8px 0 4px; font-size: 0.85rem; color: var(--dim); }
  .sf .bdoors button, .sf .bfly button { font-size: 0.95rem; }
  .sf .bcmds .brooms { font-weight: 500; color: var(--dim); }
  .sf .pick .pacts button { min-height: 32px; padding: 0 10px; font-size: 0.85rem; }
  .sf .pick .pclose { position: absolute; right: 2px; top: 2px; width: 32px; height: 32px; padding: 0; background: none; border: none; color: var(--dim); font-size: 1.2rem; }
  .sf .route { padding: 10px 14px; border-bottom: 1px solid var(--line); background: #171c26; }
  .sf .route:empty { display: none; }
  .sf .rthead { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; }
  .sf .rthead b { font-size: 1.02rem; }
  .sf .rthead button { margin-left: auto; }
  .sf .route button { min-height: 32px; padding: 0 10px; font-size: 0.85rem; }
  .sf .route .rwarn { min-height: 34px; font-size: 0.85rem; }
  .sf .rstops { list-style: none; margin: 6px 0 2px; padding: 0; }
  .sf .rstops li { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; padding: 4px 0; border-top: 1px solid var(--line); font-variant-numeric: tabular-nums; }
  .sf .rstops li:first-child { border-top: none; }
  .sf .rstops .rn { color: var(--dim); min-width: 1.4em; }
  .sf .rstops .rp { font-weight: 600; }
  .sf .rstops .rl { color: var(--dim); font-size: 0.86rem; }
  .sf .rstops li.short .rl { color: var(--bad); }
  .sf .rstops li button { margin-left: auto; width: 32px; padding: 0; color: var(--dim); }
  .sf .rsum { margin-top: 4px; }
  .sf .rnote { color: var(--dim); font-size: 0.8rem; margin-top: 4px; }

  .sf .recap { position: relative; margin: 0 10px 8px; background: var(--panel); border: 1px solid #34405a; border-radius: 10px; padding: 10px 14px; max-height: 55%; overflow: auto; flex: none; }
  .sf .recap h2 { margin: 0 34px 4px 0; font-size: 1.05rem; }
  .sf .recap .rline { margin: 2px 0; }
  .sf .recap .rclose { position: absolute; right: 6px; top: 6px; width: 36px; height: 36px; padding: 0; background: none; border: none; font-size: 1.3rem; color: var(--dim); }
  .sf .recap .stats { padding: 8px 0; }
  .sf .recap h3 { margin: 8px 0 2px; font-size: 0.8rem; font-weight: 600; color: var(--dim); }
  .sf .recap ul { margin: 0; padding: 0; list-style: none; }
  .sf .recap li { padding: 3px 0; line-height: 1.35; }
  .sf .recap li button { background: none; border: none; padding: 0; color: var(--accent); font-weight: 600; font-variant-numeric: tabular-nums; min-height: 28px; }
  .sf .recap .q { color: var(--dim); }
  .sf .recap .rfoot { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin-top: 8px; }
  .sf .recap .rfoot .rwarn { font-size: 0.85rem; }
  .sf .up { color: var(--ok); } .sf .down { color: var(--bad); }
  .sf.m-tall .recap, .sf.m-single .recap { max-height: 40%; }

  .sf .gtools { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding: 8px 10px 8px 14px; border-bottom: 1px solid var(--line); color: var(--dim); font-size: 0.88rem; }
  .sf .gtools b { color: var(--text); font-weight: 600; }
  .sf .ggroup { padding: 10px 14px 2px; font-size: 0.78rem; font-weight: 600; color: var(--dim); letter-spacing: 0.04em; text-transform: uppercase; }
  .sf .obj { border-bottom: 1px solid var(--line); }
  .sf .obj .ohead { display: flex; align-items: center; gap: 10px; width: 100%; background: none; border: none; border-radius: 0; padding: 8px 14px; min-height: 44px; text-align: left; }
  .sf .ohead .otick { flex: none; width: 18px; height: 18px; border-radius: 50%; border: 2px solid var(--accent); }
  .sf .obj.done .otick { border-color: var(--ok); background: var(--ok); }
  .sf .ohead .otitle { flex: 1; min-width: 0; font-weight: 600; }
  .sf .obj.done .otitle { font-weight: 500; color: var(--dim); }
  .sf .ohead .ometa { color: var(--dim); font-size: 0.8rem; white-space: nowrap; }
  .sf .ohead .ochev { color: var(--dim); font-size: 0.85rem; }
  .sf .obody { padding: 0 14px 12px 42px; }
  .sf .obody p { margin: 0 0 8px; line-height: 1.45; }
  .sf .obody h4 { margin: 10px 0 4px; font-size: 0.78rem; font-weight: 600; color: var(--dim); }
  .sf .ofrom { margin: 0; padding: 0; list-style: none; }
  .sf .ofrom li { padding: 3px 0; line-height: 1.35; font-size: 0.92rem; }
  .sf .ofrom .q { color: var(--dim); }
  .sf .obody button { min-height: 34px; padding: 0 12px; font-size: 0.86rem; }
  .sf .obody .olink { background: none; border: none; padding: 0 2px; min-height: 28px; color: var(--accent); font-size: 0.86rem; }
  .sf .olead { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding: 2px 0; }
  .sf .olead .lp { font-weight: 600; font-variant-numeric: tabular-nums; }
  .sf .ohint { margin: 4px 0; padding: 6px 10px; border-left: 3px solid var(--warn); background: #2a24121f; line-height: 1.4; }
  .sf .ohint .k { color: var(--warn); font-size: 0.78rem; font-weight: 600; }
  .sf .oconfirm { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin: 4px 0; padding: 6px 10px; border: 1px solid #7d6a2c; border-radius: 8px; background: #2a2412; font-size: 0.9rem; }
  .sf .oacts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
  .sf .odone { color: var(--ok); font-size: 0.86rem; margin: 6px 0 0; }
  .sf .gfold { display: flex; align-items: center; gap: 8px; width: 100%; background: none; border: none; border-radius: 0; padding: 10px 14px; min-height: 44px; color: var(--dim); font-weight: 600; text-align: left; }
`;

// What only one of the two homes needs; written in final units.
const EXTRA = `
  .sf.desk { --r: 16px; --u: 1px; --min: 0px; display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--bg); }
  .sf.desk.m-roomy { --r: clamp(17px, 0.45vw + 8.5px, 21px); }
  .sf.touch { --r: calc(var(--mm) * 5); --u: calc(var(--mm) * 0.3125); --min: calc(var(--mm) * 4); --fs-s: calc(var(--mm) * 4); --fs-b: calc(var(--mm) * 5); --fs-h: calc(var(--mm) * 5.5); --lh-s: calc(var(--mm) * 5); --lh-b: calc(var(--mm) * 6.5); position: relative; display: flex; flex-direction: column; width: 100%; height: 100%; gap: calc(var(--mm) * 1.5); }
  .sf.touch.ts-medium { --r: calc(var(--mm) * 4.4); --u: calc(var(--mm) * 0.275); --min: calc(var(--mm) * 3.55); --fs-s: calc(var(--mm) * 3.55); --fs-b: calc(var(--mm) * 4.4); --fs-h: calc(var(--mm) * 4.9); --lh-s: calc(var(--mm) * 4.6); --lh-b: calc(var(--mm) * 5.75); gap: calc(var(--mm) * 1.1); }
  .sf.touch.ts-compact { --r: calc(var(--mm) * 3.8); --u: calc(var(--mm) * 0.24); --min: calc(var(--mm) * 3.1); --fs-s: calc(var(--mm) * 3.1); --fs-b: calc(var(--mm) * 3.8); --fs-h: calc(var(--mm) * 4.3); --lh-s: calc(var(--mm) * 4.1); --lh-b: calc(var(--mm) * 5); gap: calc(var(--mm) * 0.8); }
  .sf.touch.ts-compact button { min-height: calc(var(--mm) * 8.5); min-width: calc(var(--mm) * 8.5); }
  .sf.touch.ts-compact .lead .lmore, .sf.touch.ts-compact .obody .olink, .sf.touch.ts-compact .recap li button, .sf.touch.ts-compact .rwarn { min-height: calc(var(--mm) * 8.5); }
  .sf.touch.ts-compact .bstations button, .sf.touch.ts-compact .bcmds button, .sf.touch.ts-compact .pick .pacts button { min-height: calc(var(--mm) * 8.5); }
  .sf.touch.ts-compact .mapbtns button, .sf.touch.ts-compact .pager button { width: calc(var(--mm) * 8.5); height: calc(var(--mm) * 8.5); }
  .sf.touch.ts-compact .pager { width: calc(var(--mm) * 8.5); }
  .sf.touch.ts-compact .p-ship .stats { grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 0.6) calc(var(--mm) * 1.5); padding: calc(var(--mm) * 0.6) calc(var(--mm) * 1.2); }
  .sf.touch.ts-compact .stat { gap: calc(var(--mm) * 1); padding: calc(var(--mm) * 0.35) calc(var(--mm) * 1.2); }
  .sf.touch.ts-compact .lines .msg { padding: calc(var(--mm) * 0.6) 0; }
  .sf.touch.ts-compact .lead { padding: calc(var(--mm) * 0.8) calc(var(--mm) * 1.2); }
  .sf.touch.ts-compact .obj .ohead { padding: calc(var(--mm) * 0.6) calc(var(--mm) * 1.2); min-height: calc(var(--mm) * 8.5); }
  .sf.touch .sfstatus { flex: none; display: flex; flex-wrap: nowrap; align-items: baseline; gap: calc(var(--mm) * 2.5); white-space: nowrap; overflow: hidden; }
  .sf.touch .sfstatus .date { font-size: var(--fs-b); }
  .sf.touch .sfstatus .where { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .sf.touch .pane, .sf.touch .map { flex: 1; min-height: 0; display: flex; }
  .sf.touch button { min-height: calc(var(--mm) * 10); min-width: calc(var(--mm) * 10); }
  .sf.touch .lead .lmore, .sf.touch .obody .olink, .sf.touch .recap li button, .sf.touch .rwarn { min-height: calc(var(--mm) * 10); }
  .sf.touch .mapbtns button { width: calc(var(--mm) * 12); height: calc(var(--mm) * 12); }
  .sf.touch .mapfoot { right: calc(var(--mm) * 2); bottom: calc(var(--mm) * 15); }
  .sf.touch .range { max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-left: 0; }
  .sf.touch .sfstatus .where, .sf.touch .sfstatus .pos { font-size: var(--fs-s); }
  .sf.touch .maptop { gap: calc(var(--mm) * 2); }
  .sf.touch .seg button { padding: 0 calc(var(--mm) * 1.2); font-size: var(--fs-s); min-width: calc(var(--mm) * 10); }
  /* The destination card keeps to its name, the verdict and its buttons, so the map stays in sight. */
  .sf.touch .pick { font-size: var(--fs-s); max-width: none; padding: calc(var(--mm) * 1) calc(var(--mm) * 11) calc(var(--mm) * 1) calc(var(--mm) * 2); }
  .sf.touch .pick .pnum, .sf.touch .pick .dim { display: none; }
  .sf.touch .pick .pacts { margin-top: calc(var(--mm) * 1); }
  .sf.touch .pick .pclose { width: calc(var(--mm) * 10); height: calc(var(--mm) * 10); }
  .sf.touch .pick:not([hidden]) + .range { display: none; }
  .sf.touch .maptitle { display: none; }
  .sf.touch .scroll { scrollbar-width: none; }
  .sf.touch .recap { position: absolute; inset: 0; margin: 0; max-height: none; z-index: 5; }
  /* The card scrolls: its x stays at the top while the lines move. */
  .sf.touch .recap .rclose { position: sticky; top: 0; float: right; right: auto; margin: 0 -8px 0 0; z-index: 1; }
  /* Ship and Crew as one card each: a name and its value on one line, two to a row; a crew member on one line. */
  .sf.touch .shiphead { padding: calc(var(--mm) * 1) calc(var(--mm) * 2) 0; }
  /* Tested on the Duo: the ship's name, captain and date were the smallest, labels and crew rows a size or two too small. */
  .sf.touch .shiphead .name { font-size: calc(var(--fs-h) * 1.3); }
  .sf.touch .shiphead .dim, .sf.touch .sfstatus .date { font-size: var(--fs-h); }
  .sf.touch .stats { grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 0.8) calc(var(--mm) * 3); padding: calc(var(--mm) * 1) calc(var(--mm) * 2); }
  .sf.touch .stat { display: flex; justify-content: flex-start; align-items: baseline; gap: calc(var(--mm) * 2); padding: calc(var(--mm) * 0.4) calc(var(--mm) * 2); white-space: nowrap; overflow: hidden; }
  .sf.touch .stat .v, .sf.touch .stats.main .stat .v { font-size: var(--fs-b); }
  .sf.touch .p-ship .stat .k, .sf.touch .p-ship .crew th, .sf.touch .p-ship .crew td, .sf.touch .p-ship .hold th, .sf.touch .p-ship .hold td { font-size: var(--fs-h); }
  .sf.touch .p-ship .stat .v, .sf.touch .p-ship .stats.main .stat .v { font-size: calc(var(--fs-h) * 1.15); }
  .sf.touch .recap .stats { padding-left: 0; padding-right: 0; }
  .sf.touch .notes { padding-top: 0; }
  .sf.touch .crew { margin: 0; }
  .sf.touch .crew td, .sf.touch .crew th { padding: calc(var(--mm) * 0.4) calc(var(--mm) * 0.8); font-size: var(--fs-s); }
  .sf.touch .crew td:first-child, .sf.touch .crew th:first-child { padding-left: calc(var(--mm) * 1.5); }
  .sf.touch .crew td:last-child, .sf.touch .crew th:last-child { padding-right: calc(var(--mm) * 1.5); }
  .sf.touch .ttools, .sf.touch .ltools, .sf.touch .jtools, .sf.touch .gtools { padding: calc(var(--mm) * 1) calc(var(--mm) * 2); gap: calc(var(--mm) * 1) calc(var(--mm) * 2); }
  .sf.touch .ttotals { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sf.touch .crew td:first-child { display: flex; align-items: baseline; gap: calc(var(--mm) * 2); }
  .sf.touch .crew .vit, .sf.touch .crew .race { display: none; }
  .sf.touch .hold { margin: 0; }
  .sf.touch .hold td, .sf.touch .hold th { padding: calc(var(--mm) * 0.4) calc(var(--mm) * 0.8); font-size: var(--fs-s); }
  .sf.touch .hold td:first-child, .sf.touch .hold th:first-child { padding-left: calc(var(--mm) * 1.5); }
  .sf.touch .hold td:last-child, .sf.touch .hold th:last-child { padding-right: calc(var(--mm) * 1.5); }
  .sf.touch .prices { padding: 0 calc(var(--mm) * 2); gap: calc(var(--mm) * 0.4) calc(var(--mm) * 2); font-size: var(--fs-s); }

  /* Step 13, the Duo's bottom screen: the map's buttons and the destination card beside the map, not on it. */
  .sf.touch .map { display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: auto minmax(0, 1fr); grid-template-areas: "top top" "cv btns"; gap: calc(var(--mm) * 1.5); background: none; border-radius: 0; overflow: visible; }
  .sf.touch .map .cv { grid-area: cv; width: 100%; height: 100%; min-width: 0; background: #05070b; border-radius: calc(var(--mm) * 1.5); }
  .sf.touch .maptop { grid-area: top; position: static; pointer-events: auto; flex-wrap: nowrap; }
  .sf.touch .map.picked .maptop { display: none; }
  .sf.touch.picking > .sfstatus { display: none; }
  .sf.touch .mapbtns { grid-area: btns; position: static; flex-direction: column; justify-content: flex-start; gap: calc(var(--mm) * 0.5); }
  .sf.touch .mapbtns button { width: calc(var(--mm) * 10); height: calc(var(--mm) * 10); }
  .sf.touch .mapbtns[hidden] { display: none; }
  .sf.touch .mapfoot { display: contents; }
  .sf.touch .range { grid-area: cv; align-self: start; justify-self: start; position: relative; z-index: 1; margin: calc(var(--mm) * 1) calc(var(--mm) * 1.5); max-width: calc(100% - var(--mm) * 3); white-space: normal; pointer-events: none; font-size: var(--fs-s); }
  /* With a destination picked, its lines take the place of the view buttons (and the status line),
     its x stays at their right, and its actions stand beside the map where the zoom buttons were;
     a pinch or the wheel still zooms. */
  .sf.touch .map.picked { grid-template-rows: auto auto auto auto minmax(0, 1fr); grid-template-areas: "t x" "v x" "d x" "h x" "cv btns"; row-gap: 0; }
  .sf.touch .map.picked .cv { margin-top: calc(var(--mm) * 1.5); }
  .sf.touch .map.picked .mapbtns { display: none; }
  .sf.touch .map.picked .pick { display: contents; }
  .sf.touch .pick .ptitle { grid-area: t; }
  .sf.touch .pick .pv { grid-area: v; }
  .sf.touch .pick .dim { display: block; grid-area: d; color: var(--dim); }
  .sf.touch .pick .dim:has(+ .dim), .sf.touch .pick .pcourse { display: none; }
  .sf.touch .pick .phere { grid-area: h; color: #fbcfe8; }
  .sf.touch .pick .pclose { position: static; grid-area: x; justify-self: end; align-self: start; font-size: calc(var(--mm) * 6); }
  .sf.touch .pick .pacts { grid-area: btns; flex-direction: column; flex-wrap: nowrap; margin: calc(var(--mm) * 1.5) 0 0; gap: calc(var(--mm) * 0.75); }
  .sf.touch .pick .pacts button { min-height: calc(var(--mm) * 10); font-size: var(--fs-s); padding: 0 calc(var(--mm) * 1.5); }

  /* Bridge: the stations in a row, the chosen station's commands two to a row, one line under them. */
  .sf.touch .bridge { gap: calc(var(--mm) * 1); padding: 0; }
  /* Five stations and four commands a row at most; a narrow column puts fewer on a row instead of cutting a name ("Engineer" is 6.4em in the game's capitals, 8 letters of 0.8em). */
  .sf.touch .bstations { gap: calc(var(--mm) * 1); font-size: var(--fs-s); grid-template-columns: repeat(auto-fit, minmax(min(100%, max(7em, calc(20% - var(--mm)))), 1fr)); }
  .sf.touch .bstations button { min-height: calc(var(--mm) * 10); font-size: 1em; padding: 0; }
  .sf.touch .bcmds { font-size: var(--fs-s); grid-template-columns: repeat(auto-fit, minmax(min(100%, max(7em, calc(25% - var(--mm)))), 1fr)); gap: calc(var(--mm) * 1); }
  .sf.touch .bcmds button { min-height: calc(var(--mm) * 10); font-size: 1em; padding: 0 calc(var(--mm) * 0.5); white-space: normal; line-height: 1.1; }
  .sf.touch .bline, .sf.touch .pick .pline { font-size: var(--fs-s); line-height: 1.15; margin-top: 0; }
  .sf.touch .bline { max-height: 2.3em; overflow: hidden; }
  .sf.touch .bhead { font-size: var(--fs-s); margin: calc(var(--mm) * 1) 0; }
  .sf.touch .bdoors { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .sf.touch .bdoors button, .sf.touch .bfly button { font-size: var(--fs-s); white-space: normal; line-height: 1.05; }
  .sf.touch .pick .pline { grid-area: h; }
  .sf.touch .pick:has(.pline) .phere { display: none; }

  /* Lines of text follow the panel text-size choice (Compact, Medium or Large). */
  .sf.touch .lines .msg, .sf.touch .lead .lquote, .sf.touch .ofrom li, .sf.touch .obody p, .sf.touch .ohint, .sf.touch .recap li { line-height: var(--lh-b); }
  .sf.touch .lines .meta, .sf.touch .lead .lmeta, .sf.touch .smeta, .sf.touch .pbody .meta, .sf.touch .notes, .sf.touch .rnote { line-height: var(--lh-s); }
  /* The Journal on a surface: no row above the list (the page counter says where you are), each entry's time and kind
     at the secondary size at the start of its first line, and the text the full width beside the page arrows. */
  .sf.touch .p-journal .jtools { display: none; }
  .sf.touch .lines { padding: 0; }
  .sf.touch .lines .msg { padding: calc(var(--mm) * 1) 0; }
  .sf.touch .lines .meta { display: inline; margin-right: calc(var(--mm) * 1.5); }
  .sf.touch .lines .tag { padding: 0 calc(var(--mm) * 0.8); margin-left: calc(var(--mm) * 1); }
  .sf.touch .jfoot { padding: calc(var(--mm) * 2) 0; }
  .sf.touch .jfoot .jtext { padding: 0 calc(var(--mm) * 2); font-size: var(--fs-s); }
  .sf.touch .lead .lquote { font-size: var(--fs-b); }

  /* Lists a page at a time: the list and, beside it, Previous, "page/pages" and Next. */
  .sf.touch .pagerow { flex: 1; min-height: 0; display: flex; gap: calc(var(--mm) * 1.5); }
  .sf.touch .pagerow > .scroll { flex: 1; min-width: 0; overflow: hidden; touch-action: none; }
  .sf.touch .pager { flex: none; display: flex; flex-direction: column; justify-content: space-between; align-items: center; width: calc(var(--mm) * 10); }
  .sf.touch .pager[hidden] { display: none; }
  .sf.touch .pager button { width: calc(var(--mm) * 10); height: calc(var(--mm) * 10); padding: 0; font-size: var(--fs-b); }
  .sf.touch .pager button:disabled { opacity: 0.35; }
  .sf.touch .pager .pgn { font-size: var(--fs-s); color: var(--dim); font-variant-numeric: tabular-nums; }
  .sf.touch .p-ship .stats { grid-template-columns: 1fr; }
  .sf.touch .crewhead, .sf.touch .holdhead { display: block; margin: calc(var(--mm) * 2) 0 calc(var(--mm) * 0.5); padding: 0 calc(var(--mm) * 2); font-size: var(--fs-s); font-weight: 600; color: var(--dim); }
`;

/**
 * The size tier of a text size of the source: secondary (under 0.98rem), body (up to 1.15rem) or
 * heading. On a panel surface each tier is one size (`--fs-s`, `--fs-b`, `--fs-h` on `.sf.touch`,
 * 4, 5 and 5.5 layout units at Panel text Large); the PC page keeps the source's own sizes.
 */
export function sizeTier(rem: number): "s" | "b" | "h" {
  return rem < 0.98 ? "s" : rem <= 1.15 ? "b" : "h";
}

/** The source with its units made the panel's own. */
export function convert(css: string): string {
  return css
    .replace(
      /font-size:\s*([\d.]+)rem/g,
      (_all, n: string) => `font-size: var(--fs-${sizeTier(Number(n))}, max(calc(var(--r) * ${n}), var(--min)))`,
    )
    .replace(/(^|[\s(,:])(-?\d*\.?\d+)px\b/g, (all, lead: string, n: string) =>
      Math.abs(Number(n)) <= 1 ? all : `${lead}calc(var(--u) * ${n})`,
    );
}

/**
 * The game's own surface map (mappanel.ts, fillSurfaceArt): the picture fills the map, and on a panel
 * surface the whole panel (the status line goes, the margins too); the view buttons, Centre and the
 * line lie over its corners. Written as it is (not converted).
 */
const SURFACE = `
  .sf .map.surfart { display: block; position: relative; overflow: hidden; background: #0b0d12; }
  .sf .map.surfart .art { position: absolute; left: 0; top: 0; display: block; touch-action: none; cursor: grab; }
  .sf .map.surfart .maptop { position: absolute; left: 8px; top: 8px; right: auto; z-index: 2; pointer-events: none; }
  .sf .map.surfart .maptop .seg { flex-direction: column; }
  .sf .map.surfart .mapbtns { position: absolute; right: 8px; top: 8px; bottom: auto; z-index: 2; flex-direction: row; }
  .sf .map.surfart .mapbtns [data-zoom="in"], .sf .map.surfart .mapbtns [data-zoom="out"] { display: none; }
  .sf .map.surfart .mapbtns [data-zoom="centre"] { width: auto; padding: 0 0.8em; }
  .sf .map.surfart .mapfoot { display: block; position: absolute; left: 8px; right: 8px; bottom: 8px; z-index: 2; pointer-events: none; }
  .sf .map.surfart .range { display: inline-block; position: static; margin: 0; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; background: #05070bcc; color: #dfe4ec; }
  .sf .map.surfart .orekey { display: table; margin-top: 4px; }
  .sf .map.surfart .orekey:empty { display: none; }
  .sf.touch.surfart { margin: calc(var(--pad, calc(var(--mm) * 1.6)) * -1); width: calc(100% + var(--pad, calc(var(--mm) * 1.6)) * 2); height: calc(100% + var(--pad, calc(var(--mm) * 1.6)) * 2); gap: 0; }
  .sf.touch.surfart > .sfstatus { display: none; }
  .sf.touch .map.surfart { display: block; border-radius: 0; }
  .sf.touch .map.surfart .maptop { position: absolute; left: calc(var(--mm) * 1.5); top: calc(var(--mm) * 1.5); }
  .sf.touch .map.surfart .mapbtns { position: absolute; right: calc(var(--mm) * 1.5); top: calc(var(--mm) * 1.5); }
  .sf.touch .map.surfart .mapbtns button { background: #0b0d12d9; }
  .sf.touch .map.surfart .mapfoot { display: block; left: calc(var(--mm) * 1.5); right: calc(var(--mm) * 1.5); bottom: calc(var(--mm) * 1.5); }
  .sf.touch .map.surfart .range { grid-area: auto; margin: 0; padding: 0 calc(var(--mm) * 1.5); border-radius: calc(var(--mm) * 1); font-size: var(--fs-s); line-height: var(--lh-b); }
`;

export const panelStyle: string = convert(SOURCE) + EXTRA + SURFACE;
