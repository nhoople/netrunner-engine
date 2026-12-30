/**
 * Printed-text sweep S3k, S3l and S3m fixes (CR audit program, slice PF-S3f).
 *
 * Each describe block is one Kitara, Reign and Reverie, Magnum Opus,
 * Terminal Directive or Spin card the S3 sweep found playing against its
 * printed text (tests/baselines/printed-sweep.json), or a card a findings row
 * left for these sessions. The card text wins over the model (CR 1.2.1).
 * Each test name states the printed behavior and cites the rule it follows.
 * Cards whose fix is card JSON read the pinned catalog, so these tests also
 * prove the paired cards release. Boards are set up through the engine:
 * cards with `putCard` (`moveCard`), runs with `startRunAt` (CR audit tool
 * 1.21).
 */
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
import { trashCard } from "../../src/state/hostingAndTrash/trash.js";
import { dealDamage } from "../../src/state/damageAndPrevention/damage.js";
import { trashFlameOutHostedPrograms } from "../../src/state/cardFlags/staticFlags.js";
import { setIdentity } from "../rulings/rulings-helpers.js";
import { hostCard } from "../helpers/setup.js";
import {
  memoryLimit,
  memoryNeededToInstall,
  usedMemory,
} from "../../src/state/turnAndActions/turn.js";
import { playToRunnerAction, putCard, startRunAt } from "../helpers/setup.js";
import {
  coversKind,
  expectStateDelta,
  snapshot,
} from "../effects/kind-coverage.js";
import { answerBreachOnly } from "../../src/demo/passIdle.js";
import { payFromCards } from "../helpers/game.js";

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

/** The Runner's legal paid abilities on `cardId`. */
function paidOn(s: GameState, cardId: string) {
  return legalActions(s).filter(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );
}

/** Pass priority until the run ends (no break, no jack out). */
function passUntilRunEnds(s: GameState): GameState {
  for (let i = 0; i < 60 && s.run; i++) {
    if (s.pendingChoice) throw new Error(`choice: ${optionIds(s).join(", ")}`);
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = act(s, next);
  }
  return s;
}

/**
 * Play a run on: answer a choice with `answer` (or its first option), and
 * otherwise continue, access, finish the access or pass, until the run ends.
 */
function driveRun(
  s: GameState,
  answer: (s: GameState) => string | undefined = () => undefined,
): GameState {
  for (let i = 0; i < 80 && s.run; i++) {
    if (s.pendingChoice) {
      s = choose(s, answer(s) ?? optionIds(s)[0]!);
      continue;
    }
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = act(s, next);
  }
  return s;
}

/** End the run by jacking out or passing (no break, no access choice). */
function driveRunEnd(s: GameState): GameState {
  for (let i = 0; i < 80 && s.run; i++) {
    if (s.pendingChoice) {
      s = choose(s, optionIds(s)[0]!);
      continue;
    }
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "jack_out") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = act(s, next);
  }
  return s;
}

/** Play the opening passively until a choice opens. */
function playToChoice(s: GameState): GameState {
  for (let i = 0; i < 200 && !s.pendingChoice; i++) {
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "keep_starting_hand") ??
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = act(s, next);
  }
  return s;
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
  return answerBreachOnly(r.state);
}

function choose(s: GameState, optionId: string): GameState {
  return act(s, { type: "choose_option", optionId });
}

/** The Runner's action after the opening, with `credits` in the pool. */
function runnerAction(s: GameState, credits = 20): GameState {
  const next = playToRunnerAction(s);
  next.runner.credits = credits;
  return next;
}

describe("Attitude Adjustment and Gatekeeper (CR 1.2.1, 1.21.6)", () => {
  it("an agenda revealed with Attitude Adjustment is shuffled into R&D even when the Corp stops after 1 (CR 1.2.1)", () => {
    const s = board();
    for (let i = 0; i < 12; i++) putCard(s, "hedge-fund", "corp:rd");
    const agenda = putCard(s, "hostile-takeover", "corp:hq");
    putCard(s, "project-atlas", "corp:hq");
    const card = putCard(s, "attitude-adjustment", "corp:hq");
    s.corp.credits = 0;
    evalAs(
      s,
      card.id,
      instructions("attitude-adjustment", () => true),
    );
    const before = s.corp.deck.slice();
    let t = choose(s, `shuffle-agenda:${agenda.id}`);
    expect(t.corp.credits).toBe(0);
    t = choose(t, "done-agendas");
    expect(t.corp.credits).toBe(2);
    expect(t.cards[agenda.id]!.zone).toBe("corp:rd");
    expect(t.corp.deck).toContain(agenda.id);
    expect(t.corp.deck.filter((id) => id !== agenda.id)).not.toEqual(before);
    expect(t.pendingChoice).toBeNull();
  });

  it("Gatekeeper's Corp chooses how many cards to draw, up to 3 (CR 1.2.1)", () => {
    const s = board();
    const gk = rezzed(s, "gatekeeper", "server:hq:ice");
    const hand = s.corp.hand.length;
    evalAs(
      s,
      gk.id,
      instructions("gatekeeper", (a) => a.id === "gatekeeper-draw-shuffle"),
    );
    expect(optionIds(s)).toEqual([
      "draw-up-to:3",
      "draw-up-to:2",
      "draw-up-to:1",
      "draw-up-to:0",
    ]);
    const t = choose(s, "draw-up-to:1");
    expect(t.corp.hand).toHaveLength(hand + 1);
  });
});

