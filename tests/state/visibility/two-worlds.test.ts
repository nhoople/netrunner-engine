/**
 * Two worlds (FX-hidden-sweep-1a): every card effect kind, played twice
 * with only one seat's hidden cards changed. What the other seat and a
 * spectator are shown must not differ: their whole seat view (the board,
 * the open prompt, its options and how many there are) and whether the
 * effect resolved. A difference means the effect let that seat learn
 * hidden information without a rule that shows it (CR 10.2.2a, 10.2.2b):
 * most often a facedown Runner card read as having a type, subtype, cost,
 * faction or name (CR 8.1.4a), or a choice that opens or counts by what a
 * hidden zone holds.
 *
 * The hidden cards: the grip, the stack, HQ and R&D (three cards each),
 * four facedown installed Runner cards, an unrezzed ice on R&D, an unrezzed
 * asset in a remote root (CR 4.6.6e) and a facedown card in Archives. Each
 * kind fires the first card that uses it, from the zone its card type
 * plays from.
 *
 * Not a leak, so not compared: an effect that showed the varied side's
 * cards by a rule. It revealed a card (CR 1.21.3), the viewer looked at one
 * (CR 1.21.2), or it moved a card out of a deck or hand to where its face
 * is open (the heap, set aside faceup, installed faceup; CR 10.2.3a).
 *
 * The engine's own log is not a seat's: the game writes each seat's log
 * from the seat view (netrunner-game), so the seat view is what is compared.
 *
 * tests/baselines/two-worlds.json lists the kinds that still differ, each
 * with the slice that owns its fix. It may only shrink: a new differing
 * kind fails, and so does a listed kind that no longer differs.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { evalEffect, getPublicView, hiddenCards } from "../../../src/index.js";
import type { GameState, Viewer } from "../../../src/index.js";
import type { Effect } from "../../../src/effects/ir/effect.js";
import { loadCardCatalog } from "../../../src/cards/load.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import { newGame } from "../../helpers/game.js";
import { newRemote, putCard, setZone } from "../../helpers/setup.js";

type Side = "corp" | "runner";

const ROOT = process.cwd();
const BASELINE = "tests/baselines/two-worlds.json";

/** The slices that own a listed kind's fix (docs/plans/cr-audit-standardization-program.md). */
const OWNERS = new Set([
  "FX-hidden-sweep-1a",
  "FX-hidden-sweep-1b",
  "FX-hidden-sweep-1c",
  "FX-hidden-sweep-1d",
  "FX-hidden-sweep-2",
]);

