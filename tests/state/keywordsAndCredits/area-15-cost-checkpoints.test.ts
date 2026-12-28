/**
 * A checkpoint follows each payment of a cost, before what the cost was paid
 * for (CR 1.16.3, 1.16.10c, 10.3.4), and the abilities it makes pending
 * resolve first (CR 10.3.2).
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  optionFor,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  takeListed,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

describe("Gagarin Deep Space: what paying to access makes pending resolves before the access (CR 1.16.10c, 10.3.2, 10.3.4)", () => {
  /**
   * With Dadiana Chacon installed and `credits` in the pool, the Runner pays
   * 1 to access PAD Campaign in a remote. Returns the state before paying,
   * and the first one in which the Runner sees the card.
   */
  function payAndAccess(credits: number): {
    before: GameState;
    seen: GameState;
  } {
    const { before, asked, title } = payWith(
      ["easy-mark", "easy-mark", "easy-mark"],
      credits,
    );
    const seen = walk(asked, (x) => title(x) === "PAD Campaign");
    return { before, seen };
  }

  /** The same up to the payment, with these other cards in the grip. */
  function payWith(
    others: string[],
    credits: number,
  ): {
    before: GameState;
    asked: GameState;
    title: (x: GameState) => string | null;
  } {
    let s = newGame({
      hq: ["pad-campaign"],
      corpIdentity: "gagarin-deep-space-expanding-the-horizon",
      grip: ["dadiana-chacon", ...others],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = toRunnerAction(runnerInstall(toRunnerAction(s), "dadiana-chacon-1"));
    // How the Runner came to have this many credits does not matter here.
    s.runner.credits = credits;
    s = startRun(s, remote, "breach", null);
    s = act(s, { type: "access_card", cardId: "pad-campaign-1" });
    const before = snapshot(s);
    const title = (x: GameState) =>
      getPublicView(x, "runner").servers.find((v) => v.id === remote)?.root[0]
        ?.title ?? null;
    expect(title(s)).toBeNull();
    // Take the payment alone: `act` would pass on through the access.
    s = takeListed(s, optionFor(s, "Pay 1¢")).state;
    return { before, asked: s, title };
  }

  it("paying the last credit trashes Dadiana Chacon and does 3 meat damage before the Runner sees the card (CR 1.16.10c, 10.3.4)", () => {
    const { before, seen } = payAndAccess(1);
    expect(seen.runner.credits).toBe(0);
    expect(seen.cards["dadiana-chacon-1"]!.zone).toBe("runner:heap");
    expectStateDelta(before, seen, { "runner.hand.length": -3 });
  });

  it("Steelskin Scarring lost to that damage asks its question first: the card stays unseen until the Runner answers (CR 1.16.10c, 10.3.4)", () => {
    const { asked, title } = payWith(
      ["steelskin-scarring", "easy-mark", "easy-mark"],
      1,
    );
    expect(asked.pendingChoice).toMatchObject({
      sourceId: "steelskin-scarring-1",
    });
    expect(title(asked)).toBeNull();
    // Take the answer alone: `act` would pass on through the access.
    const answered = takeListed(asked, optionFor(asked, "Decline")).state;
    // What was paid for comes next, with nothing in between.
    expect(title(answered)).toBe("PAD Campaign");
  });

  it("control: with a credit left, Dadiana Chacon stays and the access goes on with no damage (CR 1.16.10c)", () => {
    const { before, seen } = payAndAccess(2);
    expectStateDelta(before, seen, { "runner.credits": -1 });
    expect(seen.cards["dadiana-chacon-1"]!.zone).toBe("runner:installed");
    expect(seen.runner.hand).toEqual(before.runner.hand);
  });
});