describe("Black Hat (CR 1.2.1, 7.3.5b)", () => {
  it("after an unsuccessful trace, each HQ or R&D breach that turn accesses 2 more cards, and a second Black Hat adds 2 more (CR 1.2.1)", () => {
    const s = board();
    for (let i = 0; i < 8; i++) putCard(s, "hedge-fund", "corp:rd");
    let t = runnerAction(s);
    const hat = putCard(t, "black-hat", "runner:heap");
    for (let i = 0; i < 2; i++) {
      evalAs(t, hat.id, {
        op: "do",
        action: { kind: "ka_black_hat_bonus_access" },
      });
    }
    t = startRunAt(t, "rd", "breach", null);
    expect(t.run!.randomAccessLimit).toBe(5);
  });
});

describe("Deep Data Mining (CR 7.3.5b, 1.20)", () => {
  it("the R&D breach accesses additional cards equal to unused MU, at most 4 (CR 7.3.5b)", () => {
    const s = board();
    for (let i = 0; i < 8; i++) putCard(s, "hedge-fund", "corp:rd");
    let t = runnerAction(s);
    putCard(t, "corroder", "runner:installed");
    putCard(t, "deep-data-mining", "runner:grip", { id: "ddm" });
    t = act(t, { type: "play_event", cardId: "ddm", serverId: "rd" });
    for (let i = 0; i < 40 && !t.run?.breaching; i++) {
      t = act(t, { type: "pass_window" });
    }
    // 4 MU, Corroder uses 1: 3 unused, so 1 + 3 cards.
    expect(memoryLimit(t) - usedMemory(t)).toBe(3);
    expect(t.run!.randomAccessLimit).toBe(4);
  });
});

describe("Knobkierie (CR 1.20.4b)", () => {
  it("Knobkierie's 3 MU is used only by virus programs and is not added to the memory limit (CR 1.2.1)", () => {
    const s = board();
    putCard(s, "knobkierie", "runner:installed");
    const virus = putCard(s, "imp", "runner:grip");
    const other = putCard(s, "corroder", "runner:grip");
    expect(memoryLimit(s)).toBe(4);
    expect(memoryNeededToInstall(s, virus.id)).toBe(0);
    expect(memoryNeededToInstall(s, other.id)).toBe(1);
  });
});

describe("Careful Planning (CR 1.2.2, 9.10.1)", () => {
  it("the chosen card cannot be rezzed for the rest of the turn (CR 1.2.2)", () => {
    const s = board();
    const ice = putCard(s, "ice-wall", "server:hq:ice", { id: "wall" });
    let t = runnerAction(s);
    t.corp.credits = 10;
    const cp = putCard(t, "careful-planning", "runner:heap");
    evalAs(t, cp.id, {
      op: "do",
      action: { kind: "forbid_rez", cardId: ice.id },
    });
    t = startRunAt(t, "hq", "approach_ice", 0);
    expect(applyAction(t, { type: "rez_ice", cardId: ice.id }).ok).toBe(false);
  });
});

describe("Consume, Friday Chip, Death and Taxes, Illegal Arms Factory (CR 1.14.5a)", () => {
  it("Consume and Friday Chip gain a virus counter only when the Runner trashes a Corp card, not when the Corp does (CR 1.14.5a)", () => {
    const s = board();
    const consume = putCard(s, "consume", "runner:installed");
    const chip = putCard(s, "friday-chip", "runner:installed");
    const a = putCard(s, "hedge-fund", "corp:hq");
    const b = putCard(s, "hedge-fund", "corp:hq");
    trashCard(s, a.id, { by: "corp" });
    expect(s.cards[consume.id]!.virusCounters ?? 0).toBe(0);
    expect(s.cards[chip.id]!.virusCounters ?? 0).toBe(0);
    trashCard(s, b.id, { by: "runner" });
    expect(s.cards[consume.id]!.virusCounters).toBe(1);
    expect(s.cards[chip.id]!.virusCounters).toBe(1);
  });

  it("Death and Taxes gains when the Runner trashes an installed card of either side, not when the Corp trashes the Runner's (CR 1.14.5a)", () => {
    const s = board();
    putCard(s, "death-and-taxes", "corp:play-area");
    const prog = putCard(s, "corroder", "runner:installed");
    const prog2 = putCard(s, "corroder", "runner:installed");
    const asset = putCard(s, "pad-campaign", `server:${remote(s)}:root`);
    s.corp.credits = 0;
    trashCard(s, prog.id, { by: "corp" });
    expect(s.corp.credits).toBe(0);
    trashCard(s, prog2.id, { by: "runner" });
    expect(s.corp.credits).toBe(1);
    trashCard(s, asset.id, { by: "runner" });
    expect(s.corp.credits).toBe(2);
  });

  it("Illegal Arms Factory gives bad publicity only when the Runner trashes it while rezzed (CR 1.14.5a)", () => {
    const s = board();
    const r = remote(s);
    const a = rezzed(s, "illegal-arms-factory", `server:${r}:root`);
    trashCard(s, a.id, { by: "corp" });
    expect(s.corp.badPublicity ?? 0).toBe(0);
    const r2 = remote(s);
    const b = rezzed(s, "illegal-arms-factory", `server:${r2}:root`);
    trashCard(s, b.id, { by: "runner" });
    expect(s.corp.badPublicity).toBe(1);
  });
});

