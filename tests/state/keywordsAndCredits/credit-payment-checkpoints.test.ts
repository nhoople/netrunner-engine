/**
 * What a payment of credits does before the thing it pays for (CR 1.16.3,
 * 1.16.10c, 10.3.4), and which payments a card lets credits from outside the
 * pool make (CR 1.10.3c, 1.10.4b): Bahia Bands, an additional cost to steal
 * under Shackleton Grid, Cupellation hosting Shackleton Grid, and GameNET.
 *
 * Written from the Comprehensive Rules and the cards' printed text alone.
 * Every position is played with the game builder (tests/helpers/game.ts). Set
 * directly: credit pools and the Corp's bad publicity, since how they got
 * there is not what these tests are about; and, in one test, a second
 * instruction on Shackleton Grid's ability, since no printed ability that a
 * payment triggers has an instruction after its damage.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  optionFor,
  payWith,
  rez,
  runnerInstall,
  runToAccess,
  serverOf,
  startRun,
  takeListed,
  takeOffer,
  toRunnerAction,
} from "../../helpers/game.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The action is not offered, and the engine refuses it. */
function expectIllegal(s: GameState, action: Action): void {
  expect(legalActions(s)).not.toContainEqual(action);
  expect(applyAction(s, action).ok, "the engine accepts the action").toBe(
    false,
  );
}

const GRID = "shackleton-grid-1";

/** The Corp is being asked about Shackleton Grid's 4 meat damage. */
function expectGridAsks(s: GameState): void {
  expect(s.done, "the game is over before the Corp is asked").toBe(false);
  expect(s.pendingChoice).toMatchObject({ chooser: "corp", sourceId: GRID });
}

