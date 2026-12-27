/**
 * Costs a card says to ignore, and targets that go with another target.
 * Written from the rules and the printed cards alone.
 *
 * Whistleblower: "Whenever you make a successful run, you may trash this
 * resource to choose a card name. The next time this run you access an
 * agenda with the chosen name, steal it, ignoring all costs."
 * - CR 1.16.5c: "all elements of the relevant cost are removed, including
 *   additional costs, so that the total cost becomes 0."
 * - CR 1.16.10a: only an additional cost lets a player decline a forced
 *   effect. With none left, the agenda is stolen (CR 7.1.6).
 *
 * Chain Reaction: "Trash 2 installed Corp cards. The Corp trashes 1
 * installed Runner card."
 * - CR 1.15.2, 1.15.2e: both Corp cards are chosen before either is trashed,
 *   each once, and as many as possible when there are fewer than 2.
 * - CR 9.12.2a: the chosen cards are trashed simultaneously.
 * - CR 1.13.13: cards hosted on a trashed card are trashed at the next
 *   checkpoint.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

const WHISTLEBLOWER = "whistleblower-1";

interface Named {
  /** The agenda in the remote, by definition id. */
  agenda: string;
  /** The card name Whistleblower chooses. */
  name: string;
  /** Cards in the grip during the run. */
  grip: number;
  /** A rezzed Strongbox in the same root. */
  strongbox?: boolean;
  /** Run with the last click. */
  lastClick?: boolean;
}

/**
 * The Runner's first turn: Whistleblower is installed, the run on the
 * agenda's remote is successful, Whistleblower is trashed to choose `name`,
 * and the Runner is about to access the agenda.
 */
function aboutToAccess(o: Named): GameState {
  const agenda = `${o.agenda}-1`;
  let s = newGame({
    hq: [o.agenda, "strongbox"],
    grip: ["whistleblower", ...Array<string>(o.grip).fill("easy-mark")],
  });
  setZone(s, "runner:grip", [
    WHISTLEBLOWER,
    ...Array.from({ length: o.grip }, (_, i) => `easy-mark-${i + 1}`),
  ]);
  s = corpInstall(s, agenda, "new");
  const remote = serverOf(s, agenda);
  if (o.strongbox) {
    s = corpInstall(s, "strongbox-1", { root: remote });
    s = rez(s, "strongbox-1");
  }
  s = runnerInstall(toRunnerAction(s), WHISTLEBLOWER);
  while (o.lastClick && s.runner.clicks > 1) {
    s = toRunnerAction(act(s, { type: "basic_gain_credit" }));
  }
  s = act(s, { type: "basic_run", serverId: remote });
  s = walk(s, (x) => legalActions(x).some((a) => sameAccess(a, agenda)), {
    answer: (x) =>
      x.pendingChoice!.options.find((c) => c.label.endsWith(`name ${o.name}`))
        ?.id,
  });
  expect(s.runner.discardPile).toContain(WHISTLEBLOWER);
  expect(s.runner.hand).toHaveLength(o.grip);
  return s;
}

const sameAccess = (a: Action, cardId: string) =>
  a.type === "access_card" && a.cardId === cardId;

const access = (s: GameState, cardId: string) =>
  step(s, { type: "access_card", cardId });

/** Play the run on to its end, stealing when that is offered. */
const toRunEnd = (s: GameState) => walk(s, (x) => !x.run || !!x.done);

/** The ways the Runner is offered not to steal the agenda they are accessing. */
function waysToDecline(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "finish_access"
      ? [a.type]
      : a.type === "choose_option" && /^(decline|done|none)/.test(a.optionId)
        ? [a.optionId]
        : [],
  );
}

/** The agenda is stolen and the Runner's cards, credits and clicks are as they were. */
function expectStolenForNothing(s: GameState, agenda: string): void {
  const before = snapshot(s);
  s = toRunEnd(access(s, agenda));
  expect(s.runner.hand).toEqual(before.runner.hand);
  expect(s.runner.discardPile).toEqual(before.runner.discardPile);
  expect(s.runner.credits).toBe(before.runner.credits);
  expect(s.runner.clicks).toBe(before.runner.clicks);
  expectStateDelta(before, s, {
    "runner.scoreArea": { from: [], to: [agenda] },
  });
}

/** The agenda cannot be stolen, and trying pays nothing. */
function expectNotStealable(s: GameState, agenda: string): void {
  s = access(s, agenda);
  const steal: Action = { type: "steal_agenda", cardId: agenda };
  expect(legalActions(s)).not.toContainEqual(steal);
  expect(applyAction(s, steal).ok).toBe(false);
  const before = snapshot(s);
  s = toRunEnd(s);
  expect(s.runner.scoreArea).toEqual([]);
  expect(s.runner.hand).toEqual(before.runner.hand);
  expect(s.runner.credits).toBe(before.runner.credits);
}

