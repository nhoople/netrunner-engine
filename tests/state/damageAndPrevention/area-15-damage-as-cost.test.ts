/**
 * Damage the Runner suffers as a cost (CR 1.16.1, 10.4.1).
 *
 * A mandatory effect that would prevent the damage makes the cost unpayable
 * (CR 1.16.1b); an optional interrupt cannot be used on it (CR 1.16.1a).
 * Written from the rules and the printed cards before the fix.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  optionFor,
  runnerInstall,
  serverOf,
  takeListed,
  takeOffer,
} from "../../helpers/game.js";
import { step, walk, walkAndTake } from "../../helpers/walk.js";

const OBOKATA = "obokata-protocol-1";
const NOBLE_PATH = "the-noble-path-1";
const HOPPERS = ["sports-hopper-1", "sports-hopper-2"];

/** The listed uses of a paid ability on `cardId`. */
function usesOf(s: GameState, cardId: string): Action[] {
  return legalActions(s).filter(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );
}

/** The labels of the open choice's options; none when no choice is open. */
function offered(s: GameState): string[] {
  return s.pendingChoice?.options.map((o) => o.label) ?? [];
}

const labelled = (s: GameState, text: string) =>
  offered(s).filter((label) => label.includes(text));

type RunBy = "The Noble Path" | "the basic run action";

/**
 * The Runner's first turn with `rig` installed, after the Corp installed
 * `corpCard`: an agenda in a new remote, or ice protecting R&D.
 */
function board(corpCard: string, rig: readonly string[]): GameState {
  let s = newGame({
    hq: [corpCard],
    grip: [
      "the-noble-path",
      ...rig.map((id) => id.replace(/-\d+$/, "")),
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
    ],
    stack: Array.from({ length: 8 }, () => "sure-gamble"),
  });
  const id = `${corpCard}-1`;
  s = corpInstall(s, id, id === OBOKATA ? "new" : { ice: "rd" });
  s = endTurn(s);
  // Credits for the installs, the rez and the costs: how they were earned is
  // not what these tests are about.
  s.runner.credits = 30;
  s.corp.credits = 20;
  for (const card of rig) s = runnerInstall(s, card);
  return s;
}

/**
 * Start the run on the server holding `corpCard` and draw 3 cards with each
 * Sports Hopper ("[trash]: Draw 3 cards"), so the grip The Noble Path
 * trashed holds enough cards again and only the prevention is in the way.
 */
function runAndDraw(
  s: GameState,
  corpCard: string,
  by: RunBy,
  hoppers: readonly string[],
): GameState {
  const serverId = serverOf(s, `${corpCard}-1`);
  s = act(
    s,
    by === "The Noble Path"
      ? { type: "play_event", cardId: NOBLE_PATH, serverId }
      : { type: "basic_run", serverId },
  );
  for (const hopper of hoppers) {
    s = walkAndTake(s, (_, at) => usesOf(at, hopper)[0]);
    expect(s.cards[hopper]!.zone, "the hopper drew").toBe("runner:heap");
  }
  return s;
}

/** Run Obokata Protocol's server up to its access. */
function accessObokata(by: RunBy): GameState {
  const s = walk(
    runAndDraw(
      board("obokata-protocol", HOPPERS),
      "obokata-protocol",
      by,
      HOPPERS,
    ),
    (x) => !x.run || x.run.accessingCardId === OBOKATA,
  );
  expect(s.run?.accessingCardId, "Obokata is accessed").toBe(OBOKATA);
  expect(s.runner.hand.length).toBeGreaterThanOrEqual(5);
  return s;
}

const canSteal = (s: GameState) =>
  legalActions(s).some((a) => a.type === "steal_agenda");

/** Encounter Semak-samun and stop at its subroutine's question, if it asks one. */
function semakSubroutine(by: RunBy): { before: GameState; at: GameState } {
  const before = runAndDraw(
    board("semak-samun", HOPPERS),
    "semak-samun",
    by,
    HOPPERS,
  );
  expect(before.runner.hand.length).toBeGreaterThanOrEqual(5);
  const at = walk(before, (x) => !x.run || !!x.pendingChoice, {
    rez: ["semak-samun-1"],
  });
  expect(at.cards["semak-samun-1"]!.rezzed, "the ice was rezzed").toBe(true);
  return { before, at };
}

/**
 * Encounter Fairchild and pay for its first three subroutines (4 credits, 4
 * credits, trash the installed `fodder`). Returns the state at the last
 * subroutine's question, or where the run ends if it asks none.
 */