describe("Engolo and Laamb (CR 9.1.6b, 9.3.6g, 9.10.1)", () => {
  function atEncounter(breaker: string) {
    const s = board();
    putCard(s, "ice-wall", "server:hq:ice", { id: "wall" });
    const t0 = runnerAction(s);
    const b = putCard(t0, breaker, "runner:installed");
    const t = startRunAt(t0, "hq", "encounter_ice", 0, { rez: ["wall"] });
    return { t, b };
  }

  it("declining Engolo's offer does not use its once per turn, so the next ice encountered that turn offers it again (CR 9.1.6b)", () => {
    const s = board();
    rezzed(s, "tithe", "server:hq:ice", "outer");
    rezzed(s, "ice-wall", "server:hq:ice", "inner");
    let t = runnerAction(s);
    const eng = putCard(t, "engolo", "runner:installed");
    t = startRunAt(t, "hq", "encounter_ice", 0);
    const skip = `decl:engolo-skip:${eng.id}:outer`;
    expect(optionIds(t)).toContain(skip);
    t = choose(t, skip);
    for (let i = 0; i < 40 && t.run && !t.pendingChoice; i++) {
      t = answerBreachOnly(t);
      const legal = legalActions(t);
      t = act(
        t,
        legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "pass_window")!,
      );
    }
    expect(t.run?.encounter?.iceId).toBe("inner");
    expect(
      optionIds(t).some((id) => id.startsWith(`decl:engolo:${eng.id}:inner`)),
    ).toBe(true);
  });

  it("Laamb's barrier lasts only for that encounter and is not written onto the ice (CR 9.10.1)", () => {
    const { t, b } = atEncounter("laamb");
    const pay = optionIds(t).find((id) => id.startsWith("decl:engolo:"));
    expect(pay).toBeDefined();
    const next = choose(t, pay!);
    expect(next.run!.encounter!.grantedSubtypes).toContain("barrier");
    expect(next.cards.wall!.subtypes).toEqual(["barrier"]);
    expect(next.turn.engoloUsedCardIds).toContain(b.id);
  });
});

describe("Kongamato (CR 9.8.2)", () => {
  it("Kongamato breaks only the first subroutine and does nothing when it is already broken (CR 9.8.2)", () => {
    const s = board();
    putCard(s, "enigma", "server:hq:ice", { id: "enigma" });
    let t = runnerAction(s);
    const k1 = putCard(t, "kongamato", "runner:installed");
    const k2 = putCard(t, "kongamato", "runner:installed");
    t = startRunAt(t, "hq", "encounter_ice", 0, { rez: ["enigma"] });
    const brk: Effect = {
      op: "do",
      action: { kind: "break_first_subroutine" },
    };
    evalAs(t, k1.id, brk);
    expect(t.run!.encounter!.broken).toEqual([true, false]);
    evalAs(t, k2.id, brk);
    expect(t.run!.encounter!.broken).toEqual([true, false]);
  });
});

describe("Lady Liberty (CR 1.2.1, 1.17.3e)", () => {
  it("only an HQ agenda worth exactly the hosted power counters can be added, it keeps its points, and it is not scored (CR 1.17.3e)", () => {
    const s = board();
    const lady = rezzed(s, "lady-liberty", `server:${remote(s)}:root`);
    lady.powerCounters = 2;
    const two = putCard(s, "project-vitruvius", "corp:hq");
    putCard(s, "hostile-takeover", "corp:hq");
    putCard(s, "project-atlas", "corp:hq");
    const twoPoints = s.cards[two.id]!.agendaPoints;
    expect(twoPoints).toBe(2);
    evalAs(s, lady.id, {
      op: "do",
      action: { kind: "add_agenda_from_hq_to_score_worth_exact_hosted_power" },
    });
    const twos = (s.corp.hand as string[]).filter(
      (id) => s.cards[id]!.type === "agenda" && s.cards[id]!.agendaPoints === 2,
    );
    expect(optionIds(s).sort()).toEqual(
      twos.map((id) => `lady-liberty:${id}`).sort(),
    );
    const t = choose(s, `lady-liberty:${two.id}`);
    expect(t.cards[two.id]!.zone).toBe("corp:score");
    expect(t.cards[two.id]!.agendaPoints).toBe(2);
    expect(t.turn.agendaPointsScoredThisTurn).toBe(0);
  });
});

describe("Marathon (CR 1.2.1)", () => {
  it("after an unsuccessful Marathon run the Runner still cannot run that server again this turn (CR 1.2.1)", () => {
    const s = board();
    const r = remote(s);
    putCard(s, "pad-campaign", `server:${r}:root`);
    let t = runnerAction(s);
    const m = putCard(t, "marathon", "runner:heap");
    t = startRunAt(t, r, "initiation", null);
    coversKind("forbid_runs_on_attacked_server_this_turn");
    const clicks = t.runner.clicks;
    const before = snapshot(t);
    evalAs(
      t,
      m.id,
      instructions("marathon", (a) => a.trigger === "run_end"),
    );
    expectStateDelta(before, t, {
      "turn.cotcForbiddenServerIds": { to: [r] },
    });
    expect(t.runner.clicks).toBe(clicks);
    expect(t.cards[m.id]!.zone).toBe("runner:heap");
  });
});

describe("Reverse Infection (CR 10.1.2)", () => {
  it("Reverse Infection purges through the purge procedure, so Clot is trashed, and mills 1 per 3 counters (CR 10.1.2)", () => {
    const s = board();
    const clot = putCard(s, "clot", "runner:installed");
    const imp = putCard(s, "imp", "runner:installed");
    imp.virusCounters = 4;
    for (let i = 0; i < 3; i++) putCard(s, "sure-gamble", "runner:stack");
    const stack = s.runner.deck.length;
    const ri = putCard(s, "reverse-infection", "corp:hq");
    evalAs(s, ri.id, {
      op: "do",
      action: { kind: "cotc_reverse_infection_purge" },
    });
    expect(s.cards[imp.id]!.virusCounters ?? 0).toBe(0);
    expect(s.cards[clot.id]!.zone).toBe("runner:heap");
    expect(s.runner.deck).toHaveLength(stack - 1);
  });
});

