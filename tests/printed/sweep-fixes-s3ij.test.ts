/**
 * Printed-text sweep S3i and S3j fixes (CR audit program, slice PF-S3e).
 *
 * Each describe block is one Flashpoint or Red Sand card the S3 sweep found
 * playing against its printed text (tests/baselines/printed-sweep.json).
 * The card text wins over the model (CR 1.2.1). Each test name states the
 * printed behavior and cites the rule it follows. Cards whose fix is card
 * JSON read the pinned catalog, so these tests also prove the paired cards
 * release. Boards are set up through the engine: cards with `putCard`
 * (`moveCard`), runs with `startRunAt` (CR audit tool 1.21).
 */
import { checkpointAfterInstruction } from "../../src/legality/checkpoints.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  evalEffect,
  getCardDef,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { ServerId } from "../../src/state/types/servers.js";
import type { Effect } from "../../src/effects/ir/effect.js";
import { fx } from "../../src/effects/ir/fx.js";
import { trashCard } from "../../src/state/hostingAndTrash/trash.js";
import { drawCards } from "../../src/effects/searchAndDeck/draw.js";
import { onIceRezzed } from "../../src/state/cardFlags/cardDeclarations.js";
import { noteInstalledThisTurn } from "../../src/state/install/programHardwareInstall.js";
import {
  psiCorpBid,
  psiRunnerBid,
  startPsiGame,
} from "../../src/state/turnAndActions/psi.js";
import {
  trashCorpCurrentsOnAgendaStolen,
  trashCurrentsOnAgendaScored,
} from "../../src/state/continuous/currents.js";
import { abilitiesSuppressed } from "../../src/state/continuous/abilities.js";
import { breakerStrength } from "../../src/effects/continuous/iceStrength.js";
import { encounterFullyBrokenBy } from "../../src/state/turnAndActions/break.js";
import {
  coversKind,
  expectStateDelta,
  snapshot,
} from "../effects/kind-coverage.js";
import {
  endTurn,
  newGame,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import {
  declineExposeRezOffer,
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../helpers/setup.js";
import { setIdentity } from "../rulings/rulings-helpers.js";
import { engineIdView } from "../helpers/seatView.js";
import { answerBreachOnly } from "../../src/demo/passIdle.js";
import { creditsAvailable } from "../../src/state/keywordsAndCredits/spendCredits.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The default board with no Runner card marked rezzed (CR 8.1.4f). */
function board(): GameState {
  const s = createInitialState();
  return s;
}

/** A new, empty remote server, numbered as the engine numbers them. */
function remote(s: GameState): ServerId {
  const id: ServerId = `remote-${s.nextRemoteNumber++}`;
  s.servers[id] = { id, kind: "remote", root: [], ice: [] };
  return id;
}

/** A Corp card put in a zone, rezzed and faceup. */
function rezzed(
  s: GameState,
  defId: string,
  zone: Parameters<typeof putCard>[2],
  id?: string,
) {
  const card = putCard(s, defId, zone, { id });
  card.rezzed = true;
  card.faceup = true;
  return card;
}

/** Evaluate an effect as `sourceId`'s ability. */
function evalAs(s: GameState, sourceId: string, effect: Effect): void {
  const r = evalEffect({ state: s, sourceId }, effect);
  expect(r.ok, r.ok ? "" : r.error).toBe(true);
}

/** The instructions of a card's ability (from the pinned card data). */
function instructions(
  defId: string,
  match: (a: Record<string, unknown>) => boolean,
): Effect {
  const abilities = (
    getCardDef(defId) as unknown as { abilities: Record<string, unknown>[] }
  ).abilities;
  const found = abilities.find(match);
  if (!found) throw new Error(`${defId}: no such ability`);
  return found.instructions as Effect;
}

function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

function act(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

function choose(s: GameState, optionId: string): GameState {
  return act(s, { type: "choose_option", optionId });
}

describe("Alexa Belsky (CR 1.2.1)", () => {
  it("the HQ cards the Runner pays to prevent stay in HQ and the rest are shuffled into R&D, none trashed (CR 1.2.1)", () => {
    const s = board();
    for (let i = 0; i < 4; i++) putCard(s, "hedge-fund", "corp:hq");
    const alexa = rezzed(s, "alexa-belsky", `server:${remote(s)}:root`);
    s.runner.credits = 4;
    const archives = s.corp.discardPile.length;
    const deck = s.corp.deck.length;
    evalAs(
      s,
      alexa.id,
      instructions("alexa-belsky", (a) => a.id === "alexa-shuffle"),
    );
    expect(optionIds(s)).toContain("alexa:2");
    const next = choose(s, "alexa:2");
    expect(next.runner.credits).toBe(0);
    expect(next.corp.hand).toHaveLength(2);
    expect(next.corp.discardPile).toHaveLength(archives);
    expect(next.corp.deck).toHaveLength(deck + 2);
  });
});

describe("Anson Rose (CR 1.2.1, 9.6.9)", () => {
  it("when ice is rezzed the Corp chooses how many of Anson Rose's advancement tokens move to that ice (CR 9.6.9)", () => {
    const s = board();
    const anson = rezzed(s, "anson-rose", `server:${remote(s)}:root`);
    anson.advancementCounters = 3;
    const ice = putCard(s, "ice-wall", "server:hq:ice");
    ice.rezzed = true;
    ice.faceup = true;
    onIceRezzed(s, ice.id);
    expect(optionIds(s)).toEqual([
      `decl:anson:${anson.id}:${ice.id}:1`,
      `decl:anson:${anson.id}:${ice.id}:2`,
      `decl:anson:${anson.id}:${ice.id}:3`,
      "decl:decline",
    ]);
    const next = choose(s, `decl:anson:${anson.id}:${ice.id}:2`);
    expect(next.cards[anson.id]!.advancementCounters).toBe(1);
    expect(next.cards[ice.id]!.advancementCounters).toBe(2);
  });
});

/** The Runner's action after the opening, with `credits` in the pool. */
function runnerAction(s: GameState, credits = 20): GameState {
  const next = playToRunnerAction(s);
  next.runner.credits = credits;
  return next;
}

/** The Runner's legal paid abilities on `cardId`. */
function paidOn(s: GameState, cardId: string) {
  return legalActions(s).filter(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  ) as Extract<Action, { type: "use_paid_ability" }>[];
}

describe("Cold Read (CR 1.2.1, 9.1.6)", () => {
  it("a program whose paid ability the Runner used during the run is one Cold Read can trash, even if it broke nothing (CR 9.1.6)", () => {
    const s0 = board();
    putCard(s0, "ice-wall", "server:hq:ice", { id: "wall" });
    putCard(s0, "corroder", "runner:installed", { id: "corroder" });
    putCard(s0, "gordian-blade", "runner:installed", { id: "gordian" });
    let s = startRunAt(runnerAction(s0), "hq", "encounter_ice", 0, {
      rez: ["wall"],
    });
    const pump = paidOn(s, "corroder").find((a) =>
      /strength/i.test(
        s.cards.corroder!.paidAbilities?.find((p) => p.id === a.abilityId)
          ?.label ?? "",
      ),
    );
    expect(pump).toBeDefined();
    s = act(s, pump!);
    expect(s.run?.programsUsedThisRun).toEqual(["corroder"]);
    const cold = putCard(s, "cold-read", "runner:play-area");
    evalAs(
      s,
      cold.id,
      fx.do({ kind: "trash_one_program_used_this_run_cannot_prevent" }),
    );
    expect(s.cards.corroder!.zone).toBe("runner:heap");
    expect(s.cards.gordian!.zone).toBe("runner:installed");
  });
});

describe("Golden, Peregrine, Saker (CR 6.5.7b)", () => {
  /** Saker and Corroder installed; the Runner encounters a rezzed Ice Wall. */
  function wallEncounter(): GameState {
    const s0 = board();
    putCard(s0, "ice-wall", "server:hq:ice", { id: "wall" });
    putCard(s0, "saker", "runner:installed", { id: "saker" });
    putCard(s0, "corroder", "runner:installed", { id: "corroder" });
    return startRunAt(runnerAction(s0), "hq", "encounter_ice", 0, {
      rez: ["wall"],
    });
  }

  it("Saker can derez a barrier only when Saker itself fully broke it, not when another breaker did (CR 6.5.7b)", () => {
    let s = wallEncounter();
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder",
      subIndex: 0,
    });
    expect(s.run?.encounter?.fullyBrokenByRunner).toBe(true);
    expect(paidOn(s, "saker").map((a) => a.abilityId)).not.toContain(
      "saker-derez",
    );

    let t = wallEncounter();
    t = act(t, { type: "break_subroutine", breakerId: "saker", subIndex: 0 });
    expect(encounterFullyBrokenBy(t.run?.encounter, "saker")).toBe(true);
    expect(paidOn(t, "saker").map((a) => a.abilityId)).toContain("saker-derez");
  });

  it("Golden and Peregrine carry the same this-program-fully-broke condition in the pinned catalog (CR 6.5.7b)", () => {
    for (const [defId, id] of [
      ["golden", "golden-derez"],
      ["peregrine", "peregrine-derez"],
      ["saker", "saker-derez"],
    ] as const) {
      const ab = (
        getCardDef(defId) as unknown as {
          abilities: Array<Record<string, unknown>>;
        }
      ).abilities.find((a) => a.id === id)!;
      expect(ab.requireFullyBrokenBySourceThisEncounter).toBe(true);
      expect(ab.requireFullyBrokenThisEncounter).toBeUndefined();
    }
  });

  it("Golden, Peregrine and Saker pump strength with their printed paid ability (CR 3.9.5b)", () => {
    const s0 = board();
    putCard(s0, "ice-wall", "server:hq:ice", { id: "wall" });
    putCard(s0, "golden", "runner:installed", { id: "golden" });
    putCard(s0, "peregrine", "runner:installed", { id: "peregrine" });
    putCard(s0, "saker", "runner:installed", { id: "saker" });
    let s = startRunAt(runnerAction(s0), "hq", "encounter_ice", 0, {
      rez: ["wall"],
    });
    for (const [id, gain] of [
      ["golden", 4],
      ["peregrine", 3],
      ["saker", 2],
    ] as const) {
      const before = breakerStrength(s, id);
      const pump = paidOn(s, id).find((a) => !a.abilityId.endsWith("-derez"));
      expect(pump, id).toBeDefined();
      s = act(s, pump!);
      expect(breakerStrength(s, id) - before, id).toBe(gain);
    }
  });
});

describe("Injection Attack (CR 9.10.1, 1.2.4)", () => {
  it("the chosen icebreaker gets +2 strength during the run, and the run is not optional (CR 9.10.1)", () => {
    const s0 = board();
    putCard(s0, "corroder", "runner:installed", { id: "corroder" });
    putCard(s0, "injection-attack", "runner:grip", { id: "inj" });
    let s = runnerAction(s0);
    const base = breakerStrength(s, "corroder");
    s = act(s, { type: "play_event", cardId: "inj" } as Action);
    s = choose(s, "inj:corroder");
    expect(optionIds(s)).not.toContain("decline");
    expect(optionIds(s)).toContain("run:hq");
    s = choose(s, "run:hq");
    expect(s.run?.attackedServerId).toBe("hq");
    expect(breakerStrength(s, "corroder")).toBe(base + 2);
  });
});

describe("Deuces Wild and Spot the Prey (CR 1.2.4)", () => {
  it("run_server makes the chosen run: the Runner's choice starts it, with no Decline (CR 1.2.4, 6.1.1)", () => {
    coversKind("run_server");
    const s0 = board();
    putCard(s0, "deuces-wild", "runner:grip", { id: "deuces" });
    const s = runnerAction(s0);
    evalAs(s, "deuces", fx.do({ kind: "run_server", servers: "any" }));
    expect(optionIds(s)).not.toContain("decline");
    const before = snapshot(s);
    const after = choose(s, "run:hq");
    expectStateDelta(before, after, {
      "run.attackedServerId": { from: undefined, to: "hq" },
    });
  });

  it("Deuces Wild exposes only a piece of ice, and 'make a run' then offers no Decline (CR 1.21.4, 1.2.4)", () => {
    const s = board();
    const r = remote(s);
    putCard(s, "pad-campaign", `server:${r}:root`, { id: "pad" });
    putCard(s, "ice-wall", "server:hq:ice", { id: "wall" });
    const deuces = putCard(s, "deuces-wild", "runner:play-area");
    evalAs(s, deuces.id, fx.do({ kind: "expose_then_run" }));
    expect(optionIds(s)).toEqual(["expose:wall"]);
    s.activeSide = "runner";
    const t = declineExposeRezOffer(choose(s, "expose:wall"));
    // Exposed: revealed to both players, not turned faceup (CR 1.21.4, 1.21.3a).
    expect(t.reveals?.at(-1)).toMatchObject({
      sourceTitle: "Expose",
      cards: [{ title: t.cards.wall!.title }],
    });
    expect(optionIds(t).some((id) => id.startsWith("run:"))).toBe(true);
    expect(optionIds(t)).not.toContain("decline");
  });

  it("Spot the Prey offers only unrezzed non-ice cards to expose, named by place, then a run with no Decline (CR 1.21.4, 10.2.2a, 1.2.4)", () => {
    const s = board();
    const r = remote(s);
    const hidden = putCard(s, "pad-campaign", `server:${r}:root`);
    // A rezzed upgrade cannot be exposed (CR 1.21.4).
    rezzed(s, "ash-2x3zb9cy", "server:hq:root");
    const prey = putCard(s, "spot-the-prey", "runner:play-area");
    evalAs(s, prey.id, fx.do({ kind: "expose_non_ice_then_run" }));
    expect(optionIds(s)).toEqual([`expose:${hidden.id}`]);
    const label = s.pendingChoice!.options[0]!.label;
    expect(label).not.toContain("PAD Campaign");
    s.activeSide = "runner";
    const next = declineExposeRezOffer(choose(s, `expose:${hidden.id}`));
    // Exposed: revealed to both players, not turned faceup (CR 1.21.4, 1.21.3a).
    expect(next.reveals?.at(-1)).toMatchObject({
      sourceTitle: "Expose",
      cards: [{ title: next.cards[hidden.id]!.title }],
    });
    expect(optionIds(next).some((id) => id.startsWith("run:"))).toBe(true);
    expect(optionIds(next)).not.toContain("decline");
  });
});

describe("Government Investigations (CR 3.7.1b)", () => {
  it("is trashed when an agenda is scored, not when one is stolen (CR 3.7.1b)", () => {
    const s = board();
    const gi = putCard(s, "government-investigations", "runner:play-area");
    trashCorpCurrentsOnAgendaStolen(s);
    expect(s.turn.durationPassedCardIds ?? []).not.toContain(gi.id);
    trashCurrentsOnAgendaScored(s);
    expect(s.turn.durationPassedCardIds).toContain(gi.id);
  });
});

describe("System Outage (CR 1.8.3a, 3.7.1b)", () => {
  /** The Runner's turn, with a full R&D and System Outage in `zone`. */
  function outageIn(zone: "runner:play-area" | "runner:grip") {
    const s = toRunnerAction(
      endTurn(newGame({ rd: Array<string>(8).fill("hedge-fund") })),
    );
    putCard(s, "system-outage", zone);
    return s;
  }

  it("the Corp's mandatory draw is its first, and it loses 1 credit on each later draw that turn (CR 1.8.3a, 9.3.2b)", () => {
    const s = toCorpAction(endTurn(outageIn("runner:play-area")));
    const before = s.corp.credits;
    drawCards(s, "corp", 1);
    expect(s.corp.credits).toBe(before - 1);
    drawCards(s, "corp", 2); // one draw of 2 cards
    expect(s.corp.credits).toBe(before - 2);
  });

  it("a Corp draw on the Runner's turn does not make the mandatory draw a later one (CR 9.3.2b)", () => {
    const s = outageIn("runner:play-area");
    const before = s.corp.credits;
    drawCards(s, "corp", 1);
    expect(s.corp.credits).toBe(before);
    expect(toCorpAction(endTurn(s)).corp.credits).toBe(before);
  });

  it("a System Outage in the grip does nothing (CR 1.8.4a)", () => {
    const s = toCorpAction(endTurn(outageIn("runner:grip")));
    const before = s.corp.credits;
    drawCards(s, "corp", 1);
    expect(s.corp.credits).toBe(before);
  });
});

describe("Rumor Mill (CR 1.8.4a, 3.7.1b)", () => {
  it("blanks unique non-region assets only while it is the active current, not from the grip (CR 1.8.4a)", () => {
    const s = board();
    const r = remote(s);
    const alexa = rezzed(s, "alexa-belsky", `server:${r}:root`);
    const mill = putCard(s, "rumor-mill", "runner:grip");
    expect(abilitiesSuppressed(s, alexa.id)).toBe(false);
    trashCard(s, mill.id, { by: "runner" });
    putCard(s, "rumor-mill", "runner:play-area");
    expect(abilitiesSuppressed(s, alexa.id)).toBe(true);
  });
});

describe("NASX (CR 1.2.1)", () => {
  it("NASX's own credit gains offer no spend, and another card's gain offers a spend of up to 2 even when it gained 1 (CR 1.2.1)", () => {
    const s = board();
    const nasx = rezzed(s, "nasx", `server:${remote(s)}:root`);
    s.corp.credits = 6;
    evalAs(s, nasx.id, fx.gainCredits("corp", 1));
    checkpointAfterInstruction(s, "test");
    expect(s.pendingChoice).toBeNull();
    const other = rezzed(s, "pad-campaign", `server:${remote(s)}:root`);
    evalAs(s, other.id, fx.gainCredits("corp", 1));
    checkpointAfterInstruction(s, "test");
    expect(optionIds(s)).toEqual(["decline", "nasx-power:1", "nasx-power:2"]);
    const next = choose(s, "nasx-power:2");
    expect(next.cards[nasx.id]!.powerCounters).toBe(2);
    expect(next.corp.credits).toBe(6);
  });
});

describe("Preemptive Action (CR 1.15.2e)", () => {
  it("the Corp must shuffle 3 cards from Archives into R&D, with no 'None' or 'Done' before the third (CR 1.15.2e)", () => {
    const s = board();
    for (const defId of ["hedge-fund", "ice-wall", "enigma", "pad-campaign"]) {
      putCard(s, defId, "corp:archives");
    }
    const pa = putCard(s, "preemptive-action", "corp:play-area");
    evalAs(
      s,
      pa.id,
      instructions("preemptive-action", (a) => a.class === "play"),
    );
    expect(optionIds(s)).not.toContain("choose-cards-done");
    let t = s;
    for (let i = 0; i < 3; i++) t = choose(t, optionIds(t)[0]!);
    expect(t.corp.discardPile).toHaveLength(1);
  });
});

/** Take passive run steps (continue, pass) until `stop` holds or a choice opens. */
function walk(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 100; i++) {
    s = answerBreachOnly(s);
    if (stop(s) || s.pendingChoice) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) return s;
    s = act(s, next);
  }
  throw new Error(`walk: no stop at ${s.timingKey}`);
}

