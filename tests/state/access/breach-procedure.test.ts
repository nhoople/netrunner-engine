/**
 * Area 8, slice 8b: the breach (CR 7.3, 7.4). `beginBreachAccess` owns the
 * breach's candidates, its limits and who chooses; each access goes through
 * 8a's `accessCard`. Each test drives a real run, names the rule it follows,
 * and failed on master before 8b unless it says it is a control.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  HQ_RANDOM_CANDIDATE,
  legalActions,
} from "../../../src/index.js";
import type { Action } from "../../../src/state/types/actions.js";
import type { GameState } from "../../../src/state/types/game.js";
import type { ServerId } from "../../../src/index.js";
import { setIdentity } from "../../rulings/rulings-helpers.js";
import { getPublicView } from "../../../src/api/library.js";
import { answerBreachOnly } from "../../../src/demo/passIdle.js";
import { trashCard } from "../../../src/state/hostingAndTrash/trash.js";
import { moveCard } from "../../../src/state/zones.js";
import { shuffleInPlace } from "../../../src/state/rng.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { fx } from "../../../src/effects/ir/fx.js";
import {
  accessFromHq,
  installCorpOnHost,
  newRemote,
  playToRunnerAction,
  putCard,
} from "../../helpers/setup.js";
import { installOnHost } from "../../../src/state/hostingAndTrash/host.js";
import { clearBreachAccesses } from "../../../src/state/access/access.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function must(state: GameState, action: Action): GameState {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/** The Runner's first action of a turn, with 10 credits each and empty centrals. */
function runnerTurn(): GameState {
  const start = structuredClone(createInitialState());
  const s = playToRunnerAction(start);
  s.corp.credits = 10;
  s.runner.credits = 10;
  for (const server of ["hq", "rd", "archives"] as const) {
    for (const id of [...s.servers[server].ice]) {
      trashCard(s, id, { by: "corp" });
    }
  }
  for (const id of [...s.corp.hand]) moveCard(s, id, "corp:archives");
  for (const id of [...s.corp.deck]) moveCard(s, id, "corp:archives");
  for (const id of [...s.corp.discardPile]) {
    moveCard(s, id, "removed-from-game");
  }
  return s;
}

/** Cards on top of R&D, top first. */
function stackRd(s: GameState, defIds: string[]): string[] {
  return defIds.map(
    (defId, index) => putCard(s, defId, "corp:rd", { index }).id,
  );
}

/**
 * Walk the run, passing every window and declining every choice, until
 * `stop` holds. Accesses only when `take` names a card to take.
 */
function walk(
  s: GameState,
  stop: (s: GameState) => boolean,
  take?: (s: GameState, ids: string[]) => string | undefined,
): GameState {
  for (let i = 0; i < 120; i++) {
    if (stop(s)) return s;
    if (!s.run && legalActions(s).some((a) => a.type === "basic_run")) {
      throw new Error("The run ended first");
    }
    s = answerBreachOnly(s);
    if (stop(s)) return s;
    if (s.pendingChoice) {
      const opts = s.pendingChoice.options;
      const no =
        opts.find((o) => /decline|^no$|:no$|pass|skip/i.test(o.id)) ?? opts[0]!;
      s = must(s, { type: "choose_option", optionId: no.id });
      continue;
    }
    const legal = legalActions(s);
    const ids = legal
      .filter((a) => a.type === "access_card")
      .map((a) => (a as { cardId: string }).cardId);
    const pick = ids.length > 0 ? (take?.(s, ids) ?? ids[0]) : undefined;
    const next =
      (pick
        ? legal.find((a) => a.type === "access_card" && a.cardId === pick)
        : undefined) ??
      legal.find((a) => a.type === "steal_agenda") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `Stuck at ${s.timingKey}: ${legal.map((a) => a.type).join(", ")}`,
      );
    }
    s = must(s, next);
  }
  throw new Error("The walk did not stop");
}

/** The cards accessed (`access_card` events would do; the run notes them). */
function accessedTitles(s: GameState): string[] {
  return (s.run?.accessedCardZones ?? []).map((n) => s.cards[n.cardId]!.title);
}

/** The cards accessed in `events`. */
function accessesIn(events: readonly { kind: string }[]): string[] {
  return events
    .filter((e) => e.kind === "access_card")
    .map((e) => (e as unknown as { card: string }).card);
}

/**
 * Play the run to its end, accessing every card offered and declining every
 * choice, adding each accessed card to `accessed`.
 */
function playOnFrom(s: GameState, accessed: string[]): GameState {
  return playOn(s, accessed);
}

function playOn(s: GameState, accessed: string[]): GameState {
  for (let i = 0; i < 120 && !atRunnerAction(s); i++) {
    s = answerBreachOnly(s);
    let action: Action | undefined;
    if (s.pendingChoice) {
      const opts = s.pendingChoice.options;
      const no =
        opts.find((o) => /decline|^no$|:no$|pass|skip/i.test(o.id)) ?? opts[0]!;
      action = { type: "choose_option", optionId: no.id };
    } else {
      const legal = legalActions(s);
      action =
        legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "steal_agenda") ??
        legal.find((a) => a.type === "finish_access") ??
        legal.find((a) => a.type === "finish_breach") ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
    }
    if (!action) {
      throw new Error(
        `Stuck at ${s.timingKey}: ${legalActions(s)
          .map((a) => a.type)
          .join(", ")}; accessing ${s.run?.accessingCardId}`,
      );
    }
    const r = applyAction(s, action);
    if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
    accessed.push(...accessesIn(r.events));
    s = r.state;
  }
  return s;
}

const atRunnerAction = (s: GameState) =>
  !s.run && legalActions(s).some((a) => a.type === "basic_run");

describe("cards entering the breached server mid-breach (CR 7.4.6a, 7.4.6b)", () => {
  it("a card installed in the root of the breached remote during the breach can be accessed (CR 7.4.6a, 10.3.1j; control)", () => {
    let s = runnerTurn();
    const server = newRemote(s);
    const pad = putCard(s, "pad-campaign", `server:${server}:root`);
    const extra = putCard(s, "hostile-takeover", "corp:hq");
    s = must(s, { type: "basic_run", serverId: server });
    s = walk(s, (x) => x.run?.accessingCardId === pad.id);
    // The Corp installs a card in the root while PAD Campaign is accessed.
    moveCard(s, extra.id, `server:${server}:root`);
    s = walk(
      s,
      (x) =>
        Boolean(
          x.pendingChoice?.options.some((o) =>
            /candidate|declare|yes/i.test(o.id),
          ),
        ) || legalActions(x).some((a) => a.type === "access_card"),
    );
    if (s.pendingChoice) {
      const yes = s.pendingChoice.options.find((o) => /yes/i.test(o.id))!;
      s = must(s, { type: "choose_option", optionId: yes.id });
    }
    expect(legalActions(s)).toContainEqual({
      type: "access_card",
      cardId: extra.id,
    });
  });

  it("a card entering HQ during a breach of HQ is drawn from with the rest (CR 7.4.6b; control)", () => {
    let s = runnerTurn();
    putCard(s, "hedge-fund", "corp:hq");
    const bonus = putCard(s, "hq-interface", "runner:installed");
    void bonus;
    const late = putCard(s, "hostile-takeover", "corp:rd");
    s = must(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => Boolean(x.run?.breached) && !x.run?.accessingCardId);
    moveCard(s, late.id, "corp:hq");
    const accessed: string[] = [];
    for (let i = 0; i < 2; i++) {
      const r = applyAction(s, {
        type: "access_card",
        cardId: HQ_RANDOM_CANDIDATE,
      });
      if (!r.ok) throw new Error(r.error);
      accessed.push(r.accessedCardId!);
      s = walk(r.state, (x) => !x.run?.accessingCardId || atRunnerAction(x));
    }
    expect(accessed).toContain(late.id);
  });
});