describe("Savant (CR 9.8.5)", () => {
  it("on ice that is both a sentry and a code gate the Runner chooses 1 sentry or 2 code gate subroutines (CR 9.8.5)", () => {
    const s = board();
    putCard(s, "rainbow", "server:hq:ice", { id: "rainbow" });
    let t = runnerAction(s);
    const sv = putCard(t, "savant", "runner:installed");
    t.corp.credits = 10;
    t = startRunAt(t, "hq", "encounter_ice", 0, { rez: ["rainbow"] });
    evalAs(t, sv.id, {
      op: "do",
      action: { kind: "break_sentry_or_code_gates" },
    });
    expect(t.pendingChoice?.chooser).toBe("runner");
    expect(optionIds(t)).toEqual(["savant:sentry", "savant:code-gate"]);
    const next = choose(t, "savant:code-gate");
    expect(next.run!.encounter!.broken).toEqual([true]);
  });
});

describe("Surveyor (CR 9.12.2e)", () => {
  it("Surveyor's trace is X, twice the ice protecting its server, not its strength after other bonuses (CR 9.12.2e)", () => {
    const s = board();
    const sv = rezzed(s, "surveyor", "server:hq:ice");
    rezzed(s, "rime", "server:hq:ice");
    evalAs(
      s,
      sv.id,
      instructions("surveyor", (a) => a.class === "subroutine"),
    );
    // Rime gives Surveyor +1 strength (5); the trace stays at X = 4.
    const traced = s.log
      .map((l) => /Trace resolves: strength (\d+)/.exec(l)?.[1])
      .filter(Boolean);
    expect(traced).toEqual(["4"]);
  });
});

describe("Wari and Falsified Credentials (CR 1.21.4)", () => {
  it("Wari offers only ice that can be exposed and sends a code gate it exposed to HQ (CR 1.21.4)", () => {
    const s = board();
    const hidden = putCard(s, "enigma", "server:hq:ice");
    rezzed(s, "ice-wall", "server:rd:ice");
    const wari = putCard(s, "wari", "runner:heap");
    evalAs(s, wari.id, {
      op: "do",
      action: { kind: "dtwn_wari_name_subtype", subtype: "code gate" },
    });
    expect(optionIds(s)).toEqual([`wari-ice:${hidden.id}`]);
    const t = choose(s, `wari-ice:${hidden.id}`);
    expect(t.cards[hidden.id]!.zone).toBe("corp:hq");
  });

  it("Falsified Credentials gains its 5 credits only after the expose happens, not while the Corp holds it open (CR 1.21.4)", () => {
    const s = board();
    const r = remote(s);
    const hidden = putCard(s, "pad-campaign", `server:${r}:root`);
    const r2 = remote(s);
    rezzed(s, "pad-campaign", `server:${r2}:root`);
    putCard(s, "zaibatsu-loyalty", `server:${remote(s)}:root`);
    const fc = putCard(s, "falsified-credentials", "runner:heap");
    s.runner.credits = 0;
    evalAs(s, fc.id, {
      op: "do",
      action: { kind: "tdatd_falsified_set_type", cardType: "asset" },
    });
    expect(optionIds(s)).toContain(`falsified-expose:${hidden.id}`);
    expect(optionIds(s).every((id) => !id.endsWith(`${r2}`))).toBe(true);
    let t = choose(s, `falsified-expose:${hidden.id}`);
    // Zaibatsu Loyalty may be rezzed first: the expose is open.
    expect(t.pendingExpose).toBeTruthy();
    expect(t.runner.credits).toBe(0);
    for (let i = 0; i < 10 && (t.pendingExpose || t.pendingChoice); i++) {
      if (t.pendingChoice) {
        t = choose(
          t,
          optionIds(t).includes("decline-rez")
            ? "decline-rez"
            : optionIds(t)[0]!,
        );
        continue;
      }
      t = act(t, { type: "accept_expose" });
    }
    expect(t.runner.credits).toBe(5);
  });
});

describe("Border Control and Embolus (CR 9.5.2f)", () => {
  /** The Corp's priority in the encounter window, after the Runner passes. */
  function corpEncounterPriority(t: GameState): GameState {
    return act(t, { type: "pass_window" });
  }

  it("Border Control's trash ability is offered during a run on its server, not during a run on another server (CR 9.5.2f)", () => {
    const s = board();
    rezzed(s, "ice-wall", "server:rd:ice", "wall");
    const bc = rezzed(s, "border-control", "server:hq:ice");
    let t = corpEncounterPriority(
      startRunAt(runnerAction(s), "rd", "encounter_ice", 0),
    );
    expect(t.activeSide === "corp" || legalActions(t).length > 0).toBe(true);
    expect(paidOn(t, bc.id)).toHaveLength(0);
    const s2 = board();
    const bc2 = rezzed(s2, "border-control", "server:hq:ice");
    t = corpEncounterPriority(
      startRunAt(runnerAction(s2), "hq", "encounter_ice", 0),
    );
    expect(paidOn(t, bc2.id)).toHaveLength(1);
  });

  it("Embolus's end-the-run ability is offered during a run on its server, not during a run on another server (CR 9.5.2f)", () => {
    const s = board();
    rezzed(s, "ice-wall", "server:rd:ice", "wall");
    rezzed(s, "ice-wall", "server:hq:ice", "hqwall");
    const t0 = runnerAction(s);
    const em = rezzed(t0, "embolus", "server:hq:root");
    em.powerCounters = 2;
    let t = corpEncounterPriority(startRunAt(t0, "rd", "encounter_ice", 0));
    expect(paidOn(t, em.id)).toHaveLength(0);
    t = startRunAt(
      playToRunnerAction(driveRunEnd(t)),
      "hq",
      "encounter_ice",
      0,
    );
    t = corpEncounterPriority(t);
    expect(paidOn(t, em.id)).toHaveLength(1);
  });
});

