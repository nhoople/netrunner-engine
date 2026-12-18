/**
 * PROTOTYPE (FX-hidden-sweep-1): every card effect, played twice with only
 * the other seat's hidden cards changed. The other seat's view must not
 * differ (CR 10.2.2a, 10.2.2b, 8.1.4a).
 *
 * Skipped: unfinished. world() puts an unrezzed asset in HQ's root, which
 * putCard refuses (CR 4.6.6e); move it to a remote first. The judged list
 * is in netrunner-engine PR #1266; the next FX-hidden-sweep slice finishes it.
 */
import { describe, expect, it } from "vitest";
import { evalEffect, getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Effect } from "../../../src/effects/ir/effect.js";
import { loadCardCatalog } from "../../../src/cards/load.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import { newGame } from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";

type Side = "corp" | "runner";

/** The hidden cards of one side, in world A and world B (same ids). */
const HIDDEN: Record<
  Side,
  { zone: ZoneId; id: string; a: string; b: string; facedown?: boolean }[]
> = {
  runner: [
    { zone: "runner:grip", id: "hw-g1", a: "sure-gamble", b: "corroder" },
    { zone: "runner:grip", id: "hw-g2", a: "daily-casts", b: "clone-chip" },
    { zone: "runner:grip", id: "hw-g3", a: "parasite", b: "sure-gamble" },
    { zone: "runner:stack", id: "hw-s1", a: "corroder", b: "sure-gamble" },
    { zone: "runner:stack", id: "hw-s2", a: "clone-chip", b: "daily-casts" },
    { zone: "runner:stack", id: "hw-s3", a: "sure-gamble", b: "parasite" },
    {
      zone: "runner:installed",
      id: "hw-f1",
      a: "gordian-blade",
      b: "armitage-codebusting",
      facedown: true,
    },
    {
      zone: "runner:installed",
      id: "hw-f2",
      a: "akamatsu-mem-chip",
      b: "parasite",
      facedown: true,
    },
  ],
  corp: [
    { zone: "corp:hq", id: "hw-h1", a: "hedge-fund", b: "hostile-takeover" },
    { zone: "corp:hq", id: "hw-h2", a: "ice-wall", b: "pad-campaign" },
    { zone: "corp:hq", id: "hw-h3", a: "priority-requisition", b: "enigma" },
    { zone: "corp:rd", id: "hw-r1", a: "enigma", b: "hedge-fund" },
    { zone: "corp:rd", id: "hw-r2", a: "hostile-takeover", b: "ice-wall" },
    {
      zone: "corp:rd",
      id: "hw-r3",
      a: "pad-campaign",
      b: "priority-requisition",
    },
    { zone: "server:rd:ice", id: "hw-u1", a: "ice-wall", b: "enigma" },
    {
      zone: "server:hq:root",
      id: "hw-u2",
      a: "caprice-nisei",
      b: "melange-mining-corp",
    },
    {
      zone: "corp:archives",
      id: "hw-a1",
      a: "hostile-takeover",
      b: "hedge-fund",
      facedown: true,
    },
  ],
};

function world(varied: Side, which: "a" | "b"): GameState {
  const s = newGame({});
  for (const side of ["corp", "runner"] as const) {
    for (const h of HIDDEN[side]) {
      const def = side === varied && which === "b" ? h.b : h.a;
      const c = putCard(s, def, h.zone, { id: h.id });
      if (h.facedown) c.faceup = false;
    }
  }
  // Faceup context: a rezzed ice and installed faceup Runner cards.
  putCard(s, "corroder", "runner:installed", { id: "hw-p1" });
  putCard(s, "daily-casts", "runner:installed", { id: "hw-p2" });
  putCard(s, "enigma", "server:hq:ice", { id: "hw-i1" }).rezzed = true;
  for (const z of [
    "runner:grip",
    "runner:stack",
    "corp:hq",
    "corp:rd",
  ] as const) {
    setZone(
      s,
      z,
      HIDDEN[z.startsWith("runner") ? "runner" : "corp"]
        .filter((h) => h.zone === z)
        .map((h) => h.id),
    );
  }
  s.corp.credits = 10;
  s.runner.credits = 10;
  return s;
}

function sourceZone(type: string, side: Side): ZoneId | undefined {
  if (side === "runner") {
    if (type === "event") return "runner:play-area";
    if (type === "identity") return undefined;
    return "runner:installed";
  }
  if (type === "operation") return "corp:play-area";
  if (type === "ice") return "server:hq:ice";
  if (type === "agenda") return "corp:score";
  if (type === "asset" || type === "upgrade") return "server:hq:root";
  return undefined;
}

/** For each kind, the first card that names it in a `do`, and that `do`. */
function kindsAndCards(): { kind: string; defId: string; effect: Effect }[] {
  const out = new Map<
    string,
    { kind: string; defId: string; effect: Effect }
  >();
  for (const [defId, def] of loadCardCatalog()) {
    const walk = (n: unknown): void => {
      if (n === null || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach(walk);
      const e = n as { op?: string; action?: { kind?: string } };
      if (e.op === "do" && e.action?.kind && !out.has(e.action.kind)) {
        if (sourceZone(def.type, def.side as Side)) {
          out.set(e.action.kind, {
            kind: e.action.kind,
            defId,
            effect: e as Effect,
          });
        }
      }
      Object.values(n).forEach(walk);
    };
    walk(def.abilities);
  }
  return [...out.values()].sort((x, y) => x.kind.localeCompare(y.kind));
}

function fire(s: GameState, defId: string, effect: Effect): string {
  const def = loadCardCatalog().get(defId)!;
  const zone = sourceZone(def.type, def.side as Side)!;
  try {
    const c = putCard(s, defId, zone, { id: "hw-src" });
    if (def.side === "corp" && zone !== "corp:play-area") c.rezzed = true;
    const r = evalEffect({ state: s, sourceId: "hw-src" }, effect);
    return r.ok ? "ok" : `fail: ${r.error ?? ""}`;
  } catch (e) {
    return `throw: ${(e as Error).message.slice(0, 80)}`;
  }
}

describe.skip("two worlds (prototype)", () => {
  it("reports", () => {
    const rows: string[] = [];
    let fired = 0;
    for (const { kind, defId, effect } of kindsAndCards()) {
      for (const varied of ["runner", "corp"] as const) {
        const a = world(varied, "a");
        const b = world(varied, "b");
        const ra = fire(a, defId, effect);
        const rb = fire(b, defId, effect);
        if (ra === "ok") fired++;
        const other: Side = varied === "runner" ? "corp" : "runner";
        for (const viewer of [other, "spectator"] as const) {
          const va = JSON.stringify(getPublicView(a, viewer));
          const vb = JSON.stringify(getPublicView(b, viewer));
          if (va !== vb || ra.split(":")[0] !== rb.split(":")[0]) {
            rows.push(
              `${kind}\t${defId}\tvary=${varied}\tviewer=${viewer}\t${ra.slice(0, 30)}|${rb.slice(0, 30)}`,
            );
          }
        }
      }
    }
    console.log(`fired ${fired}\n` + rows.join("\n"));
    expect(true).toBe(true);
  });
});