function fairchildLastSubroutine(s: GameState, fodder: string): GameState {
  const credits = s.runner.credits;
  // Which installed card to trash is asked when there is more than one.
  const trashFodder = (x: GameState) =>
    legalActions(x).find(
      (a) => a.type === "choose_trash_program" && a.cardId === fodder,
    );
  const atLast = (x: GameState) =>
    !x.run || (!!x.pendingChoice && x.cards[fodder]!.zone === "runner:heap");
  const options = {
    rez: ["fairchild-1"],
    answer: (x: GameState) =>
      x.pendingChoice!.options.find(
        (o) =>
          o.label === "Pay 4¢" || o.label === "Trash 1 of your installed cards",
      )?.id,
  };
  s = walk(s, (x) => atLast(x) || !!trashFodder(x), options);
  const trash = trashFodder(s);
  if (trash) s = walk(step(s, trash), atLast, options);
  // The first three subroutines were paid for, so only the last is left.
  expect(s.runner.credits, "paid 4 credits twice").toBe(credits - 8);
  expect(s.cards[fodder]!.zone, "paid by trashing").toBe("runner:heap");
  return s;
}

/** The open question's "End the run", where one is asked, then on to the run's end. */
function letItEndTheRun(s: GameState): GameState {
  if (s.pendingChoice) s = step(s, optionFor(s, "End the run"));
  return s;
}