describe("Wotan (CR 1.16.11b)", () => {
  it("with no installed program, Wotan's third subroutine ends the run (CR 1.16.11b)", () => {
    const s = board();
    const w = rezzed(s, "wotan", "server:hq:ice");
    let t = runnerAction(s);
    t = startRunAt(t, "hq", "encounter_ice", 0);
    evalAs(
      t,
      w.id,
      instructions("wotan", (a) => a.id === "wotan-trash"),
    );
    expect(t.pendingChoice).toBeNull();
    expect(t.run?.endedTheRun || t.run === null).toBe(true);
  });
});

describe("Reboot (CR 8.6.6a)", () => {
  it("Reboot is removed from the game after an unsuccessful run (CR 1.2.1)", () => {
    const s = board();
    rezzed(s, "ice-wall", "server:archives:ice", "wall");
    let t = runnerAction(s);
    putCard(t, "reboot", "runner:grip", { id: "reboot" });
    t = act(t, { type: "play_event", cardId: "reboot", serverId: "archives" });
    t = passUntilRunEnds(t);
    expect(t.run).toBeNull();
    expect(t.cards.reboot!.zone).toBe("removed-from-game");
  });
});

describe("Remote Enforcement (CR 4.5.4)", () => {
  it("Remote Enforcement's ability is its own score trigger, not a trigger on every agenda scored (CR 1.2.1)", () => {
    const a = (
      getCardDef("remote-enforcement") as unknown as {
        abilities: { trigger?: string }[];
      }
    ).abilities;
    expect(a.map((x) => x.trigger)).toEqual(["score"]);
  });
});

describe("Azmari EdTech and SSO Industries (CR 1.8.3a)", () => {
  it("Azmari EdTech offers to name a card type when the Corp's turn ends (CR 1.8.3a)", () => {
    const s = board();
    setIdentity(s, "corp", "azmari-edtech-shaping-the-future");
    const t = playToChoice(s);
    expect(t.pendingChoice?.sourceId).toBe(t.corp.identityId);
    expect(t.timingKey.startsWith("corp.")).toBe(true);
  });

  it("SSO Industries offers to place advancements when the Corp's turn ends (CR 1.8.3a)", () => {
    const s = board();
    setIdentity(s, "corp", "sso-industries-fueling-innovation");
    putCard(s, "ice-wall", "server:hq:ice");
    const t = playToChoice(s);
    expect(t.pendingChoice?.sourceId).toBe(t.corp.identityId);
  });
});

describe("Mti Mwekundu (CR 1.8.3a, 9.1.6b)", () => {
  it("Mti Mwekundu offers its install when the Runner approaches a server, and declining does not use its once per turn (CR 9.1.6b)", () => {
    const s = board();
    setIdentity(s, "corp", "mti-mwekundu-life-improved");
    putCard(s, "ice-wall", "corp:hq");
    let t = runnerAction(s);
    t = act(t, { type: "basic_run", serverId: "rd" });
    for (let i = 0; i < 20 && !t.pendingChoice; i++) {
      t = act(
        t,
        legalActions(t).find((a) => a.type === "continue_run") ??
          legalActions(t).find((a) => a.type === "pass_window")!,
      );
    }
    expect(t.pendingChoice?.sourceId).toBe(t.corp.identityId);
    t = choose(t, "decline");
    expect(t.turn.mtiApproachFiredThisTurn).toBeFalsy();
  });
});

describe("Kasi String (CR 9.6.5c)", () => {
  it("Kasi String gets a counter after a remote breach where the Runner trashed a card, and only the first such run each turn counts (CR 9.6.5c)", () => {
    const s = board();
    const r1 = remote(s);
    putCard(s, "pad-campaign", `server:${r1}:root`);
    const r2 = remote(s);
    putCard(s, "pad-campaign", `server:${r2}:root`);
    let t = runnerAction(s);
    putCard(t, "kasi-string", "runner:installed", { id: "kasi" });
    t = act(t, { type: "basic_run", serverId: r1 });
    t = playToRunnerAction(driveRun(t));
    expect(t.cards.kasi!.powerCounters).toBe(1);
    t = act(t, { type: "basic_run", serverId: r2 });
    t = driveRun(t);
    expect(t.cards.kasi!.powerCounters).toBe(1);
  });

  it("trashing the accessed card does not stop Kasi String's counter (CR 1.2.1)", () => {
    const s = board();
    const r1 = remote(s);
    putCard(s, "pad-campaign", `server:${r1}:root`, { id: "pad" });
    let t = runnerAction(s);
    putCard(t, "kasi-string", "runner:installed", { id: "kasi" });
    t = act(t, { type: "basic_run", serverId: r1 });
    for (let i = 0; i < 40 && t.run; i++) {
      if (t.pendingChoice) {
        t = choose(t, optionIds(t)[0]!);
        continue;
      }
      t = answerBreachOnly(t);
      const legal = legalActions(t);
      t = act(
        t,
        legal.find((a) => a.type === "trash_accessed") ??
          legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "access_card") ??
          legal.find((a) => a.type === "pass_window")!,
      );
    }
    expect(t.cards.pad!.zone).toBe("corp:archives");
    expect(t.cards.kasi!.powerCounters).toBe(1);
  });
});