describe("Dedicated Neural Net: the Corp chooses the HQ card only on a psi win (CR 7.3.4b)", () => {
  /** A run on HQ with Dedicated Neural Net scored and two cards in HQ, to the psi game. */
  function dnnRun(): { s: GameState; cards: string[] } {
    let s = runnerTurn();
    const dnn = putCard(s, "dedicated-neural-net", "corp:score");
    dnn.faceup = true;
    const cards = [
      putCard(s, "hedge-fund", "corp:hq").id,
      putCard(s, "ice-wall", "corp:hq").id,
    ];
    s = must(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => Boolean(x.psi));
    return { s, cards };
  }

  function bid(s: GameState, corp: number, runner: number): GameState {
    s = must(s, { type: "psi_runner_bid", amount: runner });
    return must(s, { type: "psi_corp_bid", amount: corp });
  }

  const atHqChoice = (x: GameState) =>
    legalActions(x).some(
      (a) => a.type === "access_card" && a.cardId === HQ_RANDOM_CANDIDATE,
    );

  it("when the bids are equal the Runner's HQ card is drawn at random, with no Corp choice (control)", () => {
    let { s } = dnnRun();
    s = bid(s, 1, 1);
    s = walk(s, atHqChoice);
    expect(s.run!.corpChoosesHqAccess).toBeFalsy();
    const r = applyAction(s, {
      type: "access_card",
      cardId: HQ_RANDOM_CANDIDATE,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.accessedCardId).toBeDefined();
    expect(r.state.pendingChoice?.chooser).not.toBe("corp");
  });

  it("when the bids differ the Corp chooses which card the Runner accesses from HQ, treated as the Runner's choice", () => {
    const run = dnnRun();
    const cards = run.cards;
    let s = bid(run.s, 2, 0);
    s = walk(s, atHqChoice);
    s = must(s, { type: "access_card", cardId: HQ_RANDOM_CANDIDATE });
    expect(s.pendingChoice?.chooser).toBe("corp");
    const ids = s.pendingChoice!.options.map((o) => o.id);
    expect(ids).toEqual(cards.map((id) => `corp-hq-access:${id}`));
    // The Runner and a spectator see one hidden option, naming no HQ card
    // (CR 10.2.2a).
    for (const viewer of ["runner", "spectator"] as const) {
      const view = getPublicView(s, viewer);
      expect(
        view.pendingChoice?.options.map(({ id, label }) => ({ id, label })),
      ).toEqual([{ id: "hidden:0", label: "Hidden" }]);
      const text = JSON.stringify(view);
      for (const id of cards) {
        expect(text).not.toContain(id);
        expect(text).not.toContain(s.cards[id]!.title);
      }
    }
    const r = applyAction(s, {
      type: "choose_option",
      optionId: `corp-hq-access:${cards[1]}`,
    });
    if (!r.ok) throw new Error(r.error);
    expect(
      r.events.filter((e) => e.kind === "access_card").map((e) => e.card),
    ).toEqual([cards[1]]);
  });

  it("when the card the Corp chose has left HQ, the Corp chooses again; the engine does not pick for it", () => {
    const run = dnnRun();
    const third = putCard(run.s, "enigma", "corp:hq").id;
    let s = bid(run.s, 2, 0);
    s = walk(s, atHqChoice);
    // The Corp's pick is in, then the card leaves HQ before the access.
    const picked = evalEffect(
      { state: s, sourceId: s.corp.identityId },
      fx.do({ kind: "corp_choose_hq_access", cardId: run.cards[0]! }),
    );
    expect(picked.ok).toBe(true);
    moveCard(s, run.cards[0]!, "corp:archives");
    s = must(s, { type: "access_card", cardId: HQ_RANDOM_CANDIDATE });
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice!.options.map((o) => o.id)).toEqual(
      [run.cards[1], third].map((id) => `corp-hq-access:${id}`),
    );
  });
});

describe("an ability's breach during a run leaves the attacked server alone (CR 7.3.1)", () => {
  it("Hades Shard's breach of Archives during a run on a remote: the run then breaches the remote", () => {
    let s = runnerTurn();
    const server = newRemote(s);
    const pad = putCard(s, "pad-campaign", `server:${server}:root`);
    const hedge = putCard(s, "hedge-fund", "corp:archives");
    const shard = putCard(s, "hades-shard", "runner:installed");
    s = must(s, { type: "basic_run", serverId: server });
    const hades = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === shard.id,
    );
    expect(hades).toBeDefined();
    const accessed: string[] = [];
    const used = applyAction(s, hades!);
    if (!used.ok) throw new Error(used.error);
    accessed.push(...accessesIn(used.events));
    const end = playOn(used.state, accessed);
    expect(accessed).toEqual([hedge.id, pad.id]);
    // The run on the remote was successful: it was still the attacked server.
    expect(end.turn.successfulRunServersThisTurn).toContain(server);
  });
});

describe("a run's access bonus is for its own breach (CR 6.9.5b, 7.3.5b)", () => {
  it("Legwork's 2 additional cards are for the breach of HQ once the run is successful, not for Kitsune's breach of HQ during the encounter (CR 1.2.1, 6.9.5b)", () => {
    let s = runnerTurn();
    const kitsune = putCard(s, "kitsune", "server:hq:ice");
    kitsune.rezzed = true;
    kitsune.faceup = true;
    const hq = [
      putCard(s, "hedge-fund", "corp:hq").id,
      putCard(s, "hedge-fund", "corp:hq").id,
      putCard(s, "hedge-fund", "corp:hq").id,
      putCard(s, "hedge-fund", "corp:hq").id,
    ];
    const legwork = putCard(s, "legwork", "runner:grip");
    s = must(s, { type: "play_event", cardId: legwork.id, serverId: "hq" });
    s = walk(s, (x) => x.pendingChoice?.sourceId === kitsune.id);
    const chose = applyAction(s, {
      type: "choose_option",
      optionId: `kitsune:${hq[0]}`,
    });
    if (!chose.ok) throw new Error(chose.error);
    // The accesses before the run is successful are Kitsune's breach's;
    // those after, the run's own breach of HQ.
    const before: string[] = [];
    const after: string[] = [];
    let successful = false;
    const note = (events: readonly { kind: string }[]) => {
      for (const e of events) {
        if (e.kind === "declare_run_successful") successful = true;
        if (e.kind === "access_card") {
          (successful ? after : before).push(
            (e as unknown as { card: string }).card,
          );
        }
      }
    };
    note(chose.events);
    let x = chose.state;
    for (let i = 0; i < 120 && !atRunnerAction(x); i++) {
      const legal = legalActions(x);
      const action: Action | undefined = x.pendingChoice
        ? { type: "choose_option", optionId: x.pendingChoice.options[0]!.id }
        : (legal.find((a) => a.type === "access_card") ??
          legal.find((a) => a.type === "finish_access") ??
          legal.find((a) => a.type === "finish_breach") ??
          legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "pass_window"));
      if (!action) throw new Error(`Stuck at ${x.timingKey}`);
      const r = applyAction(x, action);
      if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
      note(r.events);
      x = r.state;
    }
    // Kitsune's breach: the chosen card only (CR 7.3.4a). The run's breach
    // of HQ once successful: 1 card and Legwork's 2.
    expect(before).toEqual([hq[0]]);
    expect(after).toHaveLength(3);
  });

  it("The Maker's Eye's 2 additional cards when the Runner breaches R&D do not apply to Kitsune's breach of HQ during that run", () => {
    let s = runnerTurn();
    const kitsune = putCard(s, "kitsune", "server:rd:ice");
    kitsune.rezzed = true;
    kitsune.faceup = true;
    const hq = [
      putCard(s, "hedge-fund", "corp:hq").id,
      putCard(s, "hedge-fund", "corp:hq").id,
      putCard(s, "hedge-fund", "corp:hq").id,
    ];
    const rd = stackRd(s, ["ice-wall", "ice-wall", "ice-wall", "ice-wall"]);
    const eye = putCard(s, "the-makers-eye", "runner:grip");
    s = must(s, { type: "play_event", cardId: eye.id, serverId: "rd" });
    s = walk(s, (x) => x.pendingChoice?.sourceId === kitsune.id);
    const accessed: string[] = [];
    const chose = applyAction(s, {
      type: "choose_option",
      optionId: `kitsune:${hq[0]}`,
    });
    if (!chose.ok) throw new Error(chose.error);
    accessed.push(...accessesIn(chose.events));
    playOn(chose.state, accessed);
    // Kitsune's breach of HQ: the chosen card only (CR 7.3.4a).
    expect(accessed.filter((id) => hq.includes(id))).toEqual([hq[0]]);
    // The run's breach of R&D: the top card and 2 more (The Maker's Eye).
    expect(accessed.filter((id) => rd.includes(id))).toEqual(rd.slice(0, 3));
  });
});