describe("Bahia Bands' 4 credits pay trash costs for the remainder of the run, and nothing else (CR 1.10.3c, 1.10.4b)", () => {
  const BAHIA = "bahia-bands-1";
  const ASSET = "launch-campaign-1"; // trash cost 2
  const NAPD = "napd-contract-1"; // 4 credits to steal
  const trashAsset: Action = { type: "trash_accessed", cardId: ASSET };
  const stealNapd: Action = { type: "steal_agenda", cardId: NAPD };
  const hosted = (s: GameState) => s.cards[BAHIA]!.hostedCredits ?? 0;

  /**
   * From the Runner's turn, they play Bahia Bands on `server`, place the 4
   * credits on it and draw 2 cards, and access `cardId` first, with `pool`
   * credits. An unrezzed Red Herrings in the root is still to be accessed, so
   * the run goes on after this access.
   */
  function accessing(
    s: GameState,
    server: ServerId,
    cardId: string,
    pool: number,
  ): GameState {
    s.runner.credits = 2 + pool; // 2 to play the event
    const access: Action = { type: "access_card", cardId };
    s = act(s, { type: "play_event", cardId: BAHIA, serverId: server });
    s = walk(s, (x) => legalActions(x).some((a) => a.type === "access_card"), {
      answer: (x) => {
        const options = x.pendingChoice!.options;
        return (
          options.find((o) => o.label === "Bahia Bands") ??
          options.find((o) => o.id === "bank-trash-credits") ??
          options.find((o) => o.id === "draw2")
        )?.id;
      },
    });
    s = takeListed(s, access).state;
    expect(s.run?.accessingCardId).toBe(cardId);
    expect(s.runner.credits).toBe(pool);
    expect(hosted(s)).toBe(4);
    return s;
  }

  /** `defId` is on top of R&D, and accessed there. */
  function inRd(defId: string, cardId: string, pool: number): GameState {
    const s = newGame({
      hq: ["red-herrings"],
      rd: ["hedge-fund", defId], // the Corp draws Hedge Fund first
      grip: ["bahia-bands"],
    });
    return accessing(
      endTurn(corpInstall(s, "red-herrings-1", { root: "rd" })),
      "rd",
      cardId,
      pool,
    );
  }

  /** Launch Campaign is installed in a remote, and accessed there. */
  function inRemote(pool: number): GameState {
    let s = newGame({
      hq: ["launch-campaign", "red-herrings"],
      grip: ["bahia-bands"],
    });
    s = corpInstall(s, ASSET, "new");
    const root = serverOf(s, ASSET);
    s = endTurn(corpInstall(s, "red-herrings-1", { root }));
    return accessing(s, root, ASSET, pool);
  }

  /** The trash cost of 2 came from the event: 2 are left on it, and the asset is in Archives. */
  function expectTrashedFromEvent(s: GameState): void {
    expect(legalActions(s)).toContainEqual(trashAsset);
    const after = takeListed(s, trashAsset).state;
    expect(after.pendingChoice, "one way to pay asks nothing").toBeNull();
    expect(after.corp.discardPile).toContain(ASSET);
    expect(hosted(after)).toBe(2);
    expect(after.runner.credits).toBe(0);
  }

  it("with an empty pool, they pay the trash cost of a card accessed in R&D (CR 1.10.3c, 1.10.4b)", () => {
    expectTrashedFromEvent(inRd("launch-campaign", ASSET, 0));
  });

  it("with an empty pool, they pay the trash cost of an installed card accessed in a remote (CR 1.10.3c, 1.10.4b)", () => {
    expectTrashedFromEvent(inRemote(0));
  });

  it("with 2 in the pool, the Runner may pay the trash cost with 1 from the event and 1 from the pool (CR 1.10.3c)", () => {
    const asked = takeListed(inRemote(2), trashAsset).state;
    expect(
      asked.pendingChoice?.options.map((o) => o.label) ?? [],
      "the Runner is asked how many come from the event",
    ).toContain("1 from Bahia Bands");
    const s = takeListed(asked, optionFor(asked, "1 from Bahia Bands")).state;
    expect(s.corp.discardPile).toContain(ASSET);
    expect(hosted(s)).toBe(3);
    expect(s.runner.credits).toBe(1);
  });

  it("control: with 2 in the pool, the Runner may trash the same cards in R&D and in a remote (CR 7.1.5)", () => {
    expect(legalActions(inRd("launch-campaign", ASSET, 2))).toContainEqual(
      trashAsset,
    );
    expect(legalActions(inRemote(2))).toContainEqual(trashAsset);
  });

  it("control: with an empty pool, they do not pay NAPD Contract's 4 credits to steal it (CR 1.10.4b, 1.16.1)", () => {
    expectIllegal(inRd("napd-contract", NAPD, 0), stealNapd);
  });

  it("control: with 4 in the pool, the pool pays to steal NAPD Contract and the event keeps its 4 (CR 1.10.4b)", () => {
    const after = takeListed(inRd("napd-contract", NAPD, 4), stealNapd).state;
    expect(after.pendingChoice).toBeNull();
    expect(after.runner.scoreArea).toContain(NAPD);
    expect(after.runner.credits).toBe(0);
    expect(hosted(after)).toBe(4);
  });
});