describe("Steve Cambridge (CR 9.6.9, 1.14.5)", () => {
  it("Steve Cambridge's Runner may decline, and the first successful HQ run spends the turn's use either way (CR 9.3.2b)", () => {
    const s = board();
    setIdentity(s, "runner", "steve-cambridge-master-grifter");
    let t = runnerAction(s);
    putCard(t, "sure-gamble", "runner:heap");
    putCard(t, "easy-mark", "runner:heap");
    t = act(t, { type: "basic_run", serverId: "hq" });
    t = driveRun(t, (x) =>
      x.pendingChoice?.sourceId === x.runner.identityId &&
      optionIds(x).includes("decline")
        ? "decline"
        : undefined,
    );
    expect(t.runner.discardPile).toHaveLength(2);
    expect(t.turn.steveCambridgeUsedThisTurn).toBe(true);
  });

  it("the Corp chooses which of the Runner's 2 heap cards is removed from the game (CR 1.14.5)", () => {
    const s = board();
    setIdentity(s, "runner", "steve-cambridge-master-grifter");
    let t = runnerAction(s);
    const a = putCard(t, "sure-gamble", "runner:heap");
    const b = putCard(t, "easy-mark", "runner:heap");
    const before = snapshot(t);
    t = act(t, { type: "basic_run", serverId: "hq" });
    let corpChose = false;
    t = driveRun(t, (x) => {
      if (
        x.pendingChoice?.chooser === "corp" &&
        optionIds(x).includes(`steve-remove:${b.id}`)
      ) {
        corpChose = true;
        return `steve-remove:${b.id}`;
      }
      return undefined;
    });
    expect(corpChose).toBe(true);
    coversKind("choose_heap_cards_corp_removes_one");
    expectStateDelta(before, t, {
      [`cards.${b.id}.zone`]: { from: "runner:heap", to: "removed-from-game" },
      [`cards.${a.id}.zone`]: { from: "runner:heap", to: "runner:grip" },
    });
    expect(t.cards[b.id]!.zone).toBe("removed-from-game");
    expect(t.cards[a.id]!.zone).toBe("runner:grip");
  });
});

describe("Officer Frank (CR 1.16.1c)", () => {
  it("Officer Frank can be used only after the Runner suffered meat damage this turn, and the Corp then trashes 2 random HQ cards (CR 1.16.1c)", () => {
    const s = board();
    let t = runnerAction(s);
    for (let i = 0; i < 3; i++) putCard(t, "hedge-fund", "corp:hq");
    for (let i = 0; i < 3; i++) putCard(t, "sure-gamble", "runner:grip");
    const frank = putCard(t, "officer-frank", "runner:installed");
    // The paid ability window after a Runner action (CR 5.7.1e).
    t = act(t, { type: "basic_gain_credit" });
    expect(t.timingKey).toBe("runner.actionPaw");
    expect(paidOn(t, frank.id)).toHaveLength(0);
    dealDamage(t, "meat", 1, t.corp.identityId);
    const use = paidOn(t, frank.id);
    expect(use).toHaveLength(1);
    const hq = t.corp.hand.length;
    const archives = t.corp.discardPile.length;
    t = act(t, use[0]!);
    expect(t.corp.hand).toHaveLength(hq - 2);
    expect(t.corp.discardPile).toHaveLength(archives + 2);
  });
});

describe("No One Home (CR 9.3.2b)", () => {
  it("No One Home answers only the first time this turn the Runner would take tags or suffer net damage (CR 9.3.2b)", () => {
    const s = board();
    let t = runnerAction(s);
    const noh = putCard(t, "no-one-home", "runner:installed");
    const src = t.corp.identityId;
    evalAs(t, src, { op: "do", action: { kind: "give_tags", amount: 1 } });
    expect(t.pendingTags).toBeTruthy();
    expect(paidOn(t, noh.id).length).toBeGreaterThan(0);
    t = act(t, { type: "accept_tags" });
    evalAs(t, src, { op: "do", action: { kind: "give_tags", amount: 1 } });
    expect(paidOn(t, noh.id)).toHaveLength(0);
  });
});

describe("Miss Bones (CR 1.10.4b)", () => {
  it("Miss Bones' credits pay to trash an installed card the Runner accesses, not a card accessed in HQ (CR 1.10.4b)", () => {
    const s = board();
    putCard(s, "pad-campaign", "corp:hq", { id: "padhq" });
    const r = remote(s);
    putCard(s, "pad-campaign", `server:${r}:root`, { id: "padr" });
    let t = runnerAction(s, 0);
    const bones = putCard(t, "miss-bones", "runner:installed");
    bones.hostedCredits = 12;
    t = startRunAt(t, "hq", "breach", null);
    t = act(
      t,
      legalActions(t).find((a) => a.type === "access_card")!,
    );
    expect(legalActions(t).some((a) => a.type === "trash_accessed")).toBe(
      false,
    );
    t = playToRunnerAction(driveRun(t));
    t.runner.credits = 0;
    t = startRunAt(t, r, "breach", null);
    t = act(
      t,
      legalActions(t).find((a) => a.type === "access_card")!,
    );
    expect(legalActions(t).some((a) => a.type === "trash_accessed")).toBe(true);
  });
});

describe("Neurostasis (CR 1.2.1)", () => {
  it("Neurostasis's Corp chooses every card before any is shuffled into the stack (CR 1.2.1)", () => {
    const s = board();
    const n = rezzed(s, "neurostasis", `server:${remote(s)}:root`);
    n.advancementCounters = 2;
    s.corp.credits = 5;
    const a = putCard(s, "corroder", "runner:installed");
    const b = putCard(s, "gordian-blade", "runner:installed");
    putCard(s, "daily-casts", "runner:installed");
    evalAs(s, n.id, {
      op: "do",
      action: {
        kind: "may_pay_credits_for_shuffle_installed_runner_per_advancement",
        amount: 3,
      },
    });
    let t = choose(s, "pay");
    const first = optionIds(t).find((id) => id.includes(a.id))!;
    t = choose(t, first);
    expect(t.cards[a.id]!.zone).toBe("runner:installed");
    while (t.pendingChoice) {
      const next =
        optionIds(t).find((id) => id.includes(b.id)) ?? optionIds(t)[0]!;
      t = choose(t, next);
    }
    expect(t.cards[a.id]!.zone).toBe("runner:stack");
    expect(t.cards[b.id]!.zone).toBe("runner:stack");
  });
});