describe("Freedom Khumalo's trash is a mid-access ability (CR 7.1.5, 7.1.5d)", () => {
  /** Run on a remote holding an unrezzed PAD Campaign, to its mid-access. */
  function atPad(withNat: boolean): { s: GameState; pad: string } {
    let s = runnerTurn();
    setIdentity(s, "runner", "freedom-khumalo-crypto-anarchist");
    s.cards[s.runner.identityId]!.virusCounters = 2;
    if (withNat) putCard(s, "neutralize-all-threats", "runner:installed");
    const server = newRemote(s);
    const pad = putCard(s, "pad-campaign", `server:${server}:root`).id;
    s = must(s, { type: "basic_run", serverId: server });
    s = walk(s, (x) => x.timingKey === "access.midAccess");
    return { s, pad };
  }
  const freedom = (s: GameState, pad: string): Action => ({
    type: "access_trash_with_virus",
    cardId: pad,
    sourceId: s.runner.identityId,
  });

  it("at mid-access the Runner may spend 2 virus counters (PAD Campaign's rez cost) to trash it, beside the basic trash", () => {
    const { s, pad } = atPad(false);
    expect(s.pendingChoice).toBeNull();
    const legal = legalActions(s);
    expect(legal).toContainEqual(freedom(s, pad));
    expect(legal).toContainEqual({ type: "trash_accessed", cardId: pad });
    const after = must(s, freedom(s, pad));
    expect(after.cards[pad]!.zone).toBe("corp:archives");
    expect(after.runner.credits).toBe(10);
  });

  it("when Neutralize All Threats says the card must go by paying its trash cost, Freedom Khumalo is not offered: the basic trash is forced", () => {
    let s = runnerTurn();
    setIdentity(s, "runner", "freedom-khumalo-crypto-anarchist");
    s.cards[s.runner.identityId]!.virusCounters = 2;
    putCard(s, "neutralize-all-threats", "runner:installed");
    const server = newRemote(s);
    const pad = putCard(s, "pad-campaign", `server:${server}:root`).id;
    s = must(s, { type: "basic_run", serverId: server });
    const offered: string[] = [];
    for (let i = 0; i < 60 && s.run; i++) {
      s = answerBreachOnly(s);
      const legal = legalActions(s);
      for (const a of legal) offered.push(JSON.stringify(a));
      for (const o of s.pendingChoice?.options ?? []) offered.push(o.id);
      const next = s.pendingChoice
        ? ({
            type: "choose_option",
            optionId: s.pendingChoice.options[0]!.id,
          } as Action)
        : (legal.find((a) => a.type === "access_card") ??
          legal.find((a) => a.type === "trash_accessed") ??
          legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "pass_window"));
      if (!next) break;
      s = must(s, next);
    }
    expect(offered.filter((o) => /khumalo|sourceId/i.test(o))).toEqual([]);
    expect(s.cards[pad]!.zone).toBe("corp:archives");
    // PAD Campaign's trash cost, 4, paid in credits; no counter spent.
    expect(s.runner.credits).toBe(6);
    expect(s.cards[s.runner.identityId]!.virusCounters).toBe(2);
  });
});

describe("Neutralize All Threats (CR 7.1.5d, 1.16.10a, 9.12.3e)", () => {
  /** Run on a new remote holding `defId`, to its mid-access, with NAT installed. */
  function natAccess(
    defId: string,
    rezzed: boolean,
  ): { s: GameState; id: string } {
    let s = runnerTurn();
    putCard(s, "neutralize-all-threats", "runner:installed");
    // Enough for Daniela Jorge Inácio's additional cost to trash her.
    while (s.runner.hand.length < 2) putCard(s, "diesel", "runner:grip");
    const server = newRemote(s);
    const card = putCard(s, defId, `server:${server}:root`);
    card.rezzed = rezzed;
    card.faceup = rezzed;
    s = must(s, { type: "basic_run", serverId: server });
    s = walk(s, (x) => x.timingKey === "access.midAccess");
    return { s, id: card.id };
  }

  it("reveals the card it applies to, to both players", () => {
    // The Runner can pay for PAD Campaign, so the trash is made at once: stop
    // at the reveal, not at a choice.
    let s = runnerTurn();
    putCard(s, "neutralize-all-threats", "runner:installed");
    const server = newRemote(s);
    putCard(s, "pad-campaign", `server:${server}:root`);
    s = must(s, { type: "basic_run", serverId: server });
    s = walk(s, (x) => (x.reveals?.length ?? 0) > 0);
    expect(s.reveals?.at(-1)).toMatchObject({
      revealedBy: "runner",
      sourceTitle: "Neutralize All Threats",
      cards: [{ title: "PAD Campaign" }],
    });
  });

  it("cannot force Daniela Jorge Inácio's additional cost to trash it: the Runner may pass", () => {
    const { s, id } = natAccess("daniela-jorge-inacio", true);
    const legal = legalActions(s);
    expect(legal).toContainEqual({ type: "trash_accessed", cardId: id });
    expect(legal).toContainEqual({ type: "finish_access" });
    const passed = must(s, { type: "finish_access" });
    expect(passed.cards[id]!.zone).not.toBe("corp:archives");
  });

  it("on Daniela Jorge Inácio the Runner still may not trash her another way, such as with Imp (CR 7.1.5d)", () => {
    const { s: start, id } = natAccess("daniela-jorge-inacio", true);
    const s = structuredClone(start);
    const imp = putCard(s, "imp", "runner:installed");
    imp.virusCounters = 2;
    const types = legalActions(s).map((a) => a.type);
    expect(types).toContain("trash_accessed");
    expect(types).toContain("finish_access");
    expect(types).not.toContain("access_trash_with_virus");
    expect(s.run?.accessingCardId).toBe(id);
  });
});

/** The Corp's first action of the game, with 10 credits each. */
function corpTurn(): GameState {
  let s = structuredClone(createInitialState());
  for (let i = 0; i < 40; i++) {
    const legal = legalActions(s);
    if (
      s.activeSide === "corp" &&
      legal.some((a) => a.type === "basic_gain_credit")
    ) {
      break;
    }
    const next =
      legal.find((a) => a.type === "keep_starting_hand") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`corpTurn: stuck at ${s.timingKey}`);
    s = must(s, next);
  }
  s.corp.credits = 10;
  s.runner.credits = 10;
  return s;
}

describe("a breach an ability makes during the run counts toward the run's accesses (CR 7.3.6)", () => {
  it("Amelia Earhart counts Hades Shard's Archives access with the R&D run's own 2", () => {
    let s = runnerTurn();
    putCard(s, "r-d-interface", "runner:installed");
    const amelia = putCard(s, "amelia-earhart", "runner:installed");
    stackRd(s, ["hedge-fund", "ice-wall", "enigma"]);
    putCard(s, "hedge-fund", "corp:archives");
    const shard = putCard(s, "hades-shard", "runner:installed");
    s = must(s, { type: "basic_run", serverId: "rd" });
    const hades = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === shard.id,
    );
    const accessed: string[] = [];
    const used = applyAction(s, hades!);
    if (!used.ok) throw new Error(used.error);
    accessed.push(...accessesIn(used.events));
    const end = playOn(used.state, accessed);
    expect(accessed).toHaveLength(3);
    expect(end.cards[amelia.id]!.powerCounters ?? 0).toBe(1);
  });
});

describe("Raymond Flint's breach is a normal breach of HQ (CR 7.3.4a, 7.3.5b)", () => {
  it("when the Corp takes bad publicity outside a run, the Runner breaches HQ and chooses the random card, not a card by name", () => {
    let s = corpTurn();
    putCard(s, "raymond-flint", "runner:installed");
    for (const id of [...s.corp.hand]) moveCard(s, id, "corp:archives");
    const hand = [
      putCard(s, "hedge-fund", "corp:hq").id,
      putCard(s, "ice-wall", "corp:hq").id,
    ];
    const server = newRemote(s);
    const agenda = putCard(s, "hostile-takeover", `server:${server}:root`);
    agenda.advancementCounters = 2;
    const scoreAt = (x: GameState) =>
      legalActions(x).find(
        (a) => a.type === "score_agenda" && a.cardId === agenda.id,
      );
    for (let i = 0; i < 6 && !scoreAt(s); i++) {
      s = must(
        s,
        legalActions(s).find((a) => a.type === "pass_window") ??
          legalActions(s).find((a) => a.type === "basic_gain_credit")!,
      );
    }
    const r = applyAction(s, scoreAt(s)!);
    if (!r.ok) throw new Error(r.error);
    s = r.state;
    for (let i = 0; i < 10 && !s.run; i++) {
      s = answerBreachOnly(s);
      if (s.run) break;
      if (!s.pendingChoice) break;
      s = must(s, {
        type: "choose_option",
        optionId: s.pendingChoice.options[0]!.id,
      });
    }
    expect(s.run?.attackedServerId).toBe("hq");
    const offered = legalActions(s)
      .filter((a) => a.type === "access_card")
      .map((a) => (a as { cardId: string }).cardId);
    expect(offered).toEqual([HQ_RANDOM_CANDIDATE]);
    for (const id of hand) expect(offered).not.toContain(id);
  });
});

/**
 * The Corp scores a Hostile Takeover from a new remote on its turn, with
 * the Runner's `rig` installed and HQ holding only `inHq`. Returns the state
 * after the score and every event recorded from then on, as the test plays
 * on with `play`.
 */
function scoreWith(
  rig: string[],
  inHq: string[],
): { s: GameState; events: { kind: string }[] } {
  let s = corpTurn();
  for (const id of rig) putCard(s, id, "runner:installed");
  for (const id of [...s.corp.hand]) moveCard(s, id, "corp:archives");
  for (const id of inHq) putCard(s, id, "corp:hq");
  const agenda = putCard(s, "hostile-takeover", `server:${newRemote(s)}:root`);
  agenda.advancementCounters = 2;
  const scoreAt = (x: GameState) =>
    legalActions(x).find(
      (a) => a.type === "score_agenda" && a.cardId === agenda.id,
    );
  for (let i = 0; i < 6 && !scoreAt(s); i++) {
    s = must(
      s,
      legalActions(s).find((a) => a.type === "pass_window") ??
        legalActions(s).find((a) => a.type === "basic_gain_credit")!,
    );
  }
  const r = applyAction(s, scoreAt(s)!);
  if (!r.ok) throw new Error(r.error);
  return { s: r.state, events: [...r.events] };
}