describe("Whistleblower steals the named agenda ignoring all costs (CR 1.16.5c, 7.1.6)", () => {
  const OBOKATA = "obokata-protocol-1";
  const NAPD = "napd-contract-1";
  const TAKEOVER = "hostile-takeover-1";
  const obokata = { agenda: "obokata-protocol", name: "Obokata Protocol" };
  const napd = { agenda: "napd-contract", name: "NAPD Contract", grip: 3 };
  const takeover = {
    agenda: "hostile-takeover",
    name: "Hostile Takeover",
    grip: 3,
    strongbox: true,
    lastClick: true,
  };

  it("Obokata Protocol is stolen with 3 cards in the grip and no net damage (CR 1.16.5c)", () => {
    expectStolenForNothing(aboutToAccess({ ...obokata, grip: 3 }), OBOKATA);
  });

  it("Obokata Protocol is stolen with 5 cards in the grip and no net damage (CR 1.16.5c)", () => {
    expectStolenForNothing(aboutToAccess({ ...obokata, grip: 5 }), OBOKATA);
  });

  it("with 5 cards in the grip the Runner is not offered to decline the steal, since no cost is left to decline (CR 1.16.10a, 7.1.6)", () => {
    const s = access(aboutToAccess({ ...obokata, grip: 5 }), OBOKATA);
    expect(
      s.runner.scoreArea.includes(OBOKATA) ? [] : waysToDecline(s),
    ).toEqual([]);
  });

  it("NAPD Contract is stolen by a Runner with 3 credits, who keeps them (CR 1.16.5c)", () => {
    const s = aboutToAccess(napd);
    expect(s.runner.credits).toBe(3);
    expectStolenForNothing(s, NAPD);
  });

  it("an agenda beside a rezzed Strongbox is stolen by a Runner with no click left (CR 1.16.5c)", () => {
    const s = aboutToAccess(takeover);
    expect(s.runner.clicks).toBe(0);
    expectStolenForNothing(s, TAKEOVER);
  });

  it("with another name chosen and 3 cards in the grip, the Runner may decline Obokata Protocol's 4 net damage, or suffer it and be flatlined without the agenda (CR 1.16.10a, 10.4.4, 1.7.2b)", () => {
    const s = access(
      aboutToAccess({ ...obokata, name: "NAPD Contract", grip: 3 }),
      OBOKATA,
    );
    expect(waysToDecline(s)).toEqual(["finish_access"]);
    const declined = toRunEnd(step(s, { type: "finish_access" }));
    expect(declined.done).toBeFalsy();
    expect(declined.runner.hand).toHaveLength(3);
    expect(declined.runner.scoreArea).toEqual([]);

    const paid = act(s, { type: "steal_agenda", cardId: OBOKATA });
    expect(paid.done).toBe(true);
    expect(paid.winner).toBe("corp");
    expect(paid.runner.hand).toEqual([]);
    expect(paid.runner.scoreArea).toEqual([]);
  });

  it("control: with another name chosen, stealing Obokata Protocol with 5 cards in the grip costs 4 of them (CR 1.16.10)", () => {
    let s = aboutToAccess({ ...obokata, name: "NAPD Contract", grip: 5 });
    const before = snapshot(s);
    s = access(s, OBOKATA);
    // The Runner may decline this cost (CR 1.16.10a).
    expect(waysToDecline(s)).toEqual(["finish_access"]);
    s = toRunEnd(s);
    expectStateDelta(before, s, {
      "runner.hand.length": -4,
      "runner.discardPile.length": 4,
      "runner.scoreArea": { from: [], to: [OBOKATA] },
    });
  });

  it("control: with another name chosen, NAPD Contract cannot be stolen with 3 credits (CR 1.16.10b)", () => {
    const s = aboutToAccess({ ...napd, name: "Obokata Protocol" });
    expect(s.runner.credits).toBe(3);
    expectNotStealable(s, NAPD);
  });

  it("control: with another name chosen, an agenda beside a rezzed Strongbox cannot be stolen with no click left (CR 1.16.10b)", () => {
    const s = aboutToAccess({ ...takeover, name: "Obokata Protocol" });
    expect(s.runner.clicks).toBe(0);
    expectNotStealable(s, TAKEOVER);
  });
});

const CENTER = "awakening-center-1";
const ELI = "eli-1-0-1";
const PAD = "pad-campaign-1";
const RIG = ["corroder-1", "armitage-codebusting-1"];

/** The cards the open choice offers, by its option ids. */
function offeredCards(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).flatMap((o) =>
    Object.keys(s.cards).filter((id) => o.id === id || o.id.endsWith(`:${id}`)),
  );
}

function pickCard(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find(
    (o) => o.id === cardId || o.id.endsWith(`:${cardId}`),
  );
  expect(
    option,
    `an option for ${cardId} among ${offeredCards(s).join(", ")}`,
  ).toBeDefined();
  return act(s, { type: "choose_option", optionId: option!.id });
}

/**
 * The Corp's first turn installs `corp`: Awakening Center in a new remote,
 * rezzed, Eli 1.0 onto it, and PAD Campaign in another remote. The
 * Runner installs Corroder and Armitage Codebusting, and on their next turn
 * runs HQ, R&D and Archives and plays Chain Reaction.
 */