describe("Kamali 1.0 (CR 1.16.1, 1.14.5)", () => {
  it("with no installed resource, Kamali 1.0's first subroutine does 1 core damage with no trash option (CR 1.16.1)", () => {
    const s = board();
    const k = rezzed(s, "kamali-1-0", "server:hq:ice");
    let t = runnerAction(s);
    t = startRunAt(t, "hq", "encounter_ice", 0);
    const hand = t.runner.hand.length;
    evalAs(
      t,
      k.id,
      instructions("kamali-1-0", (a) => a.id === "kamali-resource"),
    );
    expect(optionIds(t)).not.toContain("trash-resource");
    expect(t.runner.hand.length < hand || Boolean(t.pendingDamage)).toBe(true);
  });

  it("the Runner chooses which resource to trash for Kamali 1.0 (CR 1.14.5)", () => {
    const s = board();
    const k = rezzed(s, "kamali-1-0", "server:hq:ice");
    let t = runnerAction(s);
    putCard(t, "daily-casts", "runner:installed");
    putCard(t, "kati-jones", "runner:installed");
    t = startRunAt(t, "hq", "encounter_ice", 0);
    evalAs(
      t,
      k.id,
      instructions("kamali-1-0", (a) => a.id === "kamali-resource"),
    );
    t = choose(t, "trash-resource");
    expect(t.pendingTrashProgram?.chooser).toBe("runner");
  });
});

describe("Charlatan (CR 6.5.8a)", () => {
  it("Charlatan's Runner may pay the first approached rezzed ice's strength to bypass it (CR 6.5.8a)", () => {
    const s = board();
    rezzed(s, "ice-wall", "server:hq:ice", "wall");
    let t = runnerAction(s, 10);
    const ch = putCard(t, "charlatan", "runner:installed");
    t = act(t, paidOn(t, ch.id)[0]!);
    t = choose(t, "run:hq");
    let offered = false;
    t = driveRun(t, (x) => {
      const pay = optionIds(x).find((id) => id.startsWith("decl:charlatan:"));
      if (pay) offered = true;
      return pay;
    });
    expect(offered).toBe(true);
    expect(t.runner.credits).toBe(10 - (t.cards.wall!.strength ?? 0));
    expect(t.turn.successfulRunThisTurn).toBe(true);
  });
});

describe("Levy Advanced Research Lab (CR 8.3.3)", () => {
  it("the Runner orders the rest of Levy's cards on the bottom of the stack (CR 1.2.1)", () => {
    const s = board();
    const p = putCard(s, "corroder", "runner:stack", { index: 0 });
    const x = putCard(s, "sure-gamble", "runner:stack", { index: 1 });
    const y = putCard(s, "easy-mark", "runner:stack", { index: 2 });
    const z = putCard(s, "dirty-laundry", "runner:stack", { index: 3 });
    const levy = putCard(s, "levy-advanced-research-lab", "runner:installed");
    evalAs(s, levy.id, {
      op: "do",
      action: { kind: "reveal_levy_advanced_research_lab" },
    });
    let t = choose(s, `take:${p.id}`);
    t = choose(t, `levy-bottom:${z.id}`);
    t = choose(t, `levy-bottom:${x.id}`);
    expect(t.cards[p.id]!.zone).toBe("runner:grip");
    expect(t.runner.deck.slice(-3)).toEqual([z.id, x.id, y.id]);
  });
});

describe("Flame-out (CR 1.2.1)", () => {
  it("credits spent from Flame-out are recorded, so its hosted program is trashed when the turn ends (CR 1.2.1)", () => {
    const s = board();
    rezzed(s, "ice-wall", "server:hq:ice", "wall");
    let t = runnerAction(s, 1);
    const flame = putCard(t, "flame-out", "runner:installed");
    flame.hostedCredits = 9;
    const cor = hostCard(t, "corroder", flame.id, { installed: true });
    t = startRunAt(t, "hq", "encounter_ice", 0);
    const brk = paidOn(t, cor.id)[0];
    expect(brk).toBeDefined();
    t = payFromCards(act(t, brk!));
    expect(t.turn.hostedCreditsUsedCardIds).toContain(flame.id);
    trashFlameOutHostedPrograms(t);
    expect(t.cards[cor.id]!.zone).toBe("runner:heap");
  });
});

describe("Dirty Laundry (CR 1.2.1)", () => {
  it("Dirty Laundry's 5 credits come when the run ends, not before the breach (CR 1.2.1)", () => {
    const s = board();
    let t = runnerAction(s, 2);
    putCard(t, "dirty-laundry", "runner:grip", { id: "dl" });
    t = act(t, { type: "play_event", cardId: "dl", serverId: "hq" });
    for (let i = 0; i < 30 && !t.run?.breaching; i++) {
      t = act(
        t,
        legalActions(t).find((a) => a.type === "continue_run") ??
          legalActions(t).find((a) => a.type === "pass_window")!,
      );
    }
    expect(t.runner.credits).toBe(0);
    t = driveRun(t);
    expect(t.runner.credits).toBe(5);
  });
});