describe("Mirror (CR 9.6.9, 1.14.5)", () => {
  it("on a successful R&D run the Runner may replace 1 spent recurring credit on a card they choose (CR 9.6.9, 1.14.5)", () => {
    const s0 = board();
    putCard(s0, "mirror", "runner:installed", { id: "mirror" });
    const pick = putCard(s0, "lockpick", "runner:installed", { id: "pick" });
    let s = runnerAction(s0);
    // The Runner spent Lockpick's credit earlier.
    s.cards.pick!.recurringCredits = 0;
    s.cards.pick!.recurringCreditsSpent = 1;
    expect(pick.recurringCreditsMax).toBe(1);
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = walk(s, () => false);
    expect(optionIds(s)).toEqual(["decl:mirror:pick", "decl:decline"]);
    s = choose(s, "decl:mirror:pick");
    expect(s.cards.pick!.recurringCredits).toBe(1);
  });
});

describe("Reaver (CR 1.14.5a, 9.3.2b)", () => {
  it("the Corp trashing an installed Runner card does not meet Reaver's condition, and the Runner trashing an installed Corp card does (CR 1.14.5a)", () => {
    const s = board();
    putCard(s, "reaver", "runner:installed", { id: "reaver" });
    putCard(s, "sure-gamble", "runner:stack");
    putCard(s, "daily-casts", "runner:installed", { id: "casts" });
    trashCard(s, "casts", { by: "corp" });
    expect(s.turn.firstInstalledTrashMetPending).toBeFalsy();
    const pad = rezzed(s, "pad-campaign", `server:${remote(s)}:root`);
    trashCard(s, pad.id, { by: "runner" });
    expect(s.turn.firstInstalledTrashMetPending).toBe(true);
  });

  it("only the first installed-card trash each turn counts, even one made before Reaver was installed (CR 9.3.2b)", () => {
    const s = board();
    putCard(s, "daily-casts", "runner:installed", { id: "casts" });
    trashCard(s, "casts", { by: "runner" });
    putCard(s, "reaver", "runner:installed", { id: "reaver" });
    putCard(s, "daily-casts", "runner:installed", { id: "casts-2" });
    trashCard(s, "casts-2", { by: "runner" });
    expect(s.turn.firstInstalledTrashMetPending).toBeFalsy();
  });
});