function chainReaction(corp: {
  center: boolean;
  ice: boolean;
  pad: boolean;
}): GameState {
  let s = newGame({
    hq: ["awakening-center", "eli-1-0", "pad-campaign"],
    grip: ["corroder", "armitage-codebusting", "chain-reaction"],
  });
  if (corp.center) {
    s = rez(corpInstall(s, CENTER, "new"), CENTER);
  }
  if (corp.ice) {
    s = act(s, {
      type: "basic_install",
      cardId: ELI,
      destination: { kind: "host_upgrade", hostId: CENTER },
    });
    expect(s.cards[ELI]!.hostId).toBe(CENTER);
  }
  if (corp.pad) s = corpInstall(s, PAD, "new");
  s = endTurn(s);
  for (const id of RIG) s = runnerInstall(s, id);
  s = toRunnerAction(endTurn(endTurn(s)));
  for (const server of ["hq", "rd", "archives"] as const) {
    s = passRun(act(s, { type: "basic_run", serverId: server }));
    expect(s.run).toBeNull();
  }
  s = play(toRunnerAction(s), "chain-reaction-1");
  expect(s.corp.discardPile).toEqual([]);
  return s;
}

/**
 * The Corp trashes Corroder, 1 of the Runner's 2 installed cards, and the
 * event is over. The Corp's pick is a choice or a trash action.
 */
function expectCorpTrashesOne(s: GameState): void {
  const offered = s.pendingChoice
    ? offeredCards(s)
    : legalActions(s).flatMap((a) =>
        a.type === "choose_trash_program" ? [a.cardId] : [],
      );
  expect(anyOrder(offered)).toEqual(anyOrder(RIG));
  s = s.pendingChoice
    ? pickCard(s, "corroder-1")
    : act(s, { type: "choose_trash_program", cardId: "corroder-1" });
  expect(s.pendingChoice).toBeNull();
  expect(s.runner.installed).toEqual(["armitage-codebusting-1"]);
  expect(anyOrder(s.runner.discardPile)).toEqual(
    anyOrder(["chain-reaction-1", "corroder-1"]),
  );
  // The game goes on: the Runner's turn ends and the Corp's begins.
  expect(toCorpAction(s).timingKey).toBe("corp.takeAction");
}

describe("Chain Reaction trashes Awakening Center and the ice hosted on it (CR 1.15.2e, 1.13.13)", () => {
  it("with only Awakening Center and its hosted ice installed, both are trashed and the Corp still trashes 1 Runner card (CR 1.15.2e, 1.2.4)", () => {
    let s = chainReaction({ center: true, ice: true, pad: false });
    // Both are targets, each asked for or taken without asking.
    if (s.pendingChoice?.chooser === "runner") s = pickCard(s, CENTER);
    if (s.pendingChoice?.chooser === "runner") s = pickCard(s, ELI);
    expect(anyOrder(s.corp.discardPile)).toEqual(anyOrder([CENTER, ELI]));
    expectCorpTrashesOne(s);
  });

  it("after Awakening Center is chosen, the second choice is PAD Campaign or the hosted ice, as neither card is trashed yet (CR 1.15.2, 1.15.2e)", () => {
    const s = pickCard(
      chainReaction({ center: true, ice: true, pad: true }),
      CENTER,
    );
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(offeredCards(s))).toEqual(anyOrder([PAD, ELI]));
  });

  it("choosing Awakening Center and PAD Campaign trashes both and the hosted ice (CR 9.12.2a, 1.13.13)", () => {
    let s = pickCard(
      chainReaction({ center: true, ice: true, pad: true }),
      CENTER,
    );
    // Nothing is trashed until both targets are chosen (CR 1.15.2).
    expect(s.corp.discardPile).toEqual([]);
    s = pickCard(s, PAD);
    expect(anyOrder(s.corp.discardPile)).toEqual(anyOrder([CENTER, ELI, PAD]));
    expectCorpTrashesOne(s);
  });

  it("choosing the hosted ice and PAD Campaign leaves Awakening Center installed (CR 1.13.11)", () => {
    let s = pickCard(
      chainReaction({ center: true, ice: true, pad: true }),
      ELI,
    );
    s = pickCard(s, PAD);
    expect(anyOrder(s.corp.discardPile)).toEqual(anyOrder([ELI, PAD]));
    expect(s.cards[CENTER]!.zone).toMatch(/^server:.+:root$/);
    expectCorpTrashesOne(s);
  });

  it("control: with Awakening Center hosting nothing, it and PAD Campaign are trashed and the Corp trashes 1 Runner card (CR 1.15.2e)", () => {
    let s = chainReaction({ center: true, ice: false, pad: true });
    s = pickCard(pickCard(s, CENTER), PAD);
    expect(anyOrder(s.corp.discardPile)).toEqual(anyOrder([CENTER, PAD]));
    expectCorpTrashesOne(s);
  });

  it("with 1 Corp card installed, it is trashed and the Corp still trashes 1 Runner card (CR 1.15.2e, 1.2.4)", () => {
    let s = chainReaction({ center: false, ice: false, pad: true });
    if (s.pendingChoice?.chooser === "runner") s = pickCard(s, PAD);
    expect(s.corp.discardPile).toEqual([PAD]);
    expectCorpTrashesOne(s);
  });
});