describe("Shackleton Grid's damage comes after the additional cost to steal is paid and before the steal (CR 1.16.10c, 1.16.3, 10.3.4)", () => {
  const BELLONA = "bellona-1"; // 5 credits to steal, 3 points
  const VANITY = "vanity-project-1"; // 4 points

  /**
   * The Runner has `grip` cards and 5 credits, the Corp 2 bad publicity, and
   * the Runner is paying to steal Bellona from Shackleton Grid's server.
   * With `vanity`, they stole Vanity Project earlier that turn, so Bellona
   * would be their seventh point.
   */
  function stealing(grip: number, vanity = false): GameState {
    let s = newGame({
      hq: ["shackleton-grid", "bellona", "vanity-project"],
      // The default Runner card is the first card in the grip.
      grip: Array<string>(grip - 1).fill("diesel"),
    });
    s = rez(corpInstall(s, GRID, "new"), GRID);
    const root = serverOf(s, GRID);
    s = corpInstall(s, BELLONA, { root });
    s = corpInstall(s, VANITY, "new");
    s = endTurn(s);
    s.corp.badPublicity = 2;
    if (vanity) {
      s = runToAccess(s, serverOf(s, VANITY), VANITY);
      s = toRunnerAction(act(s, { type: "steal_agenda", cardId: VANITY }));
      expect(s.runner.scoreArea).toEqual([VANITY]);
    }
    s.runner.credits = 5;
    s = runToAccess(s, root, BELLONA);
    expect(s.runner.hand).toHaveLength(grip);
    return act(s, { type: "steal_agenda", cardId: BELLONA });
  }

  /** 2 from the bad publicity fund and 3 from the pool, and the Corp is asked. */
  function asked(grip: number, vanity = false): GameState {
    const s = payWith(stealing(grip, vanity), 2);
    expectGridAsks(s);
    return s;
  }

  /** Bellona is stolen once, for 5 credits in all, and nothing more is asked or paid. */
  function expectStolenOnce(s: GameState, grip: number): void {
    expect(s.runner.scoreArea).toEqual([BELLONA]);
    expect(s.runner.credits).toBe(2);
    const later = toRunnerAction(s);
    expect(later.runner.scoreArea).toEqual([BELLONA]);
    expect(later.runner.credits).toBe(2);
    expect(later.runner.hand).toHaveLength(grip);
  }

  it("while the Corp is asked, the cost is paid and Bellona is not yet stolen (CR 1.16.10c)", () => {
    const s = asked(4);
    expect(s.runner.credits).toBe(2);
    expect(s.badPublicityFund).toBe(0);
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.servers[serverOf(s, GRID)]!.root).toContain(BELLONA);
  });

  it("with 3 cards in the grip, the damage flatlines the Runner and Bellona is never stolen (CR 1.16.10c, 1.7.2b)", () => {
    const s = takeOffer(asked(3));
    expect(s.done).toBe(true);
    expect(s.winner).toBe("corp");
    expect(s.runner.scoreArea).toEqual([]);
  });

  it("with 3 cards in the grip, the Corp wins although Bellona would be the Runner's seventh point (CR 1.16.10c, 1.7.1, 10.3.1c)", () => {
    const s = asked(3, true);
    expect(s.done).toBe(false);
    const after = takeOffer(s);
    expect(after.done).toBe(true);
    expect(after.winner).toBe("corp");
    expect(after.runner.scoreArea).toEqual([VANITY]);
  });

  it("when the Corp declines, Bellona is the Runner's seventh point and they win (CR 1.16.10c, 1.7.2a)", () => {
    const s = declineOffer(asked(3, true));
    expect(s.done).toBe(true);
    expect(s.winner).toBe("runner");
    expect(s.runner.scoreArea).toEqual([VANITY, BELLONA]);
  });

  it("when the Corp declines, Bellona is then stolen once and nothing is paid twice (CR 1.16.10c)", () => {
    expectStolenOnce(declineOffer(asked(4)), 4);
  });

  it("when the Runner survives the 4 damage, Bellona is then stolen once and nothing is paid twice (CR 1.16.10c, 10.4.4)", () => {
    expectStolenOnce(takeOffer(asked(4)), 0);
  });

  /**
   * Plascrete Carapace may prevent the damage, so play waits in the middle of
   * Shackleton Grid's ability. The ability is given a second instruction, 1
   * net damage, and the Runner lets the 4 meat damage through.
   */
  function damageThenOneMore(grip: number): GameState {
    let s = asked(grip);
    putCard(s, "plascrete-carapace", "runner:installed", { id: "plascrete-1" });
    s.cards["plascrete-1"]!.powerCounters = 4;
    s = takeOffer(s);
    expect(s.pendingDamage, "play waits on the 4 damage").toMatchObject({
      type: "meat",
      remaining: 4,
    });
    s.pendingEffectContinuation = {
      sourceId: GRID,
      effects: [{ op: "do", action: { kind: "net_damage", amount: 1 } }],
    };
    return act(s, { type: "accept_damage" });
  }

  it("an instruction after the damage also resolves before the steal: it flatlines the Runner and Bellona is never stolen (CR 1.16.10c, 1.7.2b)", () => {
    const s = damageThenOneMore(4);
    expect(s.done).toBe(true);
    expect(s.winner).toBe("corp");
    expect(s.runner.scoreArea).toEqual([]);
  });

  it("control: a Runner with a fifth card survives that instruction, and Bellona is then stolen once (CR 1.16.10c)", () => {
    expectStolenOnce(damageThenOneMore(5), 0);
  });

  it("control: when the pool pays all 5, the Corp is not asked and Bellona is stolen (CR 1.10.3c)", () => {
    const s = payWith(stealing(3), 0);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.scoreArea).toEqual([BELLONA]);
    expect(s.runner.credits).toBe(0);
    expect(s.runner.hand).toHaveLength(3);
  });
});