describe("Trashing an accessed card with an access ability: what the cost makes pending resolves first (CR 1.16.3, 10.3.2, 10.3.4)", () => {
  const PAD = "pad-campaign-1";

  /** The Runner accesses PAD Campaign in HQ, able to use `card`'s access ability. */
  function accessPad(card: "carnivore" | "eye-for-an-eye"): GameState {
    let s = newGame({
      hq: ["pad-campaign"],
      grip: [card, "steelskin-scarring", "easy-mark", "easy-mark"],
      stack: Array<string>(4).fill("fan-site"),
    });
    setZone(s, "corp:hq", [PAD]);
    s = toRunnerAction(s);
    if (card === "carnivore") {
      s = startRun(runnerInstall(s, "carnivore-1"), "hq", "breach", null);
    } else {
      s = act(s, {
        type: "play_event",
        cardId: "eye-for-an-eye-1",
        serverId: "hq",
      });
      s = walk(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
    }
    return act(
      s,
      legalActions(s).find((a) => a.type === "access_card")!,
    );
  }

  /** Use the ability, trashing the named cards from the grip as its cost. */
  function trashFromGrip(s: GameState, titles: string[]): GameState {
    s = act(s, { type: "access_trash_from_grip" });
    for (const title of titles) {
      const same = s.pendingChoice!.options.find((o) => o.label === title)!;
      s = act(s, { type: "choose_option", optionId: same.id });
    }
    return s;
  }

  it.each([
    ["Carnivore", "carnivore", ["Steelskin Scarring", "Easy Mark"]],
    ["Eye for an Eye", "eye-for-an-eye", ["Steelskin Scarring"]],
  ] as const)(
    "%s: Steelskin Scarring trashed as the cost offers its draw while the accessed card is still in HQ (CR 1.16.3, 10.3.2)",
    (_, card, cost) => {
      let s = accessPad(card);
      const before = snapshot(s);
      s = trashFromGrip(s, [...cost]);
      // The cost is paid, and Steelskin Scarring's "you may draw 2" is open.
      expectStateDelta(before, s, {
        "cards.steelskin-scarring-1.zone": { to: "runner:heap" },
      });
      const draw = optionFor(s, "Draw 2");
      expect(s.cards[PAD]!.zone).toBe("corp:hq");
      expect(s.timingKey).toBe("access.midAccess");

      // Then the draw, and then the accessed card is trashed.
      const paid = snapshot(s);
      s = toRunnerAction(act(s, draw));
      expectStateDelta(paid, s, {
        "runner.hand.length": 2,
        [`cards.${PAD}.zone`]: { from: "corp:hq", to: "corp:archives" },
      });
    },
  );

  it("the access is not over while Net Shield may prevent that damage, when the trash itself had to wait for Steelskin Scarring (CR 1.16.3, 7.1.6)", () => {
    let s = newGame({
      hq: ["pad-campaign", "hostile-infrastructure"],
      grip: ["net-shield", "carnivore", "steelskin-scarring", "easy-mark"],
      stack: Array<string>(4).fill("fan-site"),
    });
    s = corpInstall(s, "hostile-infrastructure-1", "new");
    s.corp.credits = 20;
    s = rez(s, "hostile-infrastructure-1");
    setZone(s, "corp:hq", [PAD]);
    s = toRunnerAction(s);
    s.runner.credits = 20;
    s = toRunnerAction(runnerInstall(s, "net-shield-1"));
    s = toRunnerAction(runnerInstall(s, "carnivore-1"));
    s = startRun(s, "hq", "breach", null);
    s = act(
      s,
      legalActions(s).find((a) => a.type === "access_card")!,
    );
    s = trashFromGrip(s, ["Steelskin Scarring", "Easy Mark"]);
    expect(s.cards[PAD]!.zone).toBe("corp:hq");
    s = act(s, optionFor(s, "Draw 2"));
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(s.pendingDamage).toBeTruthy();
    expect(s.timingKey).toBe("access.midAccess");
    const cards = s.runner.hand.length;
    s = act(s, {
      type: "use_paid_ability",
      cardId: "net-shield-1",
      abilityId: "net-shield-prevent",
    });
    s = toRunnerAction(act(s, { type: "accept_damage" }));
    expect(s.runner.hand.length).toBe(cards);
    expect(s.run).toBeNull();
  });

  it("the access is not over while Net Shield may prevent the damage Hostile Infrastructure does for the trash (CR 7.1.6, 10.3.2)", () => {
    let s = newGame({
      hq: ["pad-campaign", "hostile-infrastructure"],
      grip: ["net-shield", "easy-mark", "easy-mark"],
    });
    s = corpInstall(s, "hostile-infrastructure-1", "new");
    s.corp.credits = 20;
    s = rez(s, "hostile-infrastructure-1");
    setZone(s, "corp:hq", [PAD]);
    s = toRunnerAction(s);
    s.runner.credits = 20;
    s = toRunnerAction(runnerInstall(s, "net-shield-1"));
    s = startRun(s, "hq", "breach", null);
    s = act(
      s,
      legalActions(s).find((a) => a.type === "access_card")!,
    );
    s = act(s, { type: "trash_accessed", cardId: PAD });
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(s.pendingDamage).toBeTruthy();
    expect(s.timingKey).toBe("access.midAccess");
    const cards = s.runner.hand.length;
    s = act(s, {
      type: "use_paid_ability",
      cardId: "net-shield-1",
      abilityId: "net-shield-prevent",
    });
    s = toRunnerAction(act(s, { type: "accept_damage" }));
    expect(s.runner.hand.length).toBe(cards);
    expect(s.run).toBeNull();
  });

  it.each([
    ["Carnivore", "carnivore", ["Easy Mark", "Easy Mark"]],
    ["Eye for an Eye", "eye-for-an-eye", ["Easy Mark"]],
  ] as const)(
    "control: %s: with nothing made pending by the cost, the accessed card is trashed with no choice between (CR 1.16.3)",
    (_, card, cost) => {
      let s = accessPad(card);
      const before = snapshot(s);
      s = trashFromGrip(s, [...cost]);
      expect(s.pendingChoice).toBeNull();
      expectStateDelta(before, s, {
        "runner.hand.length": -cost.length,
        [`cards.${PAD}.zone`]: { from: "corp:hq", to: "corp:archives" },
      });
    },
  );
});