describe("a cost of suffering damage that a mandatory effect would prevent cannot be paid (CR 1.16.1b)", () => {
  describe("stealing Obokata Protocol, which costs 4 net damage", () => {
    it("is not offered during The Noble Path's run, and the agenda stays with the Corp with nothing paid (CR 1.16.1b, 1.16.10b)", () => {
      const s = accessObokata("The Noble Path");
      const grip = [...s.runner.hand];
      const zone = s.cards[OBOKATA]!.zone;
      expect(canSteal(s), "the steal is offered").toBe(false);
      expect(applyAction(s, { type: "steal_agenda", cardId: OBOKATA }).ok).toBe(
        false,
      );

      const end = walk(s, (x) => !x.run);
      expect(end.cards[OBOKATA]!.zone).toBe(zone);
      expect(end.runner.scoreArea).toEqual([]);
      expect(end.runner.hand).toEqual(grip);
    });

    it("control: is offered in an ordinary run and costs 4 net damage (CR 1.16.10)", () => {
      const s = accessObokata("the basic run action");
      expect(canSteal(s)).toBe(true);
      const before = snapshot(s);
      const after = step(s, { type: "steal_agenda", cardId: OBOKATA });
      expectStateDelta(before, after, {
        "runner.hand.length": -4,
        "runner.discardPile.length": 4,
        "runner.scoreArea.length": 1,
      });
      expect(after.runner.scoreArea).toEqual([OBOKATA]);
    });
  });

  describe("Semak-samun: End the run unless the Runner suffers 3 net damage", () => {
    it("the Runner may not choose the damage during The Noble Path's run, and the run ends (CR 1.16.1b, 1.16.11b)", () => {
      const { before, at } = semakSubroutine("The Noble Path");
      expect(labelled(at, "net damage"), "offered to suffer").toEqual([]);

      const end = letItEndTheRun(at);
      expect(end.run).toBeNull();
      expect(end.runner.hand).toEqual(before.runner.hand);
    });

    it("control: in an ordinary run the Runner may suffer 3 net damage and the run goes on (CR 1.16.11b)", () => {
      const { at } = semakSubroutine("the basic run action");
      const [pay] = labelled(at, "net damage");
      expect(pay).toBeDefined();
      const before = snapshot(at);
      const after = step(at, optionFor(at, pay!));
      expectStateDelta(before, after, {
        "runner.hand.length": -3,
        "runner.discardPile.length": 3,
      });
      expect(after.run).not.toBeNull();
    });
  });

  describe("Fairchild: End the run unless the Runner suffers 1 core damage", () => {
    const encounter = (by: RunBy) =>
      fairchildLastSubroutine(
        runAndDraw(
          board("fairchild", ["sports-hopper-1", "zer0-1"]),
          "fairchild",
          by,
          ["sports-hopper-1"],
        ),
        "zer0-1",
      );

    it("the Runner may not choose the damage during The Noble Path's run, and the run ends (CR 1.16.1b, 1.16.11b)", () => {
      const at = encounter("The Noble Path");
      expect(labelled(at, "core damage"), "offered to suffer").toEqual([]);

      const end = letItEndTheRun(at);
      expect(end.run).toBeNull();
      expect(end.runner.hand).toHaveLength(3);
      expect(end.runner.coreDamage).toBe(0);
    });

    it("control: in an ordinary run the Runner may suffer 1 core damage and the run goes on (CR 1.16.11b)", () => {
      const at = encounter("the basic run action");
      const [pay] = labelled(at, "core damage");
      expect(pay).toBeDefined();
      const before = snapshot(at);
      const after = step(at, optionFor(at, pay!));
      expectStateDelta(before, after, {
        "runner.hand.length": -1,
        "runner.discardPile.length": 1,
        "runner.coreDamage": 1,
      });
      expect(after.run).not.toBeNull();
    });
  });

  describe("after Leverage", () => {
    /**
     * The Runner's second turn, with Zer0 and Light the Fire! installed on
     * the first: a successful run on HQ, then Leverage, its offer to the
     * Corp open. Two clicks are left.
     */
    function leverageOffer(): { before: GameState; asked: GameState } {
      let s = newGame({
        hq: ["pad-campaign"],
        grip: [
          "zer0",
          "light-the-fire",
          "leverage",
          "sure-gamble",
          "sure-gamble",
        ],
        stack: Array.from({ length: 8 }, () => "sure-gamble"),
      });
      // A remote for Light the Fire! to run.
      s = corpInstall(s, "pad-campaign-1", "new");
      s = endTurn(s);
      s = runnerInstall(s, "zer0-1");
      s = runnerInstall(s, "light-the-fire-1");
      s = endTurn(endTurn(s));
      s = act(s, { type: "basic_run", serverId: "hq" });
      s = walk(s, (x) => !x.run);
      s = walk(s, (x) => x.timingKey === "runner.takeAction");
      const before = s;
      const asked = act(s, { type: "play_event", cardId: "leverage-1" });
      expect(asked.pendingChoice?.chooser).toBe("corp");
      return { before, asked };
    }

    const atAction = (s: GameState) =>
      walk(s, (x) => x.timingKey === "runner.takeAction" && !x.pendingChoice);

    for (const [title, cardId] of [
      ["Zer0 (suffer 1 net damage)", "zer0-1"],
      ["Light the Fire! (suffer 1 core damage)", "light-the-fire-1"],
    ] as const) {
      it(`${title} cannot be used for the rest of the turn when the Corp declines the bad publicity (CR 1.16.1b)`, () => {
        const { before, asked } = leverageOffer();
        const [use] = usesOf(before, cardId);
        expect(use, "usable before Leverage").toBeDefined();

        let s = atAction(declineOffer(asked));
        expect(s.runner.clicks).toBe(2);
        expect(usesOf(s, cardId), "usable after Leverage").toEqual([]);
        expect(applyAction(s, use!).ok).toBe(false);

        // Still so at the turn's last action.
        s = atAction(act(s, { type: "basic_gain_credit" }));
        expect(s.runner.clicks).toBe(1);
        expect(usesOf(s, cardId)).toEqual([]);
      });
    }

    it("control: Zer0 can be used when the Corp takes 2 bad publicity, and trashes 1 card from the grip (CR 1.16.1)", () => {
      const { asked } = leverageOffer();
      const s = atAction(takeOffer(asked));
      expect(s.corp.badPublicity).toBe(2);
      const [use] = usesOf(s, "zer0-1");
      expect(use).toBeDefined();
      const { before, state } = takeListed(s, use!);
      // 1 card trashed for the cost, then 1 credit and 2 cards drawn.
      expectStateDelta(before, state, {
        "runner.clicks": -1,
        "runner.discardPile.length": 1,
        "runner.credits": 1,
        "runner.deck.length": -2,
        "runner.hand.length": 1,
      });
    });

    it("control: Light the Fire! can be used when the Corp takes 2 bad publicity, and its cost is 1 core damage (CR 1.16.1)", () => {
      const { asked } = leverageOffer();
      const s = atAction(takeOffer(asked));
      expect(s.corp.badPublicity).toBe(2);
      const [use] = usesOf(s, "light-the-fire-1");
      expect(use).toBeDefined();
      const { before, state } = takeListed(s, use!);
      // Light the Fire! itself and 1 card from the grip.
      expectStateDelta(before, state, {
        "runner.clicks": -1,
        "runner.hand.length": -1,
        "runner.discardPile.length": 2,
        "runner.coreDamage": 1,
      });
      expect(state.run?.attackedServerId).toBe(serverOf(s, "pad-campaign-1"));
    });

    it("control: Zer0 can be used again once the Runner's next turn begins, when Leverage's prevention is over (CR 1.16.1b)", () => {
      const { asked } = leverageOffer();
      const s = endTurn(endTurn(atAction(declineOffer(asked))));
      expect(usesOf(s, "zer0-1")).not.toEqual([]);
    });
  });
});