/**
 * Play on until the Corp may act again, answering each choice with the
 * option whose id starts with one of `answers` (else the first), accessing
 * each card the breach offers and passing every window.
 */
function playOnToCorp(
  s: GameState,
  events: { kind: string }[],
  answers: string[] = [],
): GameState {
  for (let i = 0; i < 80; i++) {
    const legal = legalActions(s);
    if (
      !s.run &&
      !s.pendingChoice &&
      legal.some((a) => a.type === "basic_gain_credit")
    ) {
      return s;
    }
    let action: Action | undefined;
    if (s.pendingChoice) {
      const ids = s.pendingChoice.options.map((o) => o.id);
      const id =
        ids.find((o) => answers.some((a) => o.startsWith(a))) ?? ids[0]!;
      action = { type: "choose_option", optionId: id };
    } else {
      action =
        legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "finish_access") ??
        legal.find((a) => a.type === "steal_agenda") ??
        legal.find((a) => a.type === "pass_window");
    }
    if (!action) {
      throw new Error(
        `stuck at ${s.timingKey}: ${legal.map((a) => a.type).join(", ")}`,
      );
    }
    const r = applyAction(s, action);
    if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
    events.push(...r.events);
    s = r.state;
  }
  throw new Error(`the Corp never acts again; at ${s.timingKey}`);
}

describe("Gang Sign's breach of HQ needs no run (CR 7.3.1, 7.3.8)", () => {
  it("when the Corp scores an agenda, the Runner breaches HQ then, with no run, and the Corp's turn goes on", () => {
    const { s: scored, events } = scoreWith(["gang-sign"], ["hedge-fund"]);
    const s = playOnToCorp(scored, events);
    expect(events.filter((e) => e.kind === "breach_server")).toEqual([
      { kind: "breach_server", server: "hq" },
    ]);
    expect(events).toContainEqual(
      expect.objectContaining({ kind: "access_card", from: "corp:hq" }),
    );
    expect(events.some((e) => e.kind === "end_run")).toBe(false);
    expect(s.activeSide).toBe("corp");
    expect(s.run).toBeNull();
  });

  it("with two Gang Signs, the Runner breaches HQ twice, one breach after the other", () => {
    const { s: scored, events } = scoreWith(
      ["gang-sign", "gang-sign"],
      ["hedge-fund", "hedge-fund"],
    );
    playOnToCorp(scored, events);
    expect(events.filter((e) => e.kind === "breach_server")).toEqual([
      { kind: "breach_server", server: "hq" },
      { kind: "breach_server", server: "hq" },
    ]);
  });

  it("Archangel accessed in that breach: the Corp pays 3, the Runner encounters it with no run in progress, and the breach then finishes (CR 6.1.4b, 9.2.2)", () => {
    const { s: scored, events } = scoreWith(["gang-sign"], ["archangel"]);
    const s = playOnToCorp(scored, events, ["accept"]);
    expect(events).toContainEqual(
      expect.objectContaining({ kind: "encounter_ice" }),
    );
    expect(events.some((e) => e.kind === "end_run")).toBe(false);
    expect(s.activeSide).toBe("corp");
    expect(s.run).toBeNull();
  });
});

describe("Seidr Laboratories' card on top of R&D mid-breach (CR 7.4.7a.ex2)", () => {
  it("after the Runner spends a click for Strongbox, the card Seidr adds to the top of R&D is the next candidate, and the card already accessed is skipped", () => {
    let s = runnerTurn();
    setIdentity(s, "corp", "seidr-laboratories-destiny-defined");
    const box = putCard(s, "strongbox", "server:rd:root");
    box.rezzed = true;
    box.faceup = true;
    putCard(s, "r-d-interface", "runner:installed");
    putCard(s, "r-d-interface", "runner:installed");
    putCard(s, "r-d-interface", "runner:installed");
    const [hedge, office, wall, enigma] = stackRd(s, [
      "hedge-fund",
      "offworld-office",
      "ice-wall",
      "enigma",
    ]);
    const pad = putCard(s, "pad-campaign", "corp:archives");
    s.runner.clicks = 3;
    s = must(s, { type: "basic_run", serverId: "rd" });
    const accessed: string[] = [];
    for (let i = 0; i < 120 && !atRunnerAction(s); i++) {
      s = answerBreachOnly(s);
      let action: Action | undefined;
      if (s.pendingChoice) {
        const ids = s.pendingChoice.options.map((o) => o.id);
        const want =
          ids.find((id) => id.includes(pad.id)) ??
          ids.find((id) => /pay|click|accept|yes|steal/i.test(id)) ??
          ids[0]!;
        action = { type: "choose_option", optionId: want };
      } else {
        const legal = legalActions(s);
        action =
          legal.find((a) => a.type === "access_card" && a.cardId !== box.id) ??
          legal.find((a) => a.type === "access_card") ??
          legal.find((a) => a.type === "steal_agenda") ??
          legal.find((a) => a.type === "finish_access") ??
          legal.find((a) => a.type === "finish_breach") ??
          legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "pass_window");
      }
      if (!action) throw new Error(`Stuck at ${s.timingKey}`);
      const r = applyAction(s, action);
      if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
      accessed.push(...accessesIn(r.events));
      s = r.state;
    }
    expect(accessed).toEqual([hedge, office, pad.id, wall, box.id]);
    expect(s.cards[pad.id]!.zone).toBe("corp:rd");
    void enigma;
  });
});

describe("rearranged R&D cards are new objects (CR 1.12.3, 7.4.7a)", () => {
  it("after R&D is shuffled mid-breach, a card the Runner already accessed there can be accessed again", () => {
    let s = runnerTurn();
    putCard(s, "r-d-interface", "runner:installed");
    putCard(s, "r-d-interface", "runner:installed");
    putCard(s, "r-d-interface", "runner:installed");
    const [first] = stackRd(s, ["hedge-fund", "ice-wall", "enigma"]);
    s = must(s, { type: "basic_run", serverId: "rd" });
    const accessed: string[] = [];
    s = walk(
      s,
      (x) =>
        Boolean(x.run?.accessedCardIds.includes(first!)) &&
        !x.run?.accessingCardId,
    );
    accessed.push(first!);
    // The Corp shuffles R&D (Jackson Howard, Spin Doctor): every card in it
    // is a new object, the one accessed included.
    shuffleInPlace(s, s.corp.deck);
    playOnFrom(s, accessed);
    expect(accessed.filter((id) => id === first)).toHaveLength(2);
    expect(accessed).toHaveLength(4);
  });
});