describe("Shackleton Grid's damage comes after Cupellation's credit is paid and before Cupellation hosts it (CR 1.16.3, 10.3.4)", () => {
  const CUPELLATION = "cupellation-1";
  const hostGrid: Action = {
    type: "access_host_non_agenda_faceup",
    cardId: GRID,
  };

  /**
   * The Runner has `grip` cards and 3 credits, the Corp 1 bad publicity, and
   * the Runner is paying Cupellation's credit while accessing the rezzed
   * Shackleton Grid.
   */
  function hosting(grip: number): GameState {
    let s = newGame({
      hq: ["shackleton-grid"],
      // The default Runner card is the first card in the grip.
      grip: ["cupellation", ...Array<string>(grip - 1).fill("diesel")],
    });
    s = rez(corpInstall(s, GRID, "new"), GRID);
    const root = serverOf(s, GRID);
    s = runnerInstall(endTurn(s), CUPELLATION);
    s.corp.badPublicity = 1;
    s.runner.credits = 3;
    s = runToAccess(s, root, GRID);
    expect(s.runner.hand).toHaveLength(grip);
    return act(s, hostGrid);
  }

  /** The bad publicity fund pays the credit, and the Corp is asked. */
  function asked(grip: number): GameState {
    const s = payWith(hosting(grip), 1);
    expectGridAsks(s);
    return s;
  }

  /** Shackleton Grid is faceup on Cupellation, out of its server, and its access is over. */
  function expectHosted(s: GameState): void {
    expect(s.cards[GRID]!.hostId).toBe(CUPELLATION);
    expect(s.cards[GRID]!.faceup).toBe(true);
    expect(s.cards[GRID]!.zone).not.toMatch(/^server:/);
    expect(s.run?.accessingCardId ?? null).toBeNull();
  }

  it("while the Corp is asked, the credit is paid and Shackleton Grid is still installed and rezzed (CR 1.16.3, 10.3.4)", () => {
    const s = asked(4);
    expect(s.badPublicityFund).toBe(0);
    expect(s.runner.credits).toBe(3);
    expect(s.cards[GRID]!.zone).toMatch(/^server:.+:root$/);
    expect(s.cards[GRID]!.rezzed).toBe(true);
  });

  it("when the Runner survives the 4 damage, Shackleton Grid is then hosted on Cupellation and the access ends (CR 1.16.3, 7.1.7)", () => {
    const s = takeOffer(asked(4));
    expect(s.runner.hand).toHaveLength(0);
    expectHosted(s);
    expect(toRunnerAction(s).runner.credits, "nothing more is paid").toBe(3);
  });

  it("when the Corp declines, Shackleton Grid is then hosted on Cupellation and the access ends (CR 1.16.3, 7.1.7)", () => {
    const s = declineOffer(asked(4));
    expect(s.runner.hand).toHaveLength(4);
    expectHosted(s);
    expect(toRunnerAction(s).runner.credits, "nothing more is paid").toBe(3);
  });

  it("with 3 cards in the grip, the damage flatlines the Runner and Shackleton Grid is never hosted (CR 1.16.3, 1.7.2b)", () => {
    const s = takeOffer(asked(3));
    expect(s.done).toBe(true);
    expect(s.winner).toBe("corp");
    expect(s.cards[GRID]!.zone).toMatch(/^server:.+:root$/);
  });

  it("control: when the pool pays the credit, the Corp is not asked and Shackleton Grid is hosted (CR 1.10.3c)", () => {
    const s = payWith(hosting(3), 0);
    expect(s.pendingChoice).toBeNull();
    expectHosted(s);
    expect(s.runner.credits).toBe(2);
    expect(s.runner.hand).toHaveLength(3);
  });
});