describe("GPI Net Tap (CR 1.21.4, 10.2.2a)", () => {
  it("approaching unrezzed ice offers to expose it, named by place, and the expose goes through the expose procedure (CR 1.21.4, 10.2.2a)", () => {
    const s0 = board();
    putCard(s0, "ice-wall", "server:hq:ice", { id: "wall" });
    putCard(s0, "gpi-net-tap", "runner:installed", { id: "gpi" });
    let s = runnerAction(s0);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, () => false);
    expect(optionIds(s)).toEqual([
      "decl:gpi-expose:gpi:wall",
      "decl:gpi-skip:gpi",
    ]);
    const runnerView = JSON.stringify(engineIdView(s, "runner").pendingChoice);
    expect(runnerView).not.toContain("Ice Wall");
    s = choose(s, "decl:gpi-expose:gpi:wall");
    // Exposed: revealed to both players, not turned faceup (CR 1.21.4, 1.21.3a).
    expect(s.reveals?.at(-1)).toMatchObject({
      sourceTitle: "Expose",
      cards: [{ title: s.cards.wall!.title }],
    });
    expect(s.turn.exposureCounts?.wall).toBe(1);
    expect(optionIds(s)).toContain("decl:gpi-jack:gpi");
  });
});

describe("Null: Whistleblower (CR 9.6.9d, 9.1.6b)", () => {
  it("declining at the first encounter leaves the once-per-turn ability for the next encounter (CR 9.6.9d)", () => {
    const s0 = board();
    setIdentity(s0, "runner", "null-whistleblower");
    for (const id of ["outer", "inner"]) {
      const wall = putCard(s0, "ice-wall", "server:hq:ice", { id });
      wall.rezzed = true;
      wall.faceup = true;
    }
    putCard(s0, "sure-gamble", "runner:grip", { id: "g1" });
    putCard(s0, "corroder", "runner:installed", { id: "corroder" });
    let s = runnerAction(s0);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, () => false);
    expect(s.run?.encounter?.iceId).toBe("outer");
    expect(optionIds(s)).toEqual(["accept", "decline"]);
    s = choose(s, "decline");
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder",
      subIndex: 0,
    });
    s = walk(
      s,
      (t) => t.run?.encounter?.iceId === "inner" && !!t.pendingChoice,
    );
    expect(s.run?.encounter?.iceId).toBe("inner");
    expect(optionIds(s)).toEqual(["accept", "decline"]);
    s = choose(s, "accept");
    if (s.pendingChoice) s = choose(s, "null-trash:g1");
    expect(s.cards.g1!.zone).toBe("runner:heap");
    expect(s.turn.encounterAnyIceUsedIds).toEqual([s.runner.identityId]);
  });
});

