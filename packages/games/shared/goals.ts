// Generic plain-text goals checklist: unlock and complete conditions with boolean combinators,
// manual ticks, per-goal hints behind a tap, and a quiet "new goal" detector.

export type GoalGroup = "start" | "main" | "side";
export const GOAL_GROUPS: readonly GoalGroup[] = ["start", "main", "side"];

export type GoalState = "unknown" | "active" | "done";
export type GoalDoneHow = "game" | "player" | null;

/** Recursive boolean combinators over game-specific leaf conditions. */
export type GoalCond<Leaf> = Leaf | { all: readonly GoalCond<Leaf>[] } | { any: readonly GoalCond<Leaf>[] } | { done: string };

export interface GoalDef<Leaf> {
  id: string;
  group: GoalGroup;
  title: string;
  body: string;
  hint: string;
  unlock: GoalCond<Leaf>;
  /** Null when no game flag can prove completion: the player ticks it. */
  complete: GoalCond<Leaf> | null;
}

export interface GoalView {
  id: string;
  group: GoalGroup;
  state: "active" | "done";
  title: string;
  body: string;
  hint: string;
  hintShown: boolean;
  doneHow: GoalDoneHow;
  /** True when the companion cannot tick this goal itself; the player ticks it. */
  manual: boolean;
}

/** Player-made state kept between sessions: manual ticks, manual unticks, and revealed hints. */
export interface GoalRecord {
  done: string[];
  undone: string[];
  hints: string[];
}

export function emptyGoalRecord(): GoalRecord {
  return { done: [], undone: [], hints: [] };
}

/** Parse a kept goal record, ignoring malformed entries. */
export function parseGoalRecord(kept: unknown): GoalRecord {
  const k = kept as Partial<GoalRecord> | null | undefined;
  const list = (v: unknown): string[] =>
    Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0))] : [];
  return {
    done: list(k?.done),
    undone: list(k?.undone),
    hints: list(k?.hints),
  };
}

function isAll<Leaf>(c: GoalCond<Leaf>): c is { all: readonly GoalCond<Leaf>[] } {
  return typeof c === "object" && c !== null && "all" in c;
}
function isAny<Leaf>(c: GoalCond<Leaf>): c is { any: readonly GoalCond<Leaf>[] } {
  return typeof c === "object" && c !== null && "any" in c;
}
function isDone<Leaf>(c: GoalCond<Leaf>): c is { done: string } {
  return typeof c === "object" && c !== null && "done" in c;
}

/** Evaluate a goal condition tree against live game facts and already-done goal IDs. */
export function testGoalCond<Leaf>(cond: GoalCond<Leaf>, testLeaf: (leaf: Leaf) => boolean, doneIds: ReadonlySet<string>): boolean {
  if (isAll(cond)) return cond.all.length > 0 && cond.all.every((c) => testGoalCond(c, testLeaf, doneIds));
  if (isAny(cond)) return cond.any.some((c) => testGoalCond(c, testLeaf, doneIds));
  if (isDone(cond)) return doneIds.has(cond.done);
  return testLeaf(cond);
}

/**
 * Resolve every unlocked goal against live game state (`testLeaf`) and kept player actions.
 * Runs multiple passes so `{ done: id }` dependencies propagate in one snapshot.
 */