describe('SYNC BRE\'s "access 1 fewer card": one access comes off the total of the breach on every server (CR 7.3.5, 7.3.5b, 7.4.6)', () => {
  /** Run `server` on `s` and fire SYNC BRE's second subroutine. */
  function syncBreRun2(s: GameState, server: ServerId): GameState {
    const sync = putCard(s, "sync-bre", "corp:archives");
    moveCard(s, sync.id, "removed-from-game");
    s = must(s, { type: "basic_run", serverId: server });
    evalEffect(
      { state: s, sourceId: sync.id },
      fx.do({ kind: "breach_reduce_access_remainder_of_run", amount: 1 }),
    );
    return s;
  }

  /** A run on `server` where SYNC BRE's second subroutine has fired. */
  function syncBreRun(server: ServerId, interfaces: string[]): GameState {
    let s = runnerTurn();
    for (const defId of interfaces) putCard(s, defId, "runner:installed");
    const sync = putCard(s, "sync-bre", "corp:archives");
    s = must(s, { type: "basic_run", serverId: server });
    evalEffect(
      { state: s, sourceId: sync.id },
      fx.do({ kind: "breach_reduce_access_remainder_of_run", amount: 1 }),
    );
    return s;
  }

  it("on R&D with R&D Interface the Runner accesses 1 card, not 2", () => {
    const s = syncBreRun("rd", ["r-d-interface"]);
    stackRd(s, ["hedge-fund", "ice-wall", "enigma"]);
    const accessed: string[] = [];
    playOn(s, accessed);
    expect(accessed).toHaveLength(1);
  });

  it("on HQ with no additional access the Runner accesses no card", () => {
    const s = syncBreRun("hq", []);
    putCard(s, "hedge-fund", "corp:hq");
    putCard(s, "ice-wall", "corp:hq");
    const accessed: string[] = [];
    playOn(s, accessed);
    expect(accessed).toEqual([]);
  });

  it("on a remote with 3 cards in its root the Runner accesses 2 (CR 7.3.5b)", () => {
    let s = runnerTurn();
    const server = newRemote(s);
    for (let i = 0; i < 3; i++) {
      putCard(s, "pad-campaign", `server:${server}:root`);
    }
    s = syncBreRun2(s, server);
    const accessed: string[] = [];
    playOn(s, accessed);
    expect(accessed).toHaveLength(2);
  });

  it("on Archives with 3 cards the Runner accesses 2 (CR 7.3.5b)", () => {
    let s = runnerTurn();
    for (let i = 0; i < 3; i++) putCard(s, "hedge-fund", "corp:archives");
    s = syncBreRun2(s, "archives");
    const accessed: string[] = [];
    playOn(s, accessed);
    expect(accessed).toHaveLength(2);
  });

  it("on a remote, a card installed in its root during the breach still adds one access (CR 7.4.6a, 7.3.5b)", () => {
    let s = runnerTurn();
    const server = newRemote(s);
    const pad = putCard(s, "pad-campaign", `server:${server}:root`);
    putCard(s, "pad-campaign", `server:${server}:root`);
    const extra = putCard(s, "hostile-takeover", "corp:hq");
    s = syncBreRun2(s, server);
    s = walk(
      s,
      (x) => x.run?.accessingCardId === pad.id,
      (_x, ids) => ids.find((id) => id === pad.id),
    );
    moveCard(s, extra.id, `server:${server}:root`);
    const accessed = [pad.id];
    s = walk(s, (x) =>
      Boolean(
        x.pendingChoice?.options.some((o) => o.id.startsWith("root-access:")),
      ),
    );
    s = must(s, {
      type: "choose_option",
      optionId: `root-access:yes:${extra.id}`,
    });
    s = walk(s, (x) =>
      legalActions(x).some(
        (a) => a.type === "access_card" && a.cardId === extra.id,
      ),
    );
    const took = applyAction(s, { type: "access_card", cardId: extra.id });
    if (!took.ok) throw new Error(took.error);
    accessed.push(...accessesIn(took.events));
    playOn(took.state, accessed);
    // 2 candidates less 1, and 1 more for the card that entered: the other
    // PAD Campaign is not accessed.
    expect(accessed).toEqual([pad.id, extra.id]);
  });

  it("on HQ with HQ Interface the Runner accesses 1 card, not 2", () => {
    const s = syncBreRun("hq", ["hq-interface"]);
    putCard(s, "hedge-fund", "corp:hq");
    putCard(s, "ice-wall", "corp:hq");
    const accessed: string[] = [];
    playOn(s, accessed);
    expect(accessed).toHaveLength(1);
  });

  it("on HQ with a random access limit of 3 and 2 cards in HQ, the Runner accesses 1: the access comes off the cards there are, not the limit (CR 7.3.5)", () => {
    const s = syncBreRun("hq", ["hq-interface", "hq-interface"]);
    putCard(s, "hedge-fund", "corp:hq");
    putCard(s, "ice-wall", "corp:hq");
    const accessed: string[] = [];
    playOn(s, accessed);
    expect(accessed).toHaveLength(1);
  });

  it("on R&D with a random access limit of 3 and 2 cards in R&D, the Runner accesses 1 (CR 7.3.5)", () => {
    const s = syncBreRun("rd", ["r-d-interface", "r-d-interface"]);
    stackRd(s, ["hedge-fund", "ice-wall"]);
    const accessed: string[] = [];
    playOn(s, accessed);
    expect(accessed).toHaveLength(1);
  });

  it("on HQ, a card installed in its root during the breach still adds one access (CR 7.4.6a, 7.3.5b)", () => {
    let s = runnerTurn();
    const grid = putCard(s, "manta-grid", "server:hq:root");
    putCard(s, "manta-grid", "server:hq:root");
    putCard(s, "hedge-fund", "corp:hq");
    const extra = putCard(s, "manta-grid", "corp:hq");
    s = syncBreRun2(s, "hq");
    s = walk(
      s,
      (x) => x.run?.accessingCardId === grid.id,
      (_x, ids) => ids.find((id) => id === grid.id),
    );
    moveCard(s, extra.id, "server:hq:root");
    s = walk(s, (x) =>
      Boolean(
        x.pendingChoice?.options.some((o) => o.id.startsWith("root-access:")),
      ),
    );
    s = must(s, {
      type: "choose_option",
      optionId: `root-access:yes:${extra.id}`,
    });
    const accessed = [grid.id];
    playOn(s, accessed);
    // The HQ card and 2 upgrades less 1, and 1 more for the upgrade that
    // entered: 3 of the 4 cards.
    expect(accessed).toHaveLength(3);
  });

  it("with Rip Deal, the Runner adds 1 card from the heap for the HQ card and misses 1 of the 2 cards in HQ's root (CR 7.3.5)", () => {
    let s = runnerTurn();
    putCard(s, "manta-grid", "server:hq:root");
    putCard(s, "manta-grid", "server:hq:root");
    putCard(s, "hedge-fund", "corp:hq");
    const heap = putCard(s, "sure-gamble", "runner:heap");
    const deal = putCard(s, "rip-deal", "runner:grip");
    s.runner.credits = 10;
    s = must(s, { type: "play_event", cardId: deal.id, serverId: "hq" });
    const sync = putCard(s, "sync-bre", "corp:archives");
    moveCard(s, sync.id, "removed-from-game");
    evalEffect(
      { state: s, sourceId: sync.id },
      fx.do({ kind: "breach_reduce_access_remainder_of_run", amount: 1 }),
    );
    s = walk(s, (x) =>
      Boolean(
        x.pendingChoice?.options.some((o) => o.id.startsWith("decl:rip:")),
      ),
    );
    const add = s.pendingChoice!.options.find((o) =>
      o.id.startsWith("decl:rip:"),
    )!;
    expect(add.label).toBe("Add 1 from the heap to the grip");
    s = must(s, { type: "choose_option", optionId: add.id });
    expect(s.runner.hand).toContain(heap.id);
    const accessed: string[] = [];
    playOn(s, accessed);
    expect(accessed).toHaveLength(1);
  });
});