describe("Obelus (CR 8.4.2, 9.3.2b)", () => {
  it("draws through the draw procedure, one card per access, at the end of the first successful HQ or R&D run (CR 8.4.2)", () => {
    const s0 = board();
    putCard(s0, "obelus", "runner:installed", { id: "obelus" });
    for (let i = 0; i < 3; i++) putCard(s0, "sure-gamble", "runner:stack");
    let s = runnerAction(s0);
    const grip = s.runner.hand.length;
    s = act(s, { type: "basic_run", serverId: "rd" });
    for (let i = 0; i < 100 && s.run; i++) {
      s = answerBreachOnly(s);
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "finish_access") ??
        legal.find((a) => a.type === "finish_breach") ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) break;
      s = act(s, next);
    }
    expect(s.run).toBeNull();
    expect(s.turn.esObelusRunEndUsed).toBe(true);
    expect(s.runner.hand.length).toBe(grip + 1);
    expect(s.turn.uotRunnerCardsDrawnThisTurn ?? 0).toBeGreaterThanOrEqual(1);
  });

  it("a first successful R&D run with no access still uses up the turn's first time (CR 9.3.2b)", () => {
    const s0 = board();
    putCard(s0, "obelus", "runner:installed", { id: "obelus" });
    let s = runnerAction(s0);
    for (const id of [...s.corp.deck]) trashCard(s, id, { by: "corp" });
    s = act(s, { type: "basic_run", serverId: "rd" });
    for (let i = 0; i < 100 && s.run; i++) {
      s = answerBreachOnly(s);
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "finish_breach") ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) break;
      s = act(s, next);
    }
    expect(s.run).toBeNull();
    expect(s.turn.esObelusRunEndUsed).toBe(true);
  });
});

/** Run `server` and take passive steps up to the access of `cardId`. */
function toAccess(s: GameState, server: ServerId, cardId: string): GameState {
  s = act(s, { type: "basic_run", serverId: server });
  for (let i = 0; i < 100; i++) {
    s = answerBreachOnly(s);
    if (s.run?.accessingCardId === cardId) return s;
    if (s.pendingChoice) {
      throw new Error(`toAccess: a choice opened (${optionIds(s).join(", ")})`);
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "access_card" && a.cardId === cardId) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`toAccess: stuck at ${s.timingKey}`);
    s = act(s, next);
  }
  throw new Error("toAccess: not reached");
}

describe("Hellion Beta Test (CR 1.2.1, 7.1.5)", () => {
  it("trashing a card the Runner is accessing meets the play condition; another Runner trash of a Corp card does not (CR 1.2.1)", () => {
    const s0 = board();
    const r = remote(s0);
    putCard(s0, "pad-campaign", `server:${r}:root`, { id: "pad" });
    let s = runnerAction(s0);
    const other = rezzed(
      s,
      "pad-campaign",
      `server:${remote(s)}:root`,
      "pad-2",
    );
    trashCard(s, other.id, { by: "runner" });
    expect(s.turn.runnerTrashedCorpCardThisTurn).toBe(true);
    expect(s.turn.runnerTrashedAccessedCardThisTurn).toBeFalsy();
    s = toAccess(s, r, "pad");
    s = act(s, { type: "trash_accessed", cardId: "pad" });
    expect(s.cards.pad!.zone).toBe("corp:archives");
    expect(s.turn.runnerTrashedAccessedCardThisTurn).toBe(true);
  });

  it("the Corp may play it only when the Runner trashed an accessed card during their last turn (CR 1.2.1)", () => {
    const s = board();
    putCard(s, "hellion-beta-test", "corp:hq", { id: "hellion" });
    s.activeSide = "corp";
    s.timingKey = "corp.takeAction";
    s.corp.clicks = 3;
    s.corp.credits = 5;
    const playable = (t: GameState) =>
      legalActions(t).some(
        (a) => a.type === "play_operation" && a.cardId === "hellion",
      );
    s.turn.runnerTrashedCorpCardLastTurn = true;
    s.turn.runnerTrashedAccessedCardLastTurn = false;
    expect(playable(s)).toBe(false);
    s.turn.runnerTrashedAccessedCardLastTurn = true;
    expect(playable(s)).toBe(true);
  });
});

describe("NBN: Controlling the Message (CR 9.3.2b)", () => {
  it("the Runner trashing a card from HQ does not meet the trigger; trashing an installed Corp card does (CR 9.3.2b)", () => {
    const s = board();
    setIdentity(s, "corp", "nbn-controlling-the-message");
    const inHq = putCard(s, "hedge-fund", "corp:hq");
    trashCard(s, inHq.id, { by: "runner" });
    expect(s.turn.firstCorpCardTrashMetPending).toBeFalsy();
    expect(s.turn.firstInstalledCorpCardTrashMetPending).toBeFalsy();
    const pad = rezzed(s, "pad-campaign", `server:${remote(s)}:root`);
    trashCard(s, pad.id, { by: "runner" });
    expect(s.turn.firstInstalledCorpCardTrashMetPending).toBe(true);
  });
});

describe("Top Hat (CR 10.2.2b, 1.21.5)", () => {
  it("the Runner chooses among the top 5 cards of R&D by position, seeing no titles (CR 10.2.2b)", () => {
    const s0 = board();
    putCard(s0, "top-hat", "runner:installed", { id: "hat" });
    for (const defId of ["hedge-fund", "enigma", "ice-wall"]) {
      putCard(s0, defId, "corp:rd", { index: 0 });
    }
    let s = runnerAction(s0);
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = walk(s, () => false);
    expect(s.pendingChoice?.sourceId).toBe("hat");
    const view = JSON.stringify(engineIdView(s, "runner").pendingChoice);
    for (const title of ["Hedge Fund", "Enigma", "Ice Wall"]) {
      expect(view).not.toContain(title);
    }
    expect(view).toContain("from the top of R&D");
  });
});

