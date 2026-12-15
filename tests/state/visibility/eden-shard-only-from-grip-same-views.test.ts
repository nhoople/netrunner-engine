/**
 * Eden Shard asks only from the grip, and its question tells the Corp and a
 * spectator nothing about the grip, whether or not the Shard could be
 * installed.
 *
 * Eden Shard: "Whenever you make a successful run on R&D, instead of
 * breaching R&D, you may install this resource from your grip, ignoring
 * all costs."
 * CR 9.1.8b: "Abilities that can only affect the game state from a
 * particular zone are active in that zone." The Shard's ability installs it
 * from the grip, so it is active only there: installed or in the heap it
 * asks nothing, and the Runner breaches R&D as usual.
 * CR 10.2.2a: hidden information includes "cards in the Runner's grip";
 * CR 10.2.2b: "A player cannot learn hidden information without the aid of
 * a game effect, rule, or another player verbally communicating the
 * information." So what the Corp and a spectator see of the question must
 * not depend on whether the grip holds the Shard, nor on whether it could
 * be installed.
 * Jua: "When the Runner encounters this ice, they cannot install cards for
 * the remainder of the turn." With Jua encountered on R&D, the Shard in the
 * grip cannot be installed.
 *
 * Each game is set up by legal moves (tests/helpers/game.ts). The Shard
 * leaves the grip by a legal install, and reaches the heap by its own
 * printed "[trash]: The Corp draws 2 cards." The games of a comparison
 * differ only in the definition of one grip card, given the same id
 * (`grip-card`) in each: Eden Shard or Sure Gamble.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import {
  corpInstall,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { evalEffect } from "../../../src/effects/eval.js";
import type { Effect } from "../../../src/effects/ir/effect.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.7");
});

const VIEWERS: readonly Viewer[] = ["corp", "runner", "spectator"];
const GRIP_CARD = "grip-card";
const SHARD = "eden-shard";
const OTHER = "sure-gamble";
/** R&D: the Corp's first draw, then agendas, so a breach of R&D steals one. */
const RD = [
  "hedge-fund",
  "hostile-takeover",
  "hostile-takeover",
  "hostile-takeover",
];

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} refused: ${r.error}`);
  return r.state;
}

/** Pass the windows after an action back to the Runner's action. */
function toAction(s: GameState): GameState {
  for (let i = 0; i < 20 && s.timingKey !== "runner.takeAction"; i++) {
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass || s.pendingChoice) break;
    s = step(s, pass);
  }
  return toRunnerAction(s);
}

/**
 * Run on R&D from the Runner's action and walk it to its end: each choice
 * is answered by breaching (or its first option), listed ice is rezzed,
 * unbroken subroutines fire, the Runner accesses and steals what the breach
 * offers. Records `viewers`' views at each stop.
 */
function runOnRd(
  s: GameState,
  viewers: readonly Viewer[],
  rezIce: readonly string[] = [],
): { views: Map<Viewer, PublicView[]>; end: GameState } {
  const views = new Map<Viewer, PublicView[]>(viewers.map((v) => [v, []]));
  s = step(s, { type: "basic_run", serverId: "rd" });
  for (let i = 0; i < 100 && s.run; i++) {
    for (const v of viewers) views.get(v)!.push(getPublicView(s, v));
    const choice = s.pendingChoice;
    if (choice) {
      const pick =
        choice.options.find((o) => o.id === "breach") ?? choice.options[0]!;
      s = step(s, { type: "choose_option", optionId: pick.id });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && rezIce.includes(a.cardId)) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "steal_agenda") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no step at ${s.timingKey}`);
    s = step(s, next);
  }
  if (s.run) throw new Error("the run did not end");
  return { views, end: s };
}