describe("damage suffered as a cost cannot be prevented with an optional interrupt (CR 1.16.1a)", () => {
  /** Take `action`, which pays a damage cost: `cardId` is not offered in answer to it. */
  function payUnprevented(s: GameState, action: Action, cardId: string) {
    const { before, state } = takeListed(s, action);
    expect(usesOf(state, cardId), `${cardId} is offered`).toEqual([]);
    return { before, after: state };
  }

  it("Caldera is not offered when the Runner steals Obokata Protocol, and all 4 net damage is suffered (CR 1.16.1a, 1.16.10)", () => {
    const s = walk(
      runAndDraw(
        board("obokata-protocol", ["caldera-1"]),
        "obokata-protocol",
        "the basic run action",
        [],
      ),
      (x) => !x.run || x.run.accessingCardId === OBOKATA,
    );
    expect(s.runner.credits).toBeGreaterThanOrEqual(3);
    const { before, after } = payUnprevented(
      s,
      { type: "steal_agenda", cardId: OBOKATA },
      "caldera-1",
    );
    expectStateDelta(before, after, {
      "runner.hand.length": -4,
      "runner.discardPile.length": 4,
      "runner.scoreArea.length": 1,
    });
    expect(after.runner.credits).toBe(before.runner.credits);
  });

  it("Feedback Filter is not offered when the Runner uses Zer0, and the 1 net damage is suffered (CR 1.16.1a)", () => {
    const s = walk(
      board("semak-samun", ["feedback-filter-1", "zer0-1"]),
      (x) => x.timingKey === "runner.takeAction",
    );
    expect(s.runner.credits).toBeGreaterThanOrEqual(3);
    const { before, after } = payUnprevented(
      s,
      usesOf(s, "zer0-1")[0]!,
      "feedback-filter-1",
    );
    // 1 card trashed for the cost, then 1 credit and 2 cards drawn.
    expectStateDelta(before, after, {
      "runner.discardPile.length": 1,
      "runner.credits": 1,
      "runner.deck.length": -2,
      "runner.hand.length": 1,
    });
  });

  it("Feedback Filter is not offered when the Runner pays for Fairchild's last subroutine, and the 1 core damage is suffered (CR 1.16.1a, 1.16.11b)", () => {
    const at = fairchildLastSubroutine(
      runAndDraw(
        board("fairchild", ["feedback-filter-1", "zer0-1"]),
        "fairchild",
        "the basic run action",
        [],
      ),
      "zer0-1",
    );
    const { before, after } = payUnprevented(
      at,
      optionFor(at, labelled(at, "core damage")[0]!),
      "feedback-filter-1",
    );
    expectStateDelta(before, after, {
      "runner.hand.length": -1,
      "runner.discardPile.length": 1,
      "runner.coreDamage": 1,
    });
    expect(after.cards["feedback-filter-1"]!.zone).toBe("runner:installed");
    expect(after.run).not.toBeNull();
  });

  for (const [title, cardId] of [
    ["Caldera", "caldera-1"],
    ["Feedback Filter", "feedback-filter-1"],
  ] as const) {
    it(`control: ${title} can prevent 1 of the 3 net damage Neural Katana does, which is no cost (CR 9.9.5)`, () => {
      let s = runAndDraw(
        board("neural-katana", [cardId]),
        "neural-katana",
        "the basic run action",
        [],
      );
      // Enough for one use (setup only).
      s.runner.credits = 3;
      const before = snapshot(s);
      s = walk(s, (x) => !x.run || usesOf(x, cardId).length > 0, {
        rez: ["neural-katana-1"],
      });
      const [use] = usesOf(s, cardId);
      expect(use).toBeDefined();
      s = step(s, use!);
      const accept: Action = { type: "accept_damage" };
      if (legalActions(s).some((a) => a.type === "accept_damage")) {
        s = step(s, accept);
      }
      expectStateDelta(before, s, {
        "runner.credits": -3,
        "runner.hand.length": -2,
        "runner.discardPile.length": 2,
      });
    });
  }
});