describe("Part fixes on Flashpoint cards filed under their areas", () => {
  it("Haas-Bioroid: Architects of Tomorrow's 4-credit discount applies only to a bioroid card (CR 1.2.1)", () => {
    const s = board();
    putCard(s, "ice-wall", "server:hq:ice", { id: "wall" });
    putCard(s, "eli-1-0", "server:hq:ice", { id: "eli" });
    s.corp.credits = 10;
    evalAs(
      s,
      s.corp.identityId,
      fx.do({
        kind: "may_rez_card_with_discount",
        discount: 4,
        subtype: "bioroid",
      }),
    );
    const ids = s.pendingChoice?.options.map((o) => o.id) ?? [];
    expect(ids).toContain("rez-discount:eli");
    expect(ids).not.toContain("rez-discount:wall");
  });

  it("Hyoubu Research Facility gains nothing from a psi game where the Corp only guessed (CR 10.14.5)", () => {
    const s = board();
    rezzed(s, "hyoubu-research-facility", `server:${remote(s)}:root`);
    s.corp.credits = 5;
    s.runner.credits = 5;
    startPsiGame(
      s,
      s.corp.identityId,
      2,
      fx.gainCredits("corp", 0),
      fx.gainCredits("corp", 0),
      {
        corpGuess: "amount",
      },
    );
    expect(psiRunnerBid(s, 1)).toBeNull();
    expect(psiCorpBid(s, 2)).toBeNull();
    expect(s.corp.credits).toBe(5);
    expect(s.turn.corpRevealedSecretSpend).toBeFalsy();
  });

  it("Psychokinesis installs the chosen card facedown and unrezzed, so the Runner does not see it (CR 8.5.2, 10.2.2a)", () => {
    const s = board();
    for (const defId of ["pad-campaign", "hedge-fund"]) {
      putCard(s, defId, "corp:rd", { index: 0 });
    }
    const op = putCard(s, "psychokinesis", "corp:play-area");
    evalAs(
      s,
      op.id,
      instructions("psychokinesis", (a) => a.class === "play"),
    );
    const pad = Object.values(s.cards).find((c) => c.defId === "pad-campaign")!;
    // The choices are evaluated in place: the engine's R&D look holds the
    // looked-at cards out of R&D's list meanwhile (area 13).
    const option = (id: string) =>
      s.pendingChoice!.options.find((o) => o.id === id)!.effect;
    let effect = option(`psychokinesis-install:${pad.id}`);
    s.pendingChoice = null;
    evalAs(s, op.id, effect);
    // With no remote yet, a new remote is the only place (CR 8.5.16b).
    if (s.pendingChoice) {
      effect = option("install-dest:__new_remote__");
      s.pendingChoice = null;
      evalAs(s, op.id, effect);
    }
    const t = s;
    expect(t.cards[pad.id]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(t.cards[pad.id]!.faceup).toBe(false);
    expect(JSON.stringify(engineIdView(t, "runner"))).not.toContain(
      "PAD Campaign",
    );
  });
});

describe("Biased Reporting (CR 1.14.5a)", () => {
  it("the Runner trashes their own cards, gains 1 credit each, and the Corp gains 2 for each one left (CR 1.14.5a)", () => {
    const s = board();
    putCard(s, "daily-casts", "runner:installed", { id: "casts" });
    putCard(s, "kati-jones", "runner:installed", { id: "kati" });
    const op = putCard(s, "biased-reporting", "corp:play-area");
    s.runner.credits = 0;
    s.corp.credits = 0;
    evalAs(
      s,
      op.id,
      fx.do({ kind: "resolve_biased_reporting", cardType: "resource" }),
    );
    s.activeSide = "corp";
    let t = choose(s, "br:trash:casts");
    t = choose(t, "br:done");
    expect(t.cards.casts!.zone).toBe("runner:heap");
    expect(t.runner.credits).toBe(1);
    expect(t.corp.credits).toBe(2);
    expect(t.turn.runnerTrashedOwnInstalledThisTurn).toBe(true);
  });

  it("when the Runner trashes every card of the chosen type, the Corp gains nothing and the operation ends (CR 1.14.5a)", () => {
    const s = board();
    putCard(s, "daily-casts", "runner:installed", { id: "casts" });
    putCard(s, "kati-jones", "runner:installed", { id: "kati" });
    const op = putCard(s, "biased-reporting", "corp:play-area");
    s.runner.credits = 0;
    s.corp.credits = 0;
    evalAs(
      s,
      op.id,
      fx.do({ kind: "resolve_biased_reporting", cardType: "resource" }),
    );
    s.activeSide = "corp";
    let t = choose(s, "br:trash:casts");
    t = choose(t, "br:trash:kati");
    expect(t.cards.casts!.zone).toBe("runner:heap");
    expect(t.cards.kati!.zone).toBe("runner:heap");
    expect(t.runner.credits).toBe(2);
    expect(t.corp.credits).toBe(0);
    expect(t.pendingChoice).toBeNull();
  });
});

describe("Standoff (CR 1.14.5a)", () => {
  it("the card the Runner chooses to trash is trashed by the Runner (CR 1.14.5a)", () => {
    const s = board();
    putCard(s, "daily-casts", "runner:installed", { id: "casts" });
    const agenda = putCard(s, "standoff", "corp:score");
    evalAs(
      s,
      agenda.id,
      fx.do({ kind: "runner_trash_standoff_after", cardId: "casts" } as never),
    );
    expect(s.cards.casts!.zone).toBe("runner:heap");
    expect(s.turn.runnerTrashedOwnInstalledThisTurn).toBe(true);
  });
});

describe("O₂ Shortage (CR 1.16.11b, 1.14.5a)", () => {
  it("with an empty grip the Runner has no trash option, so the Corp gains 2 clicks (CR 1.16.11b)", () => {
    const s = board();
    for (const id of [...s.runner.hand]) trashCard(s, id, { by: "runner" });
    const op = putCard(s, "o2-shortage", "corp:play-area");
    evalAs(
      s,
      op.id,
      instructions("o2-shortage", (a) => a.class === "play"),
    );
    expect(optionIds(s)).toEqual(["o2-decline"]);
    const clicks = s.corp.clicks;
    s.activeSide = "corp";
    const t = choose(s, "o2-decline");
    expect(t.corp.clicks).toBe(clicks + 2);
  });
});

/** MCA Informant hosted on a connection: the Runner is considered to have 1 more tag. */
function mcaInformant(s: GameState, hostId: string): void {
  const mca = putCard(s, "mca-informant", "corp:play-area");
  evalAs(s, mca.id, fx.do({ kind: "host_resolve", cardId: hostId } as never));
}

describe("Mars for Martians (CR 1.2.1, 1.9.4)", () => {
  it("the Runner gains 1 credit for each tag they have, and the Corp gains nothing (CR 1.2.1)", () => {
    const s = board();
    s.runner.tags = 3;
    s.runner.credits = 0;
    s.corp.credits = 0;
    const ev = putCard(s, "mars-for-martians", "runner:play-area");
    evalAs(
      s,
      ev.id,
      instructions("mars-for-martians", (a) => a.class === "play"),
    );
    expect(s.runner.credits).toBe(3);
    expect(s.corp.credits).toBe(0);
  });

  it("counts tags the Runner is considered to have (CR 1.9.4)", () => {
    const s = board();
    putCard(s, "kati-jones", "runner:installed", { id: "kati" });
    mcaInformant(s, "kati");
    s.runner.tags = 1;
    s.runner.credits = 0;
    const ev = putCard(s, "mars-for-martians", "runner:play-area");
    evalAs(
      s,
      ev.id,
      instructions("mars-for-martians", (a) => a.class === "play"),
    );
    expect(s.runner.credits).toBe(2);
  });
});

describe("Meteor Mining and Jarogniew Mercs (CR 1.9.4)", () => {
  it("Meteor Mining's 7 meat damage option counts tags the Runner is considered to have (CR 1.9.4)", () => {
    const s = board();
    putCard(s, "kati-jones", "runner:installed", { id: "kati" });
    mcaInformant(s, "kati");
    s.runner.tags = 1;
    const agenda = putCard(s, "meteor-mining", "corp:score");
    evalAs(s, agenda.id, fx.do({ kind: "may_gain_7_or_7_meat_if_tagged" }));
    expect(optionIds(s)).toContain("meat7");
  });

  it("Jarogniew Mercs loads power counters equal to the tags the Runner is considered to have plus 3 (CR 1.9.4)", () => {
    const s = board();
    putCard(s, "kati-jones", "runner:installed", { id: "kati" });
    mcaInformant(s, "kati");
    s.runner.tags = 1;
    const mercs = putCard(s, "jarogniew-mercs", "runner:installed");
    evalAs(
      s,
      mercs.id,
      fx.do({ kind: "jarogniew_load_power_equal_tags_plus_3" }),
    );
    expect(s.cards[mercs.id]!.powerCounters).toBe(5);
  });
});

describe("CFC Excavation Contract (CR 1.2.1)", () => {
  it("counts every rezzed bioroid, assets and upgrades as well as ice (CR 1.2.1)", () => {
    const s = board();
    const r = remote(s);
    rezzed(s, "bioroid-work-crew", `server:${r}:root`);
    const ice = putCard(s, "eli-1-0", "server:hq:ice");
    ice.rezzed = true;
    ice.faceup = true;
    putCard(s, "eli-1-0", "server:rd:ice");
    s.corp.credits = 0;
    const agenda = putCard(s, "cfc-excavation-contract", "corp:score");
    evalAs(
      s,
      agenda.id,
      instructions("cfc-excavation-contract", (a) => a.trigger === "score"),
    );
    expect(s.corp.credits).toBe(4);
  });
});

describe("Reshape (CR 10.2.2a)", () => {
  it("the Runner picks the 2 unrezzed pieces of ice by place, never seeing their titles, and they swap (CR 10.2.2a)", () => {
    const s = board();
    putCard(s, "ice-wall", "server:hq:ice", { id: "a" });
    putCard(s, "enigma", "server:rd:ice", { id: "b" });
    putCard(s, "hadrians-wall", "server:archives:ice", { id: "c" });
    const ev = putCard(s, "reshape", "runner:play-area");
    evalAs(s, ev.id, fx.do({ kind: "swap_2_unrezzed_ice" }));
    const view = () => JSON.stringify(engineIdView(s, "runner").pendingChoice);
    for (const title of ["Ice Wall", "Enigma", "Hadrian"]) {
      expect(view()).not.toContain(title);
    }
    s.activeSide = "runner";
    let t = choose(s, "choose-card:a");
    t = choose(t, "choose-card:b");
    expect(t.servers.hq!.ice).toEqual(["b"]);
    expect(t.servers.rd!.ice).toEqual(["a"]);
    expect(JSON.stringify(t.log.slice(-3))).not.toContain("Ice Wall");
  });
});

describe("Metamorph (CR 1.2.1)", () => {
  it("swapping ice offers only 2 other pieces of ice, never Metamorph itself (CR 1.2.1)", () => {
    const s = board();
    rezzed(s, "metamorph", "server:hq:ice", "meta");
    putCard(s, "ice-wall", "server:rd:ice", { id: "a" });
    putCard(s, "enigma", "server:archives:ice", { id: "b" });
    evalAs(
      s,
      "meta",
      fx.do({
        kind: "may_swap_two_installed_ice",
        otherThanSource: true,
      } as never),
    );
    expect(optionIds(s)).toEqual(["tenma:a", "tenma:b"]);
  });
});

describe("Mass-Driver and Inversificator (CR 6.5.7b, 9.10.1)", () => {
  /** Two rezzed code gates on HQ; Mass-Driver, Inversificator and Gordian Blade installed. */
  function twoGates(): GameState {
    const s0 = board();
    for (const id of ["outer", "inner"]) {
      const ice = putCard(s0, "enigma", "server:hq:ice", { id });
      ice.rezzed = true;
      ice.faceup = true;
    }
    putCard(s0, "mass-driver", "runner:installed", { id: "md" });
    putCard(s0, "gordian-blade", "runner:installed", { id: "gb" });
    let s = runnerAction(s0, 40);
    s = act(s, { type: "basic_run", serverId: "hq" });
    return walk(s, (t) => t.run?.phase === "encounter_ice");
  }

  function pumpTo(s: GameState, id: string, strength: number): GameState {
    while (breakerStrength(s, id) < strength) {
      const pump = paidOn(s, id).find((a) =>
        /strength/i.test(
          s.cards[id]!.paidAbilities?.find((p) => p.id === a.abilityId)
            ?.label ?? "",
        ),
      );
      if (!pump) throw new Error(`no pump on ${id}`);
      s = act(s, pump);
    }
    return s;
  }

  it("Mass-Driver's skip applies only when Mass-Driver broke every subroutine, and lives on the run (CR 6.5.7b, 9.10.1)", () => {
    let s = twoGates();
    expect(s.run?.encounter?.iceId).toBe("outer");
    s = pumpTo(s, "gb", 2);
    s = pumpTo(s, "md", 2);
    s = act(s, { type: "break_subroutine", breakerId: "md", subIndex: 0 });
    s = act(s, { type: "break_subroutine", breakerId: "gb", subIndex: 1 });
    expect(s.run?.encounter?.fullyBrokenByRunner).toBe(true);
    expect(encounterFullyBrokenBy(s.run?.encounter, "md")).toBe(false);
    s = walk(s, (t) => t.run?.encounter?.iceId === "inner");
    expect(s.run?.massDriverSkipSubsNextEncounter ?? 0).toBe(0);

    let t = twoGates();
    t = pumpTo(t, "md", 2);
    t = act(t, { type: "break_subroutine", breakerId: "md", subIndex: 0 });
    t = act(t, { type: "break_subroutine", breakerId: "md", subIndex: 1 });
    expect(encounterFullyBrokenBy(t.run?.encounter, "md")).toBe(true);
    t = walk(t, (u) => u.timingKey === "run.passIcePaw");
    t = walk(t, (u) => u.run?.encounter?.iceId === "inner");
    expect(t.run?.encounter?.notBrokenByRunner).toEqual([0, 1]);
  });

  it("Inversificator's swap is offered only after it fully broke the ice itself (CR 6.5.7b)", () => {
    const s0 = board();
    const ice = putCard(s0, "enigma", "server:hq:ice", { id: "gate" });
    ice.rezzed = true;
    ice.faceup = true;
    putCard(s0, "ice-wall", "server:rd:ice", { id: "other" });
    putCard(s0, "inversificator", "runner:installed", { id: "inv" });
    putCard(s0, "gordian-blade", "runner:installed", { id: "gb" });
    let s = runnerAction(s0, 40);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (t) => t.run?.phase === "encounter_ice");
    s = pumpTo(s, "gb", 2);
    s = act(s, { type: "break_subroutine", breakerId: "gb", subIndex: 0 });
    s = act(s, { type: "break_subroutine", breakerId: "gb", subIndex: 1 });
    s = walk(s, (t) => t.run?.phase !== "encounter_ice");
    expect(s.turn.inversificatorSwapUsedThisTurn).toBeFalsy();

    let t = runnerAction(s0, 40);
    t = act(t, { type: "basic_run", serverId: "hq" });
    t = walk(t, (u) => u.run?.phase === "encounter_ice");
    t = act(t, { type: "break_subroutine", breakerId: "inv", subIndex: 0 });
    t = act(t, { type: "break_subroutine", breakerId: "inv", subIndex: 1 });
    expect(encounterFullyBrokenBy(t.run?.encounter, "inv")).toBe(true);
    t = walk(t, (u) => u.run?.phase !== "encounter_ice");
    expect(t.turn.inversificatorSwapUsedThisTurn).toBe(true);
  });
});