/** At each stop of each seat: whether a choice or pending ability came from `cardId`. */
function choicesFrom(s0: GameState, cardId: string) {
  const seen: string[] = [];
  let s = step(s0, { type: "basic_run", serverId: "rd" });
  for (let i = 0; i < 100 && s.run; i++) {
    for (const v of VIEWERS) {
      const view = engineIdView(s, v);
      if (view.pendingChoice?.sourceId === cardId) {
        seen.push(`${v}: choice at ${s.timingKey}`);
      }
      if (view.pendingAbilities.some((p) => p.sourceId === cardId)) {
        seen.push(`${v}: pending ability at ${s.timingKey}`);
      }
    }
    const choice = s.pendingChoice;
    if (choice) {
      const pick =
        choice.options.find((o) => o.id === "breach") ?? choice.options[0]!;
      s = step(s, { type: "choose_option", optionId: pick.id });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "steal_agenda") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no step at ${s.timingKey}`);
    s = step(s, next);
  }
  return { seen, end: s };
}

const scored = (s: GameState) =>
  getPublicView(s, "runner").self.scoreArea.length;

describe("Eden Shard asks only while it is in the grip (CR 9.1.8b)", () => {
  /** The Runner's action, Eden Shard dealt into the grip. */
  function withShardInGrip(): GameState {
    const s = newGame({ rd: RD, grip: ["eden-shard"] });
    return toRunnerAction(s);
  }

  /** The Runner's action, Eden Shard installed by the Runner's install action. */
  function withShardInstalled(): GameState {
    return toAction(installShard());
  }

  /** The paid ability window after the Runner installs Eden Shard. */
  function installShard(): GameState {
    const s = withShardInGrip();
    // Credits for the Shard's install cost (7); how the Runner came by them
    // is not what the test is about.
    s.runner.credits = 10;
    return runnerInstall(s, "eden-shard-1");
  }

  /**
   * The Runner's action, Eden Shard trashed from the rig by its own ability
   * in the paid ability window after its install.
   */
  function withShardInHeap(): GameState {
    let s = installShard();
    const use = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "eden-shard-1",
    );
    if (!use) throw new Error("Eden Shard's trash ability is not listed");
    s = toAction(step(s, use));
    if (s.cards["eden-shard-1"]?.zone !== "runner:heap") {
      throw new Error("Eden Shard did not reach the heap");
    }
    return s;
  }

  it("control: with the Shard in the grip, the Runner is asked by Eden Shard on a successful run on R&D", () => {
    const { seen } = choicesFrom(withShardInGrip(), "eden-shard-1");
    expect(seen.some((x) => x.startsWith("runner:"))).toBe(true);
  });

  for (const [where, build] of [
    ["installed", withShardInstalled],
    ["in the heap", withShardInHeap],
  ] as const) {
    it(`with the Shard ${where}, no seat sees a choice from Eden Shard and the Runner breaches R&D and steals the agenda there`, () => {
      const start = build();
      const before = scored(start);
      const { seen, end } = choicesFrom(start, "eden-shard-1");
      expect(seen, "choices or pending abilities from Eden Shard").toEqual([]);
      expect(
        scored(end) - before,
        "agendas in the Runner's score area gained by the breach",
      ).toBe(1);
    });
  }
});

describe("Eden Shard's question looks the same to the Corp and a spectator whether the grip holds the Shard and whether it could be installed (CR 10.2.2a, 10.2.2b)", () => {
  /** The Runner's action with `gripDef` as `grip-card`, and Jua protecting R&D when `jua`. */
  function build(gripDef: string, jua: boolean): GameState {
    let s = newGame({ hq: ["jua"], rd: RD });
    putCard(s, gripDef, "runner:grip", { id: GRIP_CARD });
    if (jua) s = corpInstall(s, "jua-1", { ice: "rd" });
    s = toRunnerAction(s);
    // Credits for Jua's rez cost (2); how the Corp came by them is not what
    // the test is about.
    s.corp.credits = 10;
    return s;
  }

  const walk = (gripDef: string, jua: boolean) =>
    runOnRd(build(gripDef, jua), ["corp", "spectator"], ["jua-1"]);

  it("control: after encountering Jua on R&D, the Runner cannot install a card for the rest of the turn; with no ice, they can", () => {
    const installs = (jua: boolean) =>
      legalActions(toAction(walk(SHARD, jua).end)).filter(
        (a) => a.type === "basic_install",
      );
    expect(
      installs(false).length,
      "install actions with no ice",
    ).toBeGreaterThan(0);
    expect(installs(true), "install actions after Jua").toEqual([]);
  });

  for (const jua of [false, true]) {
    it(`${jua ? "with Jua encountered (the Shard cannot be installed)" : "with no ice (the Shard can be installed)"}: the Corp and a spectator see the same views, start to end, whether the grip holds Eden Shard or Sure Gamble`, () => {
      const shard = walk(SHARD, jua);
      const other = walk(OTHER, jua);
      for (const viewer of ["corp", "spectator"] as const) {
        expect(
          shard.views.get(viewer),
          `${viewer}: the views at each stop`,
        ).toEqual(other.views.get(viewer));
      }
    });
  }

  it("with Eden Shard in the grip, the Corp's and a spectator's view of each open choice is the same whether or not Jua stops the Shard being installed, and never names the grip card", () => {
    const can = walk(SHARD, false);
    const cannot = walk(SHARD, true);
    for (const viewer of ["corp", "spectator"] as const) {
      const choices = (views: readonly PublicView[]) =>
        views
          .filter((v) => v.run?.phase === "success")
          .map((v) => v.pendingChoice);
      expect(
        choices(cannot.views.get(viewer)!),
        `${viewer}: the open choices in the Success Phase`,
      ).toEqual(choices(can.views.get(viewer)!));
      for (const v of [
        ...can.views.get(viewer)!,
        ...cannot.views.get(viewer)!,
      ]) {
        expect(
          JSON.stringify(v.pendingChoice ?? null),
          `${viewer}: the open choice`,
        ).not.toMatch(/Eden Shard|grip-card/);
      }
    }
  });
});

describe("Eden Shard's ability, resolving once the Shard is out of the grip, asks nothing and names no card (CR 9.1.8b, 10.2.2a)", () => {
  /**
   * The Shard's "instead of breaching" ability resolving during a successful
   * run on R&D, with the Shard in `zone`. A game reaches the ability only
   * while the Shard is in the grip; this asks what it does once the Shard is
   * not, as when it left the grip before the ability resolved.
   */
  function resolveFrom(
    zone: "runner:grip" | "runner:installed" | "runner:heap",
  ) {
    const s = createInitialState();
    putCard(s, "eden-shard", zone, { id: "shard" });
    s.run = {
      attackedServerId: "rd",
      position: null,
      phase: "success",
    } as GameState["run"];
    const r = evalEffect({ state: s, sourceId: "shard" }, {
      op: "do",
      action: { kind: "may_install_instead_of_breach" },
    } as unknown as Effect);
    if (!r.ok) throw new Error(r.error);
    return s;
  }

  it("control: with the Shard in the grip, the Runner is asked whether to install it instead of breaching", () => {
    expect(resolveFrom("runner:grip").pendingChoice?.sourceId).toBe("shard");
  });

  for (const zone of ["runner:installed", "runner:heap"] as const) {
    it(`with the Shard ${zone === "runner:heap" ? "in the heap" : "installed"}, no question opens and the Runner breaches as usual`, () => {
      const s = resolveFrom(zone);
      expect(s.pendingChoice ?? null, "the open choice").toBeNull();
      expect(s.run?.skipBreach, "the breach is replaced").toBeFalsy();
    });
  }
});