export function evaluateGoals<Leaf>(defs: readonly GoalDef<Leaf>[], testLeaf: (leaf: Leaf) => boolean, record: GoalRecord): GoalView[] {
  const playerDone = new Set(record.done);
  const playerUndone = new Set(record.undone);
  const hintsShown = new Set(record.hints);
  const unlocked = new Set<string>();
  const doneHow = new Map<string, "game" | "player">();
  const doneIds = new Set<string>();

  for (let pass = 0; pass < defs.length + 1; pass++) {
    let moved = false;
    for (const d of defs) {
      if (!unlocked.has(d.id)) {
        if (testGoalCond(d.unlock, testLeaf, doneIds)) {
          unlocked.add(d.id);
          moved = true;
        }
      }
      if (!unlocked.has(d.id) || doneIds.has(d.id)) continue;
      if (d.complete !== null && testGoalCond(d.complete, testLeaf, doneIds) && !playerUndone.has(d.id)) {
        doneIds.add(d.id);
        doneHow.set(d.id, "game");
        moved = true;
      } else if (playerDone.has(d.id)) {
        doneIds.add(d.id);
        doneHow.set(d.id, "player");
        moved = true;
      }
    }
    if (!moved) break;
  }

  const out: GoalView[] = [];
  for (const d of defs) {
    if (!unlocked.has(d.id)) continue;
    const how = doneHow.get(d.id) ?? null;
    out.push({
      id: d.id,
      group: d.group,
      state: how ? "done" : "active",
      title: d.title,
      body: d.body,
      hint: d.hint,
      hintShown: hintsShown.has(d.id),
      doneHow: how,
      manual: d.complete === null,
    });
  }
  return out;
}

/** Validate goal definitions: unique IDs, valid groups, non-empty text, valid `{ done }` refs, no cycles. */
export function validateGoals<Leaf>(defs: readonly GoalDef<Leaf>[]): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const d of defs) {
    if (!d.id) problems.push("goal has empty id");
    if (ids.has(d.id)) problems.push(`${d.id}: duplicate id`);
    ids.add(d.id);
    if (!GOAL_GROUPS.includes(d.group)) problems.push(`${d.id}: unknown group "${d.group}"`);
    if (!d.title.trim()) problems.push(`${d.id}: empty title`);
    if (!d.body.trim()) problems.push(`${d.id}: empty body`);
    if (!d.hint.trim()) problems.push(`${d.id}: empty hint`);
  }
  const deps = new Map<string, string[]>();
  for (const d of defs) {
    const refs: string[] = [];
    const walk = (c: GoalCond<Leaf>, where: string) => {
      if (isAll(c)) {
        if (!c.all.length) problems.push(`${d.id}: ${where} has empty all`);
        c.all.forEach((x) => {
          walk(x, where);
        });
      } else if (isAny(c)) {
        if (!c.any.length) problems.push(`${d.id}: ${where} has empty any`);
        c.any.forEach((x) => {
          walk(x, where);
        });
      } else if (isDone(c)) {
        if (!ids.has(c.done)) problems.push(`${d.id}: ${where} references missing goal "${c.done}"`);
        else refs.push(c.done);
      }
    };
    walk(d.unlock, "unlock");
    if (d.complete !== null) walk(d.complete, "complete");
    deps.set(d.id, refs);
  }
  const mark = new Map<string, 1 | 2>();
  const visit = (id: string, path: string[]) => {
    if (mark.get(id) === 2) return;
    if (mark.get(id) === 1) {
      problems.push(`cycle: ${[...path, id].join(" -> ")}`);
      return;
    }
    mark.set(id, 1);
    for (const r of deps.get(id) ?? []) visit(r, [...path, id]);
    mark.set(id, 2);
  };
  for (const id of deps.keys()) visit(id, []);
  return problems;
}

/**
 * Active goals that were not yet present in `before`. Returns empty when `before` is null (first
 * snapshot of a session, so existing goals never trigger a "new goal" note).
 */
export function newActiveGoals(before: ReadonlySet<string> | null, goals: readonly Pick<GoalView, "id" | "state">[]): string[] {
  if (!before) return [];
  return goals.filter((g) => g.state === "active" && !before.has(g.id)).map((g) => g.id);
}

/**
 * The primary active goal to surface on top or in a one-line strip: first active "start" goal,
 * else first active "main" goal, else first active "side" goal, else null.
 */
export function currentGoal(goals: readonly GoalView[]): GoalView | null {
  for (const group of GOAL_GROUPS) {
    const found = goals.find((g) => g.state === "active" && g.group === group);
    if (found) return found;
  }
  return null;
}