describe("GameNET gains 1 credit each time the Runner pays the cost of a Corp card's ability during a run (CR 1.10.3c, 1.16.2b)", () => {
  const NEGOTIATOR = "negotiator-1";

  /** The Runner has 10 credits, Mimic and Corroder, and encounters Negotiator. */
  function encounter(corpIdentity?: string): GameState {
    let s = newGame({
      ...(corpIdentity ? { corpIdentity } : {}),
      hq: ["negotiator"],
      grip: ["mimic", "corroder"],
    });
    s = endTurn(corpInstall(s, NEGOTIATOR, { ice: "rd" }));
    s = runnerInstall(runnerInstall(s, "mimic-1"), "corroder-1");
    s.runner.credits = 10;
    return startRun(s, "rd", "encounter_ice", 0, { rez: [NEGOTIATOR] });
  }
  const GAMENET = "gamenet-where-dreams-are-real";

  const negotiatorBreak: Action = {
    type: "use_paid_ability",
    cardId: NEGOTIATOR,
    abilityId: "negotiator-break",
  };
  const mimicBreak: Action = {
    type: "break_subroutine",
    breakerId: "mimic-1",
    subIndex: 0,
  };
  const corroderPump: Action = {
    type: "use_paid_ability",
    cardId: "corroder-1",
    abilityId: "corroder-pump",
  };

  /**
   * Use the ability, breaking the first unbroken subroutine if it asks which.
   * No window is passed, so no subroutine resolves.
   */
  function use(s: GameState, ability: Action): GameState {
    s = takeListed(s, ability).state;
    if (s.pendingChoice?.chooser === "runner") {
      s = takeListed(s, {
        type: "choose_option",
        optionId: s.pendingChoice.options[0]!.id,
      }).state;
    }
    expect(s.pendingChoice).toBeNull();
    expect(s.run?.phase, "still encountering").toBe("encounter_ice");
    return s;
  }

  it("the Runner pays 2 for Negotiator's own ability, and the Corp gains 1 (CR 1.10.3c, 1.16.2b)", () => {
    const before = encounter(GAMENET);
    const after = use(before, negotiatorBreak);
    expect(after.runner.credits).toBe(before.runner.credits - 2);
    expect(after.corp.credits).toBe(before.corp.credits + 1);
  });

  it("the Runner pays for Negotiator's ability twice, and the Corp gains 1 for each payment (CR 1.16.2b)", () => {
    const before = encounter(GAMENET);
    const after = use(use(before, negotiatorBreak), negotiatorBreak);
    expect(after.runner.credits).toBe(before.runner.credits - 4);
    expect(after.corp.credits).toBe(before.corp.credits + 2);
  });

  it.each([
    ["Mimic's break ability", mimicBreak],
    ["Corroder's strength ability", corroderPump],
  ])(
    "control: the Runner pays 1 for %s, and the Corp gains nothing (CR 1.10.3c)",
    (_name, ability) => {
      const before = encounter(GAMENET);
      const after = use(before, ability);
      expect(after.runner.credits).toBe(before.runner.credits - 1);
      expect(after.corp.credits).toBe(before.corp.credits);
    },
  );

  it("control: the Runner pays Bellona's 5 credits to steal it, and the Corp gains 1 (CR 1.10.3c, 1.16.10c)", () => {
    let s = newGame({ corpIdentity: GAMENET, hq: ["bellona", "red-herrings"] });
    s = corpInstall(s, "bellona-1", "new");
    const root = serverOf(s, "bellona-1");
    // Unrezzed, and still to be accessed, so the run goes on after the steal.
    s = endTurn(corpInstall(s, "red-herrings-1", { root }));
    s.runner.credits = 5;
    const before = runToAccess(s, root, "bellona-1");
    const steal: Action = { type: "steal_agenda", cardId: "bellona-1" };
    const after = takeListed(before, steal).state;
    expect(after.runner.credits).toBe(0);
    expect(after.runner.scoreArea).toEqual(["bellona-1"]);
    expect(after.corp.credits).toBe(before.corp.credits + 1);
  });

  it("control: with another identity, the Corp gains nothing from Negotiator's ability (CR 1.10.3c)", () => {
    const before = encounter();
    const after = use(before, negotiatorBreak);
    expect(after.runner.credits).toBe(before.runner.credits - 2);
    expect(after.corp.credits).toBe(before.corp.credits);
  });
});