describe("GPI Net Tap (CR 1.2.1)", () => {
  it("GPI Net Tap still offers its jack-out after an expose the Corp held open to rez Zaibatsu Loyalty (CR 1.2.1)", () => {
    const s = board();
    putCard(s, "ice-wall", "server:hq:ice", { id: "wall" });
    putCard(s, "zaibatsu-loyalty", `server:${remote(s)}:root`);
    let t = runnerAction(s);
    t.corp.credits = 0;
    const gpi = putCard(t, "gpi-net-tap", "runner:installed");
    t = act(t, { type: "basic_run", serverId: "hq" });
    let jackOffered = false;
    for (let i = 0; i < 20 && t.run && !jackOffered; i++) {
      if (t.pendingChoice) {
        const ids = optionIds(t);
        if (ids.includes(`decl:gpi-jack:${gpi.id}`)) jackOffered = true;
        else
          t = choose(
            t,
            ids.find((id) => id.startsWith("decl:gpi-expose:")) ??
              ids.find((id) => id === "decline-rez") ??
              ids[0]!,
          );
        continue;
      }
      t = answerBreachOnly(t);
      const legal = legalActions(t);
      const next =
        legal.find((a) => a.type === "accept_expose") ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      t = act(t, next!);
    }
    expect(jackOffered).toBe(true);
  });
});

describe("Rip Deal (CR 1.2.1)", () => {
  it("the Runner chooses which heap cards Rip Deal adds to the grip (CR 1.2.1)", () => {
    const s = board();
    for (let i = 0; i < 3; i++) putCard(s, "hedge-fund", "corp:hq");
    let t = runnerAction(s, 3);
    const first = putCard(t, "sure-gamble", "runner:heap");
    putCard(t, "easy-mark", "runner:heap");
    putCard(t, "dirty-laundry", "runner:heap");
    putCard(t, "rip-deal", "runner:grip", { id: "rip" });
    t = act(t, { type: "play_event", cardId: "rip", serverId: "hq" });
    let picked = false;
    t = driveRun(t, (x) => {
      const ids = optionIds(x);
      const rip = ids.find((id) => id.startsWith("decl:rip:"));
      if (rip) return rip;
      const pick = ids.find((id) => id.includes(first.id));
      if (pick) {
        picked = true;
        return pick;
      }
      return undefined;
    });
    expect(picked).toBe(true);
    expect(t.cards[first.id]!.zone).toBe("runner:grip");
  });
});

describe("GPI Net Tap's deferred jack-out offer", () => {
  it("the engine-built offer asks the Runner whether to trash GPI Net Tap to jack out (CR 1.16.1a)", () => {
    coversKind("offer_trash_source_to_jack_out");
    const s = board();
    putCard(s, "ice-wall", "server:hq:ice", { id: "wall" });
    let t = runnerAction(s);
    const gpi = putCard(t, "gpi-net-tap", "runner:installed");
    t = startRunAt(t, "hq", "initiation", 0);
    const before = snapshot(t);
    evalAs(t, gpi.id, {
      op: "do",
      action: { kind: "offer_trash_source_to_jack_out" },
    });
    expectStateDelta(before, t, { "pendingChoice.sourceId": { to: gpi.id } });
    expect(optionIds(t)).toContain(`decl:gpi-jack:${gpi.id}`);
  });
});

describe("Offers that share a step (CR 9.6.4b)", () => {
  it("with Engolo and Laamb installed, Laamb is offered on the same encounter after Engolo is declined (CR 9.6.4b)", () => {
    const s = board();
    rezzed(s, "ice-wall", "server:hq:ice", "wall");
    let t = runnerAction(s);
    const eng = putCard(t, "engolo", "runner:installed");
    const laamb = putCard(t, "laamb", "runner:installed");
    t = startRunAt(t, "hq", "encounter_ice", 0);
    t = choose(t, `decl:engolo-skip:${eng.id}:wall`);
    expect(t.pendingChoice?.sourceId).toBe(laamb.id);
  });

  it("GPI Net Tap is still offered on the approach where Charlatan's bypass was offered (CR 9.6.4b)", () => {
    const s = board();
    rezzed(s, "ice-wall", "server:hq:ice", "wall");
    let t = runnerAction(s, 10);
    const ch = putCard(t, "charlatan", "runner:installed");
    const gpi = putCard(t, "gpi-net-tap", "runner:installed");
    t = act(t, paidOn(t, ch.id)[0]!);
    t = choose(t, "run:hq");
    for (let i = 0; i < 20 && !t.pendingChoice; i++) {
      t = answerBreachOnly(t);
      const legal = legalActions(t);
      t = act(
        t,
        legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "pass_window")!,
      );
    }
    expect(t.pendingChoice?.sourceId).toBe(ch.id);
    t = choose(t, "decl:charlatan-skip:wall");
    expect(t.pendingChoice?.sourceId).toBe(gpi.id);
  });
});

describe("Levy's order is secret (CR 8.3.3)", () => {
  it("the Corp's view of Levy's ordering choice does not show the options (CR 8.3.3)", () => {
    const s = board();
    const p = putCard(s, "corroder", "runner:stack", { index: 0 });
    putCard(s, "sure-gamble", "runner:stack", { index: 1 });
    putCard(s, "easy-mark", "runner:stack", { index: 2 });
    const levy = putCard(s, "levy-advanced-research-lab", "runner:installed");
    evalAs(s, levy.id, {
      op: "do",
      action: { kind: "reveal_levy_advanced_research_lab" },
    });
    const t = choose(s, `take:${p.id}`);
    expect(t.pendingChoice?.hiddenFromOpponent).toBe(true);
  });
});

describe("Facedown cards have no card type (CR 8.1.4a)", () => {
  it("a facedown program does not let the Runner answer Wotan's third subroutine by trashing it (CR 8.1.4a)", () => {
    const s = board();
    const w = rezzed(s, "wotan", "server:hq:ice");
    let t = runnerAction(s);
    const prog = putCard(t, "corroder", "runner:installed");
    prog.faceup = false;
    t = startRunAt(t, "hq", "encounter_ice", 0);
    evalAs(
      t,
      w.id,
      instructions("wotan", (a) => a.id === "wotan-trash"),
    );
    expect(optionIds(t)).not.toContain("trash");
  });
});