describe("Alice Merchant: Clan Agitator (CR 9.6.5c)", () => {
  it("a successful HQ run does not use up the first-successful-Archives-run trash (CR 9.6.5c)", () => {
    const s0 = board();
    setIdentity(s0, "runner", "alice-merchant-clan-agitator");
    putCard(s0, "hedge-fund", "corp:hq", { id: "hq-1" });
    putCard(s0, "hedge-fund", "corp:hq", { id: "hq-2" });
    let s = runnerAction(s0);
    s = act(s, { type: "basic_run", serverId: "hq" });
    for (let i = 0; i < 50 && s.run; i++) {
      s = answerBreachOnly(s);
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "finish_access") ??
        legal.find((a) => a.type === "finish_breach") ??
        legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) break;
      s = act(s, next);
    }
    expect(s.turn.onSuccessfulRunFiredIds).not.toContain(s.runner.identityId);
    s = walk(s, (t) => t.timingKey === "runner.takeAction");
    expect([s.timingKey, optionIds(s)]).toEqual(["runner.takeAction", []]);
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = walk(s, () => false);
    expect(s.turn.onSuccessfulRunFiredIds).toContain(s.runner.identityId);
  });
});

describe("Bug Out Bag (CR 8.5.11b, 8.4.2)", () => {
  it("installing for X places X power counters, paying X once with no second choice (CR 8.5.11b)", () => {
    const s0 = board();
    putCard(s0, "bug-out-bag", "runner:grip", { id: "bob" });
    let s = runnerAction(s0, 10);
    s = act(s, {
      type: "basic_install",
      cardId: "bob",
      destination: { kind: "installed" },
    } as Action);
    s = choose(s, "install-x:2");
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      expect(optionIds(s).some((id) => id.startsWith("x:"))).toBe(false);
      s = choose(s, optionIds(s)[0]!);
    }
    expect(s.cards.bob!.zone).toBe("runner:installed");
    expect(s.cards.bob!.powerCounters).toBe(2);
    expect(s.runner.credits).toBe(8);
  });

  it("the turn-end draw goes through the draw procedure, then Bug Out Bag is trashed (CR 8.4.2)", () => {
    const s = board();
    const bob = putCard(s, "bug-out-bag", "runner:installed");
    bob.powerCounters = 2;
    for (let i = 0; i < 3; i++) putCard(s, "sure-gamble", "runner:stack");
    s.activeSide = "runner";
    const before = s.turn.uotRunnerCardsDrawnThisTurn ?? 0;
    evalAs(s, bob.id, fx.do({ kind: "draw_per_power_then_trash" } as never));
    expect(s.cards[bob.id]!.zone).toBe("runner:heap");
    expect((s.turn.uotRunnerCardsDrawnThisTurn ?? 0) - before).toBe(2);
  });
});