describe("GameNET counts credits a Corp card asks to steal an agenda, not those of the Runner's own card (CR 1.10.3c, 1.16.10)", () => {
  /** The Runner, with 10 credits and `grip` installed, steals the agenda. */
  function stealUnderGameNet(agenda: string, grip: string[]) {
    let s = newGame({
      corpIdentity: "gamenet-where-dreams-are-real",
      hq: [agenda],
      grip,
    });
    s = endTurn(corpInstall(s, `${agenda}-1`, "new"));
    for (const id of grip) s = runnerInstall(s, `${id}-1`);
    s.runner.credits = 10;
    s = runToAccess(s, serverOf(s, `${agenda}-1`), `${agenda}-1`);
    const corp = s.corp.credits;
    s = act(s, { type: "steal_agenda", cardId: `${agenda}-1` });
    expect(s.runner.scoreArea).toContain(`${agenda}-1`);
    return { runner: s.runner.credits, corpGained: s.corp.credits - corp };
  }

  it("The Source's 3 credits give the Corp nothing", () => {
    expect(stealUnderGameNet("project-vitruvius", ["the-source"])).toEqual({
      runner: 7,
      corpGained: 0,
    });
  });

  it("Bellona's 5 credits, paid together with The Source's 3, give the Corp 1", () => {
    expect(stealUnderGameNet("bellona", ["the-source"])).toEqual({
      runner: 2,
      corpGained: 1,
    });
  });
});

describe("Obokata Protocol's 4 net damage is suffered before it is stolen (CR 1.16.10c, 1.7.2b)", () => {
  const OBOKATA = "obokata-protocol-1";
  const steal: Action = { type: "steal_agenda", cardId: OBOKATA };

  /** The Runner accesses Obokata Protocol with `cards` cards in the grip. */
  function accessing(cards: number): GameState {
    const names = Array.from({ length: cards }, () => "sure-gamble");
    let s = newGame({ hq: ["obokata-protocol"], grip: names });
    s = endTurn(corpInstall(s, OBOKATA, "new"));
    s = runToAccess(s, serverOf(s, OBOKATA), OBOKATA);
    setZone(s, "runner:grip", s.runner.hand.slice(0, cards));
    return s;
  }

  it("with 3 cards in the grip, the Runner is flatlined and never steals it", () => {
    const s = takeListed(accessing(3), steal).state;
    expect(s.winner).toBe("corp");
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.cards[OBOKATA]!.zone).toMatch(/^server:/);
  });

  it("with 4 cards in the grip, the Runner loses all 4 and steals it", () => {
    const s = takeListed(accessing(4), steal).state;
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.scoreArea).toEqual([OBOKATA]);
    expect(s.winner ?? null).toBeNull();
  });
});