type Entry = {
  card: string;
  varied: Side;
  owner: string;
  rows: string;
};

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
    // Facedown installed: a program against a resource, hardware against a
    // connection, a virus against an AI, a trojan against a Caïssa.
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
      b: "kati-jones",
      facedown: true,
    },
    {
      zone: "runner:installed",
      id: "hw-f3",
      a: "same-old-thing",
      b: "crypsis",
      facedown: true,
    },
    {
      zone: "runner:installed",
      id: "hw-f4",
      a: "femme-fatale",
      b: "rook",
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
      zone: "server:remote-1:root",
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

const SECRET_ZONES = new Set<ZoneId>([
  "runner:grip",
  "runner:stack",
  "corp:hq",
  "corp:rd",
]);

function world(varied: Side, which: "a" | "b"): GameState {
  const s = newGame({});
  newRemote(s, "remote-1");
  newRemote(s, "remote-2");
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
  for (const z of SECRET_ZONES) {
    const side: Side = z.startsWith("runner") ? "runner" : "corp";
    setZone(
      s,
      z,
      HIDDEN[side].filter((h) => h.zone === z).map((h) => h.id),
    );
  }
  s.corp.credits = 10;
  s.runner.credits = 10;
  return s;
}

/** Where a card of `type` plays from; undefined for one this test does not fire. */
function sourceZone(type: string, side: Side): ZoneId | undefined {
  if (side === "runner") {
    if (type === "event") return "runner:play-area";
    if (type === "identity") return undefined;
    return "runner:installed";
  }
  if (type === "operation") return "corp:play-area";
  if (type === "ice") return "server:hq:ice";
  if (type === "agenda") return "corp:score";
  if (type === "asset") return "server:remote-2:root";
  if (type === "upgrade") return "server:hq:root";
  return undefined;
}

/** For each kind, the first card that names it in a `do`, and that `do`. */
function kindsAndCards(): { kind: string; defId: string; effect: Effect }[] {
  const out = new Map<
    string,
    { kind: string; defId: string; effect: Effect }
  >();
  for (const [defId, def] of loadCardCatalog()) {
    if (!sourceZone(def.type, def.side as Side)) continue;
    const walk = (n: unknown): void => {
      if (n === null || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach(walk);
      const e = n as { op?: string; action?: { kind?: string } };
      if (e.op === "do" && e.action?.kind && !out.has(e.action.kind)) {
        out.set(e.action.kind, {
          kind: e.action.kind,
          defId,
          effect: e as Effect,
        });
      }
      Object.values(n).forEach(walk);
    };
    walk(def.abilities);
  }
  return [...out.values()].sort((x, y) => x.kind.localeCompare(y.kind));
}

type Outcome = "ok" | "fail" | "throw";

function fire(s: GameState, defId: string, effect: Effect): Outcome {
  const def = loadCardCatalog().get(defId)!;
  const zone = sourceZone(def.type, def.side as Side)!;
  try {
    const c = putCard(s, defId, zone, { id: "hw-src" });
    if (def.side === "corp" && zone !== "corp:play-area") c.rezzed = true;
    return evalEffect({ state: s, sourceId: "hw-src" }, effect).ok
      ? "ok"
      : "fail";
  } catch {
    return "throw";
  }
}

/**
 * True when the effect showed `viewer` a card of the varied side by a rule:
 * a reveal (CR 1.21.3), a look by the viewer (CR 1.21.2), or a deck or hand
 * card now where its face is open (CR 10.2.3a).
 */
function shownByRule(s: GameState, viewer: Viewer, varied: Side): boolean {
  if ((s.reveals ?? []).length > 0) return true;
  if (viewer !== "spectator" && (s.looks ?? []).some((l) => l.by === viewer))
    return true;
  const hidden = hiddenCards(s, viewer);
  return HIDDEN[varied].some(
    (h) => SECRET_ZONES.has(h.zone) && s.cards[h.id] && !hidden.face.has(h.id),
  );
}

type Found = Map<string, { card: string; varied: Side }>;

function differingKinds(): { found: Found; fired: Record<Outcome, number> } {
  const found: Found = new Map();
  const fired: Record<Outcome, number> = { ok: 0, fail: 0, throw: 0 };
  for (const { kind, defId, effect } of kindsAndCards()) {
    for (const varied of ["runner", "corp"] as const) {
      const a = world(varied, "a");
      const b = world(varied, "b");
      const ra = fire(a, defId, effect);
      const rb = fire(b, defId, effect);
      fired[ra]++;
      const other: Side = varied === "runner" ? "corp" : "runner";
      const differs = ([other, "spectator"] as const).some((viewer) => {
        if (shownByRule(a, viewer, varied) || shownByRule(b, viewer, varied))
          return false;
        return (
          ra !== rb ||
          JSON.stringify(getPublicView(a, viewer)) !==
            JSON.stringify(getPublicView(b, viewer))
        );
      });
      if (differs && !found.has(kind)) found.set(kind, { card: defId, varied });
    }
  }
  return { found, fired };
}

function readBaseline(): Record<string, Entry> {
  return (
    JSON.parse(readFileSync(join(ROOT, BASELINE), "utf8")) as {
      kinds: Record<string, Entry>;
    }
  ).kinds;
}

describe("two worlds: a seat's view does not follow the other seat's hidden cards (CR 10.2.2a, 10.2.2b, 8.1.4a)", () => {
  let found: Found;
  let fired: Record<Outcome, number>;
  beforeAll(() => {
    ({ found, fired } = differingKinds());
  }, 600_000);

  it("fires most kinds (the harness reaches them)", () => {
    // A harness that throws for most kinds would compare nothing.
    expect(fired.ok).toBeGreaterThan(fired.throw + fired.fail);
  });

  it("no kind outside the baseline differs (the baseline may not grow)", () => {
    const recorded = readBaseline();
    const added = [...found.keys()].filter((k) => !(k in recorded));
    expect(
      added.map(
        (k) => `${k} (${found.get(k)!.card}, ${found.get(k)!.varied} varied)`,
      ),
      `new differing kind(s): fix the leak, or record it in ${BASELINE} with its owner`,
    ).toEqual([]);
  });

  it("every baseline kind still differs (the baseline only shrinks)", () => {
    const gone = Object.keys(readBaseline()).filter((k) => !found.has(k));
    expect(gone, `no longer differ: remove from ${BASELINE}`).toEqual([]);
  });

  it("each baseline kind names its card, side and owning slice", () => {
    for (const [kind, entry] of Object.entries(readBaseline())) {
      expect(OWNERS.has(entry.owner), `${kind}: owner ${entry.owner}`).toBe(
        true,
      );
      expect(found.get(kind)?.card ?? entry.card, kind).toBe(entry.card);
      expect(found.get(kind)?.varied ?? entry.varied, kind).toBe(entry.varied);
    }
  });
});
