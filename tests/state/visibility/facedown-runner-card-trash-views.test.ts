/**
 * Trashing a facedown installed Runner card does not tell the Corp or a
 * spectator what the card is.
 *
 * CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 * characteristics (name, card type, faction, cost, subtypes, influence,
 * etc), and their abilities are not active." Facedown cards in play are
 * hidden information (CR 10.2.2a), which the Corp may not learn without a
 * game effect or rule (CR 10.2.2b). Once the card enters the heap it is
 * turned faceup (CR 8.1.4c) and its identity is open.
 *
 * Sacrificial Construct: "[interrupt] → [trash]: Prevent a player from
 * trashing 1 installed program or piece of hardware." A facedown card has
 * no card type, so it is not a program, and nothing about the trash (an
 * interrupt window, a prevention offer, a pause) may depend on what the
 * card is underneath.
 *
 * The facedown card is installed by Hunting Grounds: "[trash]: Install the
 * top 3 cards of your stack facedown." It is trashed by Observe and
 * Destroy: "Play only if the Runner has fewer than 6[credit]. As an
 * additional cost to play this operation, remove 1 tag. Trash 1 installed
 * card."
 *
 * Each game is set up by legal moves (tests/helpers/game.ts). The two games
 * of a comparison differ only in the definition of the top card of the
 * stack, given the same id (`hidden-card`) in both: Corroder (a program) in
 * one, Sure Gamble (an event) in the other. The Corp's steps are taken with
 * `applyAction` on listed actions, with no test driver answering what
 * follows.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
  queryLegality,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HIDDEN = "hidden-card";
const CONSTRUCT = "sacrificial-construct-1";

/** One move as the match host takes it, with no driver answering what follows. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * The Corp's action on turn 2, with Sacrificial Construct installed and
 * `def` installed by the Runner: facedown as `hidden-card` (with two other
 * stack cards) by Hunting Grounds, or faceup from the grip when `faceup`.
 * The Runner has 1 tag.
 */
function build(def: string, faceup = false): GameState {
  let s = newGame({
    grip: ["hunting-grounds", "sacrificial-construct"],
    hq: ["observe-and-destroy"],
  });
  if (faceup) putCard(s, def, "runner:grip", { id: HIDDEN });
  else putCard(s, def, "runner:stack", { id: HIDDEN, index: 0 });
  s = toRunnerAction(s);
  s = runnerInstall(s, "hunting-grounds-1");
  s = runnerInstall(s, CONSTRUCT);
  s = faceup
    ? runnerInstall(s, HIDDEN)
    : act(s, {
        type: "use_paid_ability",
        cardId: "hunting-grounds-1",
        abilityId: "hunting-grounds-install",
      });
  s = toCorpAction(endTurn(s));
  // The Runner is tagged, so Observe and Destroy can be played; how the tag
  // was given is not what this test is about.
  s.runner.tags = 1;
  return s;
}

/**
 * Play Observe and Destroy and choose `hidden-card`, taking only listed
 * actions; then pass each window while the card is still installed.
 * Returns each state while the card is installed, and the first state
 * after it left.
 */
function trashHidden(s: GameState): {
  installed: GameState[];
  after: GameState;
} {
  const installed = [s];
  s = hostStep(s, { type: "play_operation", cardId: "observe-and-destroy-1" });
  for (let step = 0; step < 20; step++) {
    if (s.cards[HIDDEN]?.zone !== "runner:installed") {
      return { installed, after: s };
    }
    installed.push(s);
    const legal = legalActions(s);
    const next =
      legal.find(
        (a) => a.type === "choose_trash_program" && a.cardId === HIDDEN,
      ) ?? legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = hostStep(s, next);
  }
  throw new Error("the facedown card was not trashed");
}

/** A view with the Runner's heap left out: the trashed card is faceup there (CR 8.1.4c). */
function withoutHeap(view: PublicView): unknown {
  return {
    ...view,
    self: { ...view.self, discardPile: [] },
    opponent: { ...view.opponent, discardPileFaceup: [] },
  };
}

/** Whether the Runner may use Sacrificial Construct's ability now. */
const constructOffered = (s: GameState) =>
  queryLegality(s).legal.some(
    (e) =>
      e.actor === "runner" &&
      e.action.type === "use_paid_ability" &&
      e.action.cardId === CONSTRUCT,
  );

const legalByActor = (s: GameState) =>
  queryLegality(s).legal.map((e) => ({ actor: e.actor, action: e.action }));

describe("trashing a facedown installed Runner card (CR 8.1.4a, 10.2.2a, 10.2.2b)", () => {
  for (const viewer of ["corp", "spectator"] as const satisfies Viewer[]) {
    it(`the ${viewer} sees every step while the card is installed the same whether it is a program or an event underneath (CR 8.1.4a, 10.2.2b)`, () => {
      const program = trashHidden(build("corroder"));
      const event = trashHidden(build("sure-gamble"));
      expect(program.installed.length).toBe(event.installed.length);
      expect(program.installed.map((s) => getPublicView(s, viewer))).toEqual(
        event.installed.map((s) => getPublicView(s, viewer)),
      );
    });

    it(`once the card is trashed, the ${viewer} sees the same game apart from the heap, whether it is a program or an event (CR 8.1.4a, 8.1.4c, 10.2.2b)`, () => {
      const program = trashHidden(build("corroder")).after;
      const event = trashHidden(build("sure-gamble")).after;
      expect(withoutHeap(getPublicView(program, viewer))).toEqual(
        withoutHeap(getPublicView(event, viewer)),
      );
    });
  }

  it("the same actions are legal, for each player, once the card is trashed, whether it is a program or an event (CR 8.1.4a, 10.2.2b)", () => {
    const program = trashHidden(build("corroder")).after;
    const event = trashHidden(build("sure-gamble")).after;
    expect(legalByActor(program)).toEqual(legalByActor(event));
  });

  it("Sacrificial Construct is not offered against the trash of a facedown card that is a program underneath, at any step, and the card goes to the heap (CR 8.1.4a, Sacrificial Construct)", () => {
    // The same steps as the control: the Corp plays Observe and Destroy and
    // chooses the card; the Runner may not use the Construct there.
    let s = build("corroder");
    s = hostStep(s, {
      type: "play_operation",
      cardId: "observe-and-destroy-1",
    });
    expect(constructOffered(s)).toBe(false);
    s = hostStep(s, { type: "choose_trash_program", cardId: HIDDEN });
    expect(constructOffered(s)).toBe(false);

    // Nor at any step while the card is installed, nor once it is gone.
    const { installed, after } = trashHidden(build("corroder"));
    for (const state of [...installed, after]) {
      expect(constructOffered(state)).toBe(false);
    }
    const runner = engineIdView(after, "runner");
    expect(runner.self.discardPile).toContain(HIDDEN);
    expect(runner.self.installed).toContain(CONSTRUCT);
    expect(runner.self.installed).not.toContain(HIDDEN);
  });

  it("control: a faceup Corroder chosen by Observe and Destroy lets the Runner use Sacrificial Construct to prevent the trash (Sacrificial Construct)", () => {
    let s = build("corroder", true);
    s = hostStep(s, {
      type: "play_operation",
      cardId: "observe-and-destroy-1",
    });
    s = hostStep(s, { type: "choose_trash_program", cardId: HIDDEN });
    expect(s.cards[HIDDEN]?.zone).toBe("runner:installed");
    expect(constructOffered(s)).toBe(true);
  });
});