describe("Counter Surveillance accesses a fixed total, root cards included, without breaching (CR 7.1.10)", () => {
  /** Use Counter Surveillance on `server` with 2 tags, choosing to access `n`. */
  function counterSurveillance(
    s: GameState,
    server: ServerId,
    n: number,
  ): GameState {
    s.runner.tags = 2;
    const cs = putCard(s, "counter-surveillance", "runner:installed");
    const use = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === cs.id,
    );
    if (!use) throw new Error("Counter Surveillance is not usable");
    s = must(s, use);
    s = must(s, { type: "choose_option", optionId: `run:${server}` });
    s = walk(s, (x) =>
      Boolean(x.pendingChoice?.options.some((o) => o.id === `access:${n}`)),
    );
    return must(s, { type: "choose_option", optionId: `access:${n}` });
  }

  it("choosing 1 on a remote with 2 cards in its root accesses 1, and the run stays on that remote", () => {
    let s = runnerTurn();
    const server = newRemote(s);
    putCard(s, "pad-campaign", `server:${server}:root`);
    putCard(s, "pad-campaign", `server:${server}:root`);
    s = counterSurveillance(s, server, 1);
    expect(s.run?.attackedServerId).toBe(server);
    expect(s.run?.isPostRunBreach ?? false).toBe(false);
    // Its accesses follow the breach's procedure, but the remote is not
    // breached (CR 7.1.10).
    s = walk(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
    expect(s.run?.breached ?? false).toBe(false);
    const accessed: string[] = [];
    playOn(s, accessed);
    expect(accessed).toHaveLength(1);
  });

  it("choosing 2 on HQ with an upgrade in its root accesses 2 in all, the upgrade counting", () => {
    let s = runnerTurn();
    putCard(s, "hedge-fund", "corp:hq");
    putCard(s, "hedge-fund", "corp:hq");
    putCard(s, "hedge-fund", "corp:hq");
    const upgrade = putCard(s, "manta-grid", "server:hq:root");
    s = counterSurveillance(s, "hq", 2);
    const accessed: string[] = [];
    s = walk(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
    s = must(s, { type: "access_card", cardId: upgrade.id });
    accessed.push(upgrade.id);
    playOn(s, accessed);
    expect(accessed).toHaveLength(2);
  });

  it("after Kitsune's breach of HQ earlier in the run, its accesses are still no breach: Aumakua gets a counter for Kitsune's breach only", () => {
    let s = runnerTurn();
    const kitsune = putCard(s, "kitsune", "server:archives:ice");
    kitsune.rezzed = true;
    kitsune.faceup = true;
    const hq = [
      putCard(s, "hedge-fund", "corp:hq").id,
      putCard(s, "hedge-fund", "corp:hq").id,
    ];
    putCard(s, "hedge-fund", "corp:archives");
    const aumakua = putCard(s, "aumakua", "runner:installed");
    s.runner.tags = 2;
    const cs = putCard(s, "counter-surveillance", "runner:installed");
    s = must(
      s,
      legalActions(s).find(
        (a) => a.type === "use_paid_ability" && a.cardId === cs.id,
      )!,
    );
    s = must(s, { type: "choose_option", optionId: "run:archives" });
    s = walk(s, (x) => x.pendingChoice?.sourceId === kitsune.id);
    s = must(s, { type: "choose_option", optionId: `kitsune:${hq[0]}` });
    s = walk(s, (x) =>
      Boolean(x.pendingChoice?.options.some((o) => o.id === "access:1")),
    );
    expect(s.cards[aumakua.id]!.virusCounters ?? 0).toBe(1);
    s = must(s, { type: "choose_option", optionId: "access:1" });
    s = playOn(s, []);
    expect(s.cards[aumakua.id]!.virusCounters ?? 0).toBe(1);
  });

  it("on Archives the facedown cards turn faceup, as when breaching it, but no breach happens: Aumakua gets no counter", () => {
    let s = runnerTurn();
    const facedown = putCard(s, "hedge-fund", "corp:archives");
    facedown.faceup = false;
    putCard(s, "hedge-fund", "corp:archives");
    const aumakua = putCard(s, "aumakua", "runner:installed");
    s.runner.tags = 2;
    const cs = putCard(s, "counter-surveillance", "runner:installed");
    const events: { kind: string }[] = [];
    const step = (x: GameState, action: Action): GameState => {
      const r = applyAction(x, action);
      if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
      events.push(...r.events);
      return r.state;
    };
    s = step(
      s,
      legalActions(s).find(
        (a) => a.type === "use_paid_ability" && a.cardId === cs.id,
      )!,
    );
    s = step(s, { type: "choose_option", optionId: "run:archives" });
    s = walk(s, (x) =>
      Boolean(x.pendingChoice?.options.some((o) => o.id === "access:1")),
    );
    s = step(s, { type: "choose_option", optionId: "access:1" });
    s = walk(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
    // CR 7.1.10: the normal rules for breaching Archives, so CR 7.3.2.
    expect(s.cards[facedown.id]!.faceup).toBe(true);
    const accessed: string[] = [];
    s = playOn(s, accessed);
    expect(accessed).toHaveLength(1);
    // Not a breach: no "finish breaching" ability (CR 7.1.10).
    expect(events.some((e) => e.kind === "breach_server")).toBe(false);
    expect(s.cards[aumakua.id]!.virusCounters ?? 0).toBe(0);
  });
});

describe("Toshiyuki Sakai: the Runner can choose not to access the new card (CR 10.3.1j, 7.4.6a)", () => {
  /** Run on Sakai's remote; the Corp swaps him with Hostile Takeover from HQ. */
  function swapped(): { s: GameState; agenda: string } {
    let s = runnerTurn();
    const server = newRemote(s);
    putCard(s, "toshiyuki-sakai", `server:${server}:root`);
    const agenda = putCard(s, "hostile-takeover", "corp:hq").id;
    s = must(s, { type: "basic_run", serverId: server });
    s = walk(s, (x) =>
      Boolean(
        x.pendingChoice?.options.some((o) => o.id.startsWith("toshiyuki-swap")),
      ),
    );
    s = must(s, {
      type: "choose_option",
      optionId: `toshiyuki-swap:${agenda}`,
    });
    return { s, agenda };
  }

  it("the Runner is asked, and declining leaves the agenda unaccessed", () => {
    const { s: start, agenda } = swapped();
    expect(start.pendingChoice?.chooser).toBe("runner");
    expect(start.pendingChoice?.options.map((o) => o.id)).toEqual([
      `root-access:yes:${agenda}`,
      `root-access:no:${agenda}`,
    ]);
    const accessed: string[] = [];
    let s = must(start, {
      type: "choose_option",
      optionId: `root-access:no:${agenda}`,
    });
    s = playOn(s, accessed);
    expect(accessed).not.toContain(agenda);
    expect(s.runner.scoreArea).not.toContain(agenda);
  });

  it("accepting makes the agenda a candidate, and the Runner accesses it", () => {
    const { s: start, agenda } = swapped();
    const accessed: string[] = [];
    const s = must(start, {
      type: "choose_option",
      optionId: `root-access:yes:${agenda}`,
    });
    playOn(s, accessed);
    expect(accessed).toContain(agenda);
  });
});

describe("a Corp card installed onto a root card is in the root for every breach check (CR 4.1.7c, 4.6.6k, 7.4.1a)", () => {
  /** A rezzed Full Immersion RecStudio in the root of `server`. */
  function studioIn(s: GameState, server: ServerId): string {
    const studio = putCard(
      s,
      "full-immersion-recstudio",
      `server:${server}:root`,
    );
    studio.rezzed = true;
    studio.faceup = true;
    return studio.id;
  }

  /**
   * A rezzed Experiential Data in the root of the central `server`: only an
   * upgrade is installed in a central root (CR 4.6.6e), and no printed
   * upgrade hosts a Corp card, so the engine's host step puts one on it.
   */
  function upgradeIn(s: GameState, server: ServerId): string {
    const upgrade = putCard(s, "experiential-data", `server:${server}:root`);
    upgrade.rezzed = true;
    upgrade.faceup = true;
    return upgrade.id;
  }

  it("is a candidate when the server is breached (CR 7.4.1a; control)", () => {
    let s = runnerTurn();
    const server = newRemote(s);
    const studio = studioIn(s, server);
    const pad = installCorpOnHost(s, "pad-campaign", studio);
    s = must(s, { type: "basic_run", serverId: server });
    s = walk(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
    const offered = legalActions(s)
      .filter((a) => a.type === "access_card")
      .map((a) => (a as { cardId: string }).cardId);
    expect(offered).toEqual(expect.arrayContaining([studio, pad.id]));
  });

  it("is left out with the root when the Runner cannot access cards in the root (Hades Shard; control)", () => {
    let s = runnerTurn();
    const root = upgradeIn(s, "archives");
    const pad = putCard(s, "pad-campaign", "corp:hq");
    installOnHost(s, pad.id, root);
    expect(pad.hostId).toBe(root);
    const hedge = putCard(s, "hedge-fund", "corp:archives");
    const shard = putCard(s, "hades-shard", "runner:installed");
    const server = newRemote(s);
    putCard(s, "pad-campaign", `server:${server}:root`);
    s = must(s, { type: "basic_run", serverId: server });
    const used = applyAction(
      s,
      legalActions(s).find(
        (a) => a.type === "use_paid_ability" && a.cardId === shard.id,
      )!,
    );
    if (!used.ok) throw new Error(used.error);
    const accessed = accessesIn(used.events);
    playOn(used.state, accessed);
    expect(accessed).toContain(hedge.id);
    expect(accessed).not.toContain(pad.id);
    expect(accessed).not.toContain(root);
  });

  it("costs Gagarin Deep Space's credit to access, as a card in the root of a remote server", () => {
    let s = runnerTurn();
    setIdentity(s, "corp", "gagarin-deep-space-expanding-the-horizon");
    const server = newRemote(s);
    const studio = studioIn(s, server);
    const pad = installCorpOnHost(s, "pad-campaign", studio);
    s = must(s, { type: "basic_run", serverId: server });
    s = walk(s, (x) =>
      legalActions(x).some(
        (a) => a.type === "access_card" && a.cardId === pad.id,
      ),
    );
    s = must(s, { type: "access_card", cardId: pad.id });
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain(
      `access-tax-pay:${pad.id}`,
    );
  });

  it("gives its root-upgrade access bonus: Mwanza City Grid installed onto a card in HQ's root", () => {
    let s = runnerTurn();
    // No printed card hosts an upgrade; the engine's host step builds the
    // case so the root check is read the same way.
    const root = upgradeIn(s, "hq");
    const mwanza = putCard(s, "mwanza-city-grid", "corp:hq");
    installOnHost(s, mwanza.id, root, { faceup: true });
    mwanza.rezzed = true;
    const hand = [0, 1, 2, 3, 4].map(
      () => putCard(s, "hedge-fund", "corp:hq").id,
    );
    s = must(s, { type: "basic_run", serverId: "hq" });
    const accessed: string[] = [];
    playOn(s, accessed);
    // 1 random access and 3 more for Mwanza City Grid.
    expect(accessed.filter((id) => hand.includes(id))).toHaveLength(4);
  });

  it("entering the root during the breach, onto a root card, makes the Runner declare it (CR 7.4.6a, 10.3.1j)", () => {
    let s = runnerTurn();
    const server = newRemote(s);
    const studio = studioIn(s, server);
    installCorpOnHost(s, "pad-campaign", studio);
    s = must(s, { type: "basic_run", serverId: server });
    s = walk(
      s,
      (x) => x.run?.accessingCardId === studio,
      (_x, ids) => ids.find((id) => id === studio),
    );
    const agenda = installCorpOnHost(s, "hostile-takeover", studio);
    s = walk(s, (x) =>
      Boolean(
        x.pendingChoice?.options.some((o) => o.id.startsWith("root-access:")),
      ),
    );
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual([
      `root-access:yes:${agenda.id}`,
      `root-access:no:${agenda.id}`,
    ]);
  });
});

void evalEffect;
void fx;
void accessedTitles;
void (null as unknown as ServerId);

describe("the breach's choices before a card is accessed (CR 7.4.3)", () => {
  const accessOffered = (s: GameState) =>
    legalActions(s).some((a) => a.type === "access_card");

  /** A rezzed piece of ice protecting `server`. */
  function rezzedIce(s: GameState, defId: string, server: ServerId) {
    const ice = putCard(s, defId, `server:${server}:ice`);
    ice.rezzed = true;
    ice.faceup = true;
    return ice;
  }

  it("Immolation Script: with 2 rezzed copies of the ice, the Runner chooses which copy to trash", () => {
    let s = runnerTurn();
    const script = putCard(s, "immolation-script", "runner:grip");
    const inArchives = putCard(s, "ice-wall", "corp:archives");
    const onHq = rezzedIce(s, "ice-wall", "hq");
    const onRd = rezzedIce(s, "ice-wall", "rd");
    s = must(s, {
      type: "play_event",
      cardId: script.id,
      serverId: "archives",
    });
    s = walk(s, accessOffered);
    s = must(s, { type: "access_card", cardId: inArchives.id });
    const ids = s.pendingChoice?.options.map((o) => o.id) ?? [];
    expect(ids).toContain(`immolation-replace:${inArchives.id}:${onHq.id}`);
    expect(ids).toContain(`immolation-replace:${inArchives.id}:${onRd.id}`);
    s = must(s, {
      type: "choose_option",
      optionId: `immolation-replace:${inArchives.id}:${onRd.id}`,
    });
    expect(s.cards[onRd.id]!.zone).toBe("corp:archives");
    expect(s.cards[onHq.id]!.zone).toBe("server:hq:ice");
    // Instead of accessing it: the card in Archives is not accessed.
    expect(s.run?.accessedCardIds ?? []).not.toContain(inArchives.id);
  });

  it("Archives Interface can be used once in each breach of Archives, so again in a second run the same turn", () => {
    let s = runnerTurn();
    putCard(s, "archives-interface", "runner:installed");
    const first = putCard(s, "hedge-fund", "corp:archives");
    const removeFirst = (x: GameState, cardId: string): GameState => {
      x = walk(x, accessOffered);
      x = must(x, { type: "access_card", cardId });
      expect(x.pendingChoice?.options.map((o) => o.id)).toContain(
        `archives-rfg:${cardId}`,
      );
      return must(x, {
        type: "choose_option",
        optionId: `archives-rfg:${cardId}`,
      });
    };
    s = must(s, { type: "basic_run", serverId: "archives" });
    s = removeFirst(s, first.id);
    expect(s.cards[first.id]!.zone).toBe("removed-from-game");
    s = playOn(s, []);
    const second = putCard(s, "hedge-fund", "corp:archives");
    s = must(s, { type: "basic_run", serverId: "archives" });
    s = removeFirst(s, second.id);
    expect(s.cards[second.id]!.zone).toBe("removed-from-game");
  });

  it("Archives Interface's choice does not name a card added to Archives facedown during the breach, before the Runner accesses it (CR 7.3.2a, 10.2.2a)", () => {
    let s = runnerTurn();
    putCard(s, "archives-interface", "runner:installed");
    const first = putCard(s, "hedge-fund", "corp:archives");
    first.faceup = false;
    const inHq = putCard(s, "pad-campaign", "corp:hq");
    s = must(s, { type: "basic_run", serverId: "archives" });
    s = walk(s, accessOffered);
    expect(s.cards[first.id]!.faceup).toBe(true);
    // During the breach the Corp trashes a card from HQ: it enters Archives
    // facedown and becomes a candidate (CR 7.3.2a, 7.4.6d).
    trashCard(s, inHq.id, { by: "corp" });
    expect(s.cards[inHq.id]!.faceup).toBe(false);
    const offered = legalActions(s).filter((a) => a.type === "access_card");
    expect(offered).toContainEqual({ type: "access_card", cardId: inHq.id });
    s = must(s, { type: "access_card", cardId: inHq.id });
    const view = getPublicView(s, "runner");
    const labels = (view.pendingChoice?.options ?? []).map((o) => o.label);
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.join("\n")).not.toContain(inHq.title);
  });

  it("Heliamphora is offered for a card in Archives, not for an upgrade in the root of Archives", () => {
    let s = runnerTurn();
    const hel = putCard(s, "heliamphora", "runner:installed");
    const upgrade = putCard(s, "manta-grid", "server:archives:root");
    s = must(s, { type: "basic_run", serverId: "archives" });
    s = walk(s, accessOffered);
    s = must(s, { type: "access_card", cardId: upgrade.id });
    expect(s.pendingChoice?.sourceId).not.toBe(hel.id);
    expect(s.run?.accessingCardId).toBe(upgrade.id);
  });
});

describe('Hudson 1.0: "the Runner cannot access more than 1 card during this run" (CR 1.2.2, 7.3.6)', () => {
  it("after Immolation Script replaces the first access, the Runner may still access 1 card, and then no more, though trashing the copy added a candidate", () => {
    let s = runnerTurn();
    const script = putCard(s, "immolation-script", "runner:grip");
    const hudson = putCard(s, "hudson-1-0", "server:archives:ice");
    hudson.rezzed = true;
    hudson.faceup = true;
    const wall = putCard(s, "wall-of-static", "corp:archives");
    const hedge = putCard(s, "hedge-fund", "corp:archives");
    const copy = putCard(s, "wall-of-static", "server:hq:ice");
    copy.rezzed = true;
    copy.faceup = true;
    s = must(s, {
      type: "play_event",
      cardId: script.id,
      serverId: "archives",
    });
    s = walk(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
    s = must(s, { type: "access_card", cardId: wall.id });
    s = must(s, {
      type: "choose_option",
      optionId: `immolation-replace:${wall.id}:${copy.id}`,
    });
    // The trashed copy entered Archives: a candidate (CR 7.4.6d).
    expect(s.cards[copy.id]!.zone).toBe("corp:archives");
    const took = applyAction(s, { type: "access_card", cardId: hedge.id });
    if (!took.ok) throw new Error(took.error);
    const accessed = accessesIn(took.events);
    playOn(took.state, accessed);
    // Hedge Fund only: the copy that entered Archives is a candidate the
    // Runner may not access once 1 card was accessed.
    expect(accessed).toEqual([hedge.id]);
  });
});

describe("what a seat sees of the run's access notes (CR 1.12.1, 10.2.2a)", () => {
  it("a card accessed in HQ, then installed facedown later in the run, is not linked to that access in the Runner's or a spectator's view", () => {
    let s = runnerTurn();
    putCard(s, "neutralize-all-threats", "runner:installed");
    // A second HQ access, and a second card, keep the breach going.
    putCard(s, "docklands-pass", "runner:installed");
    const pad = putCard(s, "pad-campaign", "corp:hq");
    putCard(s, "hedge-fund", "corp:hq");
    // The Runner cannot pay PAD Campaign's trash cost, so it stays in HQ.
    s.runner.credits = 0;
    s = must(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) =>
      legalActions(x).some(
        (a) => a.type === "access_card" && a.cardId === HQ_RANDOM_CANDIDATE,
      ),
    );
    s = accessFromHq(s, pad.id);
    // Neutralize All Threats revealed it; the Runner could not trash it.
    expect(s.cards[pad.id]!.zone).toBe("corp:hq");
    expect(s.run?.accessedCardIds).toContain(pad.id);
    // That breach is over and the run goes on (as after Kitsune's breach).
    clearBreachAccesses(s.run!);
    // The Corp installs PAD Campaign facedown (as Architect or Bran 1.0
    // would): it is a new object the Runner has not seen (CR 1.12.1).
    const installed = evalEffect(
      { state: s, sourceId: s.corp.identityId },
      fx.do({
        kind: "install_corp_card",
        cardId: pad.id,
        serverId: "__new_remote__",
      }),
    );
    expect(installed.ok).toBe(true);
    expect(s.cards[pad.id]!.faceup).toBe(false);
    expect(s.run).not.toBeNull();
    for (const viewer of ["runner", "spectator"] as const) {
      expect(JSON.stringify(engineIdView(s, viewer).run)).not.toContain(pad.id);
    }
  });
});

describe("the access-trash notes reach no seat (CR 7.1.2, 1.12.1, 10.2.2a)", () => {
  it("By Any Means' note on the accessed card is not in any seat's view, while Ganked! waits or after it moves the card", () => {
    let s = runnerTurn();
    const bam = putCard(s, "by-any-means", "runner:grip");
    s = must(s, { type: "play_event", cardId: bam.id });
    s = walk(s, (x) => legalActions(x).some((a) => a.type === "basic_run"));
    const ganked = putCard(s, "ganked", "corp:hq");
    putCard(s, "hedge-fund", "corp:hq");
    s = must(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) =>
      legalActions(x).some(
        (a) => a.type === "access_card" && a.cardId === HQ_RANDOM_CANDIDATE,
      ),
    );
    // A rezzed ice protecting HQ, for Ganked! to choose.
    const wall = putCard(s, "ice-wall", "server:hq:ice");
    wall.rezzed = true;
    wall.faceup = true;
    s = accessFromHq(s, ganked.id);
    const notes = [
      "byAnyMeansCardId",
      "firstOperationFreeCardId",
      "trashFirstNonAgendaCardId",
    ];
    const seen = (x: GameState, when: string) => {
      for (const viewer of ["corp", "runner", "spectator"] as const) {
        const run = getPublicView(x, viewer).run ?? {};
        for (const note of notes) {
          expect(Object.keys(run), `${viewer} ${when}`).not.toContain(note);
        }
      }
    };
    // Ganked!'s "you may trash it" waits for the Corp, before mid-access.
    expect(s.pendingChoice?.chooser).toBe("corp");
    seen(s, "while Ganked! waits");
    const trash = s.pendingChoice!.options.find(
      (o) => !/decline|^no$|:no$|pass|skip/i.test(o.id),
    )!;
    s = must(s, { type: "choose_option", optionId: trash.id });
    s = walk(s, (x) => x.run?.encounter != null || !x.run);
    expect(s.cards[ganked.id]!.zone).toBe("corp:archives");
    seen(s, "after Ganked! moved");
  });

  it("Credit Crash's mark that the card accessed is not an agenda is not in any seat's view while Ganked! waits", () => {
    let s = runnerTurn();
    const ganked = putCard(s, "ganked", "corp:hq");
    putCard(s, "hedge-fund", "corp:hq");
    const crash = putCard(s, "credit-crash", "runner:grip");
    s = must(s, { type: "play_event", cardId: crash.id, serverId: "hq" });
    s = walk(s, (x) =>
      legalActions(x).some(
        (a) => a.type === "access_card" && a.cardId === HQ_RANDOM_CANDIDATE,
      ),
    );
    const wall = putCard(s, "ice-wall", "server:hq:ice");
    wall.rezzed = true;
    wall.faceup = true;
    s = accessFromHq(s, ganked.id);
    // Ganked! waits for the Corp, before the mid-access step. The engine
    // has already met Credit Crash's "a card other than an agenda".
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.run?.trashFirstNonAgendaAccessUsed).toBe(true);
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      const run = getPublicView(s, viewer).run ?? {};
      expect(Object.keys(run), viewer).not.toContain(
        "trashFirstNonAgendaAccessUsed",
      );
    }
  });
});