describe("Network Exchange (CR 1.8.4a)", () => {
  it("a Network Exchange in the stack does not raise the Corp's ice install cost; an installed one does (CR 1.8.4a)", () => {
    const s0 = board();
    putCard(s0, "ice-wall", "server:hq:ice", { id: "first" });
    putCard(s0, "network-exchange", "runner:stack");
    putCard(s0, "ice-wall", "corp:hq", { id: "second" });
    putCard(s0, "ice-wall", "corp:hq", { id: "third" });
    const corp = (t: GameState) => {
      t.activeSide = "corp";
      t.timingKey = "corp.takeAction";
      t.corp.clicks = 3;
      t.corp.credits = 10;
      return t;
    };
    let t = corp(s0);
    t = act(t, {
      type: "basic_install",
      cardId: "second",
      destination: { kind: "protect", serverId: "hq" },
    } as Action);
    // One ice already protects HQ: 1 credit to install the second (CR 8.5.11).
    expect(t.corp.credits).toBe(9);
    putCard(t, "network-exchange", "runner:installed");
    t = corp(walk(t, (u) => u.timingKey === "corp.takeAction"));
    t = act(t, {
      type: "basic_install",
      cardId: "third",
      destination: { kind: "protect", serverId: "hq" },
    } as Action);
    // Two ice protect HQ: 2, plus 1 for the installed Network Exchange.
    expect(t.corp.credits).toBe(10 - 3);
  });
});

describe("Synth DNA Modification (CR 10.4.2a, 9.3.2b)", () => {
  it("the first subroutine broken on AP ice each turn does 1 net damage, not core damage, before the ice is fully broken (CR 10.4.2a)", () => {
    const s0 = board();
    rezzed(s0, "synth-dna-modification", `server:${remote(s0)}:root`, "synth");
    const ice = putCard(s0, "cobra", "server:hq:ice", { id: "cobra" });
    ice.rezzed = true;
    ice.faceup = true;
    putCard(s0, "mimic", "runner:installed", { id: "mimic" });
    for (let i = 0; i < 3; i++) putCard(s0, "sure-gamble", "runner:grip");
    let s = runnerAction(s0, 40);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (t) => t.run?.phase === "encounter_ice");
    const grip = s.runner.hand.length;
    const core = s.runner.coreDamage ?? 0;
    s = act(s, { type: "break_subroutine", breakerId: "mimic", subIndex: 0 });
    for (let i = 0; i < 5 && (s.pendingDamage || s.pendingChoice); i++) {
      const accept = legalActions(s).find((a) => a.type === "accept_damage");
      if (!accept) break;
      s = act(s, accept);
    }
    expect(s.run?.encounter?.fullyBrokenByRunner).toBeFalsy();
    expect(s.runner.coreDamage ?? 0).toBe(core);
    expect(s.runner.hand.length).toBe(grip - 1);
    expect(s.turn.synthDnaFiredThisTurn).toBe(true);
  });
});

describe("Transparency Initiative (CR 1.2.1)", () => {
  it("each advance of the host agenda gains the Corp 1 credit, not 2 (CR 1.2.1)", () => {
    const s = board();
    const r = remote(s);
    const agenda = putCard(s, "hostile-takeover", `server:${r}:root`, {
      id: "agenda",
    });
    const ti = putCard(s, "transparency-initiative", "corp:play-area", {
      id: "ti",
    });
    evalAs(
      s,
      ti.id,
      fx.do({
        kind: "resolve_transparency_initiative_host",
        agendaId: agenda.id,
      } as never),
    );
    expect(s.cards.ti!.hostId).toBe("agenda");
    s.activeSide = "corp";
    s.timingKey = "corp.takeAction";
    s.corp.clicks = 3;
    s.corp.credits = 5;
    const t = act(s, { type: "advance", cardId: "agenda" });
    expect(t.corp.credits).toBe(5 - 1 + 1);
  });
});

describe("Reeducation (CR 8.4.2)", () => {
  it("the Corp draws the cards it added to R&D through the draw procedure (CR 8.4.2)", () => {
    const s = board();
    putCard(s, "hedge-fund", "corp:hq", { id: "h1" });
    putCard(s, "hedge-fund", "corp:hq", { id: "h2" });
    const agenda = putCard(s, "reeducation", "corp:score");
    const draws = s.turn.corpDrawsThisTurn ?? 0;
    evalAs(
      s,
      agenda.id,
      fx.do({ kind: "resolve_reeducation", cardIds: ["h1", "h2"] } as never),
    );
    expect(s.corp.deck.slice(-2)).toEqual(["h1", "h2"]);
    expect((s.turn.corpDrawsThisTurn ?? 0) - draws).toBe(1);
    expect(s.corp.hand).toHaveLength(2);
  });
});

describe("Khondi Plaza (CR 1.10.4b)", () => {
  it("its recurring credits can pay to rez ice protecting its server, and not an asset there (CR 1.10.4b)", () => {
    const s = board();
    const r = remote(s);
    const khondi = rezzed(s, "khondi-plaza", `server:${r}:root`);
    khondi.recurringCredits = 2;
    putCard(s, "ice-wall", `server:${r}:ice`, { id: "wall" });
    putCard(s, "pad-campaign", `server:${r}:root`, { id: "pad" });
    s.corp.credits = 0;
    expect(creditsAvailable(s, "corp", { for: "rez", cardId: "wall" })).toBe(2);
    expect(creditsAvailable(s, "corp", { for: "rez", cardId: "pad" })).toBe(0);
  });
});

describe("Lean and Mean (CR 9.12.1d)", () => {
  it("an icebreaker installed during the run also has +2 strength for that run (CR 9.10.1, 1.2.1)", () => {
    const s0 = board();
    putCard(s0, "ice-wall", "server:hq:ice", { id: "wall" });
    putCard(s0, "lean-and-mean", "runner:grip", { id: "lam" });
    putCard(s0, "corroder", "runner:grip", { id: "corroder" });
    let s = runnerAction(s0, 20);
    s = act(s, { type: "play_event", cardId: "lam", serverId: "hq" } as Action);
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      const run = optionIds(s).find((id) => id === "run:hq");
      s = choose(s, run ?? optionIds(s)[0]!);
    }
    expect(s.run?.attackedServerId).toBe("hq");
    const printed = s.cards.corroder!.breaker?.strength ?? 2;
    putCard(s, "corroder", "runner:installed", { id: "corroder-2" });
    noteInstalledThisTurn(s, "corroder-2");
    expect(breakerStrength(s, "corroder-2")).toBe(printed + 2);
  });
});

describe("Loki (CR 9.10.1)", () => {
  it("the subtypes and subroutines Loki gained are gone when the run ends (CR 9.10.1)", () => {
    const s0 = board();
    const loki = putCard(s0, "loki", "server:hq:ice", { id: "loki" });
    loki.rezzed = true;
    loki.faceup = true;
    const printedSubs = loki.subroutines!.length;
    const printedTypes = [...(loki.subtypes ?? [])];
    rezzed(s0, "enigma", "server:rd:ice", "enigma");
    let s = runnerAction(s0);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (t) => t.run?.phase === "encounter_ice");
    const pick = optionIds(s).find((id) => id.includes("enigma"));
    expect(pick, optionIds(s).join(", ")).toBeDefined();
    s = choose(s, pick!);
    expect(s.cards.loki!.subtypes).toContain("code gate");
    expect(s.cards.loki!.subroutines!.length).toBeGreaterThan(printedSubs);
    for (let i = 0; i < 50 && s.run; i++) {
      s = answerBreachOnly(s);
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "accept_end_the_run") ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (s.pendingChoice) {
        s = choose(s, optionIds(s).at(-1)!);
        continue;
      }
      if (!next) break;
      s = act(s, next);
    }
    expect(s.run).toBeNull();
    expect(s.cards.loki!.subtypes).toEqual(printedTypes);
    expect(s.cards.loki!.subroutines!.length).toBe(printedSubs);
  });
});

describe("MaW (CR 9.3.2b, 7.2.4)", () => {
  it("the first access each turn the Runner leaves alone makes the Corp trash a random HQ card, even if a later access in the breach trashes (CR 9.3.2b)", () => {
    const s0 = board();
    putCard(s0, "maw", "runner:installed", { id: "maw" });
    const r = remote(s0);
    putCard(s0, "pad-campaign", `server:${r}:root`, { id: "pad1" });
    putCard(s0, "pad-campaign", `server:${r}:root`, { id: "pad2" });
    putCard(s0, "hedge-fund", "corp:hq", { id: "h1" });
    let s = runnerAction(s0, 20);
    const hq = s.corp.hand.length;
    s = toAccess(s, r, "pad1");
    s = act(s, { type: "finish_access" });
    expect(s.corp.hand.length).toBe(hq - 1);
    // The trashed HQ card is no candidate of this breach (CR 7.4.5).
    const trashed = s.corp.discardPile.at(-1)!;
    expect(s.run?.accessCandidates ?? []).not.toContain(trashed);
    s = walk(s, () => legalActions(s).some((a) => a.type === "access_card"));
    const second = legalActions(s).find(
      (a) => a.type === "access_card" && a.cardId === "pad2",
    );
    expect(second).toBeDefined();
    s = act(s, second!);
    s = act(s, { type: "trash_accessed", cardId: "pad2" });
    expect(s.corp.hand.length).toBe(hq - 1);
  });
});

describe("Rip Deal (CR 1.8.3a, 7.3.5)", () => {
  it("on HQ the run event itself offers to add as many heap cards as the Runner may access instead (CR 1.8.3a, 7.3.5)", () => {
    const s0 = board();
    putCard(s0, "hedge-fund", "corp:hq");
    putCard(s0, "hedge-fund", "corp:hq");
    putCard(s0, "sure-gamble", "runner:heap", { id: "heap-1" });
    putCard(s0, "sure-gamble", "runner:heap", { id: "heap-2" });
    putCard(s0, "rip-deal", "runner:grip", { id: "rip" });
    let s = runnerAction(s0, 20);
    s = act(s, { type: "play_event", cardId: "rip", serverId: "hq" } as Action);
    s = walk(s, () => false);
    expect(s.pendingChoice?.sourceId).toBe("rip");
    expect(optionIds(s)).toEqual(["decl:rip:rip:1", "decl:decline"]);
    const grip = s.runner.hand.length;
    s = choose(s, "decl:rip:rip:1");
    expect(s.runner.hand.length).toBe(grip + 1);
  });

  it("once the Runner takes Rip Deal's cards, no card in HQ is accessed, and a card in HQ's root still is (CR 7.3.4a, 7.3.5)", () => {
    const s0 = board();
    putCard(s0, "hedge-fund", "corp:hq");
    putCard(s0, "hedge-fund", "corp:hq");
    putCard(s0, "hokusai-grid", "server:hq:root", { id: "grid" });
    putCard(s0, "sure-gamble", "runner:heap", { id: "heap-1" });
    putCard(s0, "rip-deal", "runner:grip", { id: "rip" });
    let s = runnerAction(s0, 20);
    s = act(s, { type: "play_event", cardId: "rip", serverId: "hq" } as Action);
    s = walk(s, () => false);
    expect(optionIds(s)).toContain("decl:rip:rip:1");
    s = choose(s, "decl:rip:rip:1");
    s = walk(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
    const offers = legalActions(s)
      .filter((a) => a.type === "access_card")
      .map((a) => (a as { cardId: string }).cardId);
    expect(offers).toEqual(["grid"]);
    expect(s.run?.randomAccessLimit).toBe(0);
  });
});

describe("Part fixes on Red Sand cards filed under their areas", () => {
  it("Zed 2.0's third subroutine does nothing unless the Runner lost a click to break a subroutine this run (CR 1.16.11b)", () => {
    const s0 = board();
    const zed = putCard(s0, "zed-2-0", "server:hq:ice", { id: "zed" });
    zed.rezzed = true;
    zed.faceup = true;
    let s = runnerAction(s0);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (t) => t.run?.phase === "encounter_ice");
    const core = s.runner.coreDamage ?? 0;
    evalAs(s, "zed", s.cards.zed!.subroutines![2]!.effect);
    expect(s.runner.coreDamage ?? 0).toBe(core);
    // After the Runner loses a click to break, the subroutine does 2 core damage.
    const clickBreak = legalActions(s).find(
      (a) => a.type === "break_bioroid_subroutine",
    );
    expect(clickBreak).toBeDefined();
    s = act(s, clickBreak!);
    expect(s.run?.lostClickToBreakThisRun).toBe(true);
    evalAs(s, "zed", s.cards.zed!.subroutines![2]!.effect);
    expect(s.runner.coreDamage ?? 0).toBe(core + 2);
  });

  it("Bioroid Work Crew's install from HQ offers no Decline (CR 1.2.1)", () => {
    const s = board();
    const r = remote(s);
    const crew = rezzed(s, "bioroid-work-crew", `server:${r}:root`);
    putCard(s, "pad-campaign", "corp:hq");
    evalAs(
      s,
      crew.id,
      instructions(
        "bioroid-work-crew",
        (a) => a.id === "bioroid-work-crew-install",
      ),
    );
    expect(optionIds(s).length).toBeGreaterThan(0);
    expect(optionIds(s)).not.toContain("decline");
  });

  it("Restore installs an agenda facedown and reveals it, so the Runner does not keep seeing it (CR 8.5.13d, 8.5.2)", () => {
    const s = board();
    const agenda = putCard(s, "hostile-takeover", "corp:archives", {
      id: "ht",
    });
    agenda.faceup = true;
    const op = putCard(s, "restore", "corp:play-area");
    s.corp.credits = 10;
    const r = remote(s);
    const reveals = s.revealSeq ?? 0;
    evalAs(
      s,
      op.id,
      fx.do({
        kind: "install_corp_card",
        cardId: "ht",
        from: ["archives"],
        serverId: r,
        rez: true,
        rezPaying: true,
      }),
    );
    expect(s.revealSeq ?? 0).toBe(reveals + 1);
    expect(s.cards.ht!.zone).toBe(`server:${r}:root`);
    expect(s.cards.ht!.faceup).toBe(false);
    expect(s.cards.ht!.rezzed).toBeFalsy();
  });
});