describe("the access of a card a seat may not see stops the same way whatever the card is (CR 7.1.2, 10.2.2b, 10.2.3a)", () => {
  /** The Runner's single R&D or HQ card, accessed: the state right after. */
  function accessOnly(defId: string, server: "rd" | "hq"): GameState {
    let s = runnerTurn();
    const card = putCard(s, defId, server === "rd" ? "corp:rd" : "corp:hq");
    s = must(s, { type: "basic_run", serverId: server });
    s = walk(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
    const access = legalActions(s).find((a) => a.type === "access_card")!;
    s = must(s, access);
    expect(s.run?.accessingCardId).toBe(card.id);
    return s;
  }

  const shownTo = (s: GameState, viewer: "corp" | "spectator") => {
    const view = getPublicView(s, viewer);
    return { timingKey: view.timingKey, timing: view.timing };
  };

  it("the Corp sees the same step for an agenda and for a card with no trash cost accessed from R&D, and the Runner decides there", () => {
    const agenda = accessOnly("hostile-takeover", "rd");
    const operation = accessOnly("hedge-fund", "rd");
    expect(agenda.timingKey).toBe("access.midAccess");
    expect(shownTo(operation, "corp")).toEqual(shownTo(agenda, "corp"));
    // The steal comes at that stop; the operation's only choice is to pass.
    expect(legalActions(agenda)).toEqual([
      { type: "steal_agenda", cardId: agenda.run!.accessingCardId },
    ]);
    expect(legalActions(operation)).toEqual([{ type: "finish_access" }]);
  });

  it("a spectator sees the same step for an agenda and for a card with no trash cost accessed from HQ", () => {
    const agenda = accessOnly("hostile-takeover", "hq");
    const operation = accessOnly("hedge-fund", "hq");
    expect(shownTo(operation, "spectator")).toEqual(
      shownTo(agenda, "spectator"),
    );
  });

  it("an agenda with a steal cost the Runner may decline is declined at that stop, and stays where it was (CR 7.1.6a, 1.16.10a)", () => {
    let s = runnerTurn();
    const card = putCard(s, "obokata-protocol", "corp:rd");
    s = must(s, { type: "basic_run", serverId: "rd" });
    s = walk(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
    s = must(
      s,
      legalActions(s).find((a) => a.type === "access_card")!,
    );
    expect(s.timingKey).toBe("access.midAccess");
    expect(legalActions(s)).toEqual(
      expect.arrayContaining([
        { type: "steal_agenda", cardId: card.id },
        { type: "finish_access" },
      ]),
    );
    s = must(s, { type: "finish_access" });
    expect(s.cards[card.id]!.zone).toBe("corp:rd");
    expect(s.runner.scoreArea).not.toContain(card.id);
  });
});

describe("Aeneas Informant tells no seat that a hidden card has a trash cost (CR 10.2.2b)", () => {
  /** The Runner, with Aeneas Informant, accesses R&D's one card and does not trash it. */
  function passOn(defId: string): GameState {
    let s = runnerTurn();
    putCard(s, "aeneas-informant", "runner:installed");
    putCard(s, defId, "corp:rd");
    s.runner.credits = 0;
    s = must(s, { type: "basic_run", serverId: "rd" });
    s = walk(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
    s = must(
      s,
      legalActions(s).find((a) => a.type === "access_card")!,
    );
    return must(s, { type: "finish_access" });
  }

  it("the Corp's view after the Runner passes is the same for PAD Campaign and for Hedge Fund", () => {
    const view = (s: GameState) => {
      const v = getPublicView(s, "corp");
      return {
        timingKey: v.timingKey,
        pendingAbilities: v.pendingAbilities,
        pendingChoice: v.pendingChoice,
      };
    };
    expect(view(passOn("pad-campaign"))).toEqual(view(passOn("hedge-fund")));
  });

  /**
   * The Runner, with two Aeneas Informants, accesses a facedown card in a
   * remote and leaves it (an agenda's steal cost declined). One Aeneas
   * opens its choice; the other waits, pending, in every seat's view.
   */
  function leaveInRemote(defId: string): GameState {
    let s = runnerTurn();
    putCard(s, "aeneas-informant", "runner:installed", { id: "aeneas-1" });
    putCard(s, "aeneas-informant", "runner:installed", { id: "aeneas-2" });
    const server = newRemote(s);
    const card = putCard(s, defId, `server:${server}:root`, { id: "left-1" });
    s.runner.credits = 0;
    s = must(s, { type: "basic_run", serverId: server });
    s = walk(s, (x) => x.run?.accessingCardId === card.id);
    expect(s.timingKey).toBe("access.midAccess");
    // The view just after the pass, while Aeneas Informant is pending.
    const passed = applyAction(s, { type: "finish_access" });
    if (!passed.ok) throw new Error(passed.error);
    return passed.state;
  }

  it("a spectator's view of a facedown card left in a remote is the same for PAD Campaign and for Obokata Protocol, an agenda (CR 4.6.3)", () => {
    const view = (s: GameState) => {
      const v = getPublicView(s, "spectator");
      return {
        timingKey: v.timingKey,
        pendingAbilities: v.pendingAbilities,
        pendingChoice: v.pendingChoice,
        run: v.run,
      };
    };
    const asset = leaveInRemote("pad-campaign");
    const agenda = leaveInRemote("obokata-protocol");
    expect(asset.pendingAbilities.length).toBeGreaterThan(0);
    expect(view(asset)).toEqual(view(agenda));
  });

  it("the Runner may still reveal PAD Campaign and gain 1, and has only Decline for Hedge Fund, which has no trash cost", () => {
    const ids = (s: GameState) =>
      s.pendingChoice?.options.map((o) => o.id) ?? [];
    expect(ids(passOn("pad-campaign"))).toEqual(["accept", "decline"]);
    expect(ids(passOn("hedge-fund"))).toEqual(["decline"]);
    let s = passOn("pad-campaign");
    const credits = s.runner.credits;
    s = must(s, { type: "choose_option", optionId: "accept" });
    expect(s.runner.credits).toBe(credits + 1);
  });
});
