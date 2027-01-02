/**
 * Placing, considering, forbidding, moving and spending counters (area 12),
 * written from the Comprehensive Rules and the printed text.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  declineOffer,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  runToAccess,
  score,
  serverOf,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const PAD = "pad-campaign-1";
const WALL = "ice-wall-1";
/** An identity that makes no offer when an agenda is scored. */
const QUIET = "nbn-making-news";

/** Advancement counters on a card. */
const adv = (s: GameState, id: string) => s.cards[id]!.advancementCounters ?? 0;
/** The open choice's option ids, as one line. */
const offered = (s: GameState) =>
  s.pendingChoice?.options.map((o) => o.id).join(" ") ?? "";
/** The state after each possible answer to the open choice. */
const afterEachAnswer = (s: GameState) =>
  s.pendingChoice!.options.map((o) =>
    act(s, { type: "choose_option", optionId: o.id }),
  );

/**
 * Corp turn 1: PAD Campaign (not a card the Corp can advance) facedown in a
 * new remote, Ice Wall (one it can) facedown protecting HQ, and a third
 * click left. Credits are set: what the cards cost is not the question.
 */
function corpBoard(hq: string[], grip: string[] = []): GameState {
  let s = newGame({
    corpIdentity: QUIET,
    hq: ["pad-campaign", "ice-wall", ...hq],
    grip,
  });
  s.corp.credits = 20;
  s = corpInstall(s, PAD, "new");
  return corpInstall(s, WALL, { ice: "hq" });
}

/** Each card, the counters it places, and play up to its choice of a card. */
const PLACERS: Record<string, { n: number; reach: () => GameState }> = {
  "Big Deal": {
    n: 4,
    reach: () => {
      const s = toCorpAction(endTurn(corpBoard(["big-deal"])));
      s.corp.credits = 20;
      return play(s, "big-deal-1");
    },
  },
  Akhet: {
    n: 1,
    reach: () => {
      const s = corpInstall(corpBoard(["akhet"]), "akhet-1", { ice: "rd" });
      return passRun(
        startRun(endTurn(s), "rd", "encounter_ice", 0, { rez: ["akhet-1"] }),
      );
    },
  },
  "Sericulture Expansion": {
    n: 2,
    reach: () => {
      const id = "sericulture-expansion-1";
      let s = corpInstall(corpBoard(["sericulture-expansion"]), id, "new");
      s = toCorpAction(endTurn(s));
      for (let i = 0; i < 3; i++) s = advance(s, id);
      s = score(advance(toCorpAction(endTurn(s)), id), id);
      while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
      return takeOffer(walk(s, (x) => !!x.pendingChoice));
    },
  },
  "Cohort Guidance Program": {
    n: 1,
    reach: () => {
      const id = "cohort-guidance-program-1";
      let s = corpBoard(["cohort-guidance-program", "hedge-fund"]);
      s = rez(corpInstall(s, id, "new"), id);
      // Turn 2's first mode puts a card facedown in Archives for turn 3's second.
      s = takeOffer(toTurnBeginChoice(s, "corp"), "trash-hq");
      s = takeOffer(s, "Hedge Fund");
      // The facedown card in Archives gets a stop of its own: Cohort first.
      s = toTurnBeginChoice(s, "corp");
      s = takeOffer(takeOffer(s, "Cohort Guidance Program"), "faceup-archives");
      return takeOffer(s, "Hedge Fund");
    },
  },
  "Stoke the Embers": {
    n: 1,
    reach: () =>
      installAndScore(corpBoard(["stoke-the-embers"]), "stoke-the-embers-1"),
  },
  "PAD Factory": {
    n: 1,
    reach: () => {
      const id = "pad-factory-1";
      let s = corpInstall(corpBoard(["pad-factory"]), id, "new");
      s = toCorpAction(endTurn(rez(s, id)));
      const use = legalActions(s).find(
        (a) => a.type === "use_paid_ability" && a.cardId === id,
      );
      return act(s, use!);
    },
  },
  "Focus Group": {
    n: 2,
    reach: () => {
      const gambles = ["sure-gamble", "sure-gamble", "sure-gamble"];
      const s = passRun(
        startRun(
          endTurn(corpBoard(["focus-group"], gambles)),
          "rd",
          "breach",
          null,
        ),
      );
      const asked = play(toCorpAction(s), "focus-group-1");
      return takeOffer(
        takeOffer(takeOffer(asked, "fg-type:event"), "fg-x:2"),
        "pay-place",
      );
    },
  },
};

describe('"an installed card" is any of them, not only one the Corp can advance (CR 1.15.2b, 1.18.2)', () => {
  it.skip.each(Object.keys(PLACERS))(
    "%s: PAD Campaign, which cannot be advanced, is offered and gets the counters (filed, area 12, CR 1.15.2b, 1.18.2: only cards the Corp can advance are offered)",
    (title) => {
      const { n, reach } = PLACERS[title]!;
      const s = reach();
      expect(offered(s), "the installed cards offered").toContain(PAD);
      expect(adv(takeOffer(s, "PAD Campaign"), PAD)).toBe(n);
    },
  );

  it.each(Object.keys(PLACERS))(
    "control, %s: Ice Wall, which can be advanced, is offered and gets the counters (CR 1.18.2)",
    (title) => {
      const { n, reach } = PLACERS[title]!;
      expect(adv(takeOffer(reach(), "Ice Wall"), WALL)).toBe(n);
    },
  );

  it("La Costa Grid: PAD Campaign in the root of its server gets 1 counter when the Corp's turn begins, and Ice Wall outside it is not offered (CR 1.15.2b, 1.18.2)", () => {
    let s = corpBoard(["la-costa-grid"]);
    s = corpInstall(s, "la-costa-grid-1", { root: serverOf(s, PAD) });
    s = toTurnBeginChoice(rez(s, "la-costa-grid-1"), "corp");
    expect(offered(s)).not.toContain(WALL);
    expect(adv(takeOffer(s, "PAD Campaign"), PAD)).toBe(1);
  });
});

describe("how many counters, on how many cards, and whether the Corp may say no (CR 1.2.1)", () => {
  const sansan = () =>
    play(
      toCorpAction(endTurn(corpBoard(["shipment-from-sansan"]))),
      "shipment-from-sansan-1",
    );

  it("control: Shipment from SanSan places 2 counters on Ice Wall, and PAD Campaign, which cannot be advanced, is not offered (CR 1.18.3)", () => {
    const s = sansan();
    expect(offered(s)).not.toContain(PAD);
    expect(afterEachAnswer(s).some((t) => adv(t, WALL) === 2)).toBe(true);
  });

  it.skip.each([1, 0])(
    'Shipment from SanSan: "up to 2" lets the Corp place %i (filed, area 12, CR 1.2.1: both are always placed)',
    (n) => {
      // Either an answer places that many, or the Corp is asked how many.
      const possible = afterEachAnswer(sansan()).some(
        (t) => !!t.pendingChoice || adv(t, WALL) === n,
      );
      expect(possible, `an answer that places ${n}`).toBe(true);
    },
  );

  /** Two installed agendas, 2 tags (set: how they came is not the question), and Shipment from Vladisibirsk played. */
  function vladisibirsk(): GameState {
    let s = newGame({
      hq: ["hostile-takeover", "project-atlas", "shipment-from-vladisibirsk"],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = corpInstall(s, "project-atlas-1", "new");
    s.runner.tags = 2;
    return play(s, "shipment-from-vladisibirsk-1");
  }

  it.skip("Shipment from Vladisibirsk: its 4 counters can be split 2 on Hostile Takeover and 2 on Project Atlas (filed, area 12, CR 1.2.1: all 4 go on one card)", () => {
    // Either an answer splits them, or more of the 4 are still to be placed.
    const possible = afterEachAnswer(vladisibirsk()).some(
      (t) =>
        !!t.pendingChoice ||
        (adv(t, "hostile-takeover-1") === 2 && adv(t, "project-atlas-1") === 2),
    );
    expect(possible, "an answer that leaves a 2 and 2 split open").toBe(true);
  });

  const touchUps = () =>
    play(
      toCorpAction(endTurn(corpBoard(["touch-ups"], ["sure-gamble"]))),
      "touch-ups-1",
    );

  it("Touch-ups: the Corp cannot decline to place its 2 counters (CR 1.2.1)", () => {
    const s = touchUps();
    expect(offered(s)).toBe(`adv:${WALL}`);
    expect(adv(takeOffer(s), WALL)).toBe(2);
  });

  it.skip("Touch-ups: once the counters are placed the Corp cannot decline to choose a card type and reveal the grip (filed, area 12, CR 1.2.1: a decline is offered)", () => {
    const s = takeOffer(touchUps());
    expect(offered(s)).toContain("event");
    expect(offered(s)).not.toContain("decline");
  });
});

describe("a counter a card is considered to have counts as a real one (CR 1.9.4)", () => {
  /** Syailendra protecting R&D with `n` real counters, Satellite Grid in the root of R&D rezzed or not, on the Corp's turn. */
  function behindGrid(rezzed: boolean, n: number): GameState {
    let s = newGame({
      corpIdentity: "weyland-consortium-built-to-last",
      hq: ["syailendra", "satellite-grid"],
    });
    s.corp.credits = 20;
    s = corpInstall(s, "syailendra-1", { ice: "rd" });
    s = corpInstall(s, "satellite-grid-1", { root: "rd" });
    if (rezzed) s = rez(s, "satellite-grid-1");
    s = toCorpAction(endTurn(s));
    for (let i = 0; i < n; i++) s = advance(s, "syailendra-1");
    return s;
  }
  /** Whether Syailendra's encounter ability makes its offer, before any subroutine resolves. */
  const offers = (s: GameState) =>
    !!startRun(s, "rd", "encounter_ice", 0, { rez: ["syailendra-1"] })
      .pendingChoice;

  it.skip("Syailendra with 2 counters behind a rezzed Satellite Grid has 3, so its encounter ability is offered (filed, area 12, CR 1.9.4: Satellite Grid's counter is not counted)", () => {
    expect(offers(behindGrid(true, 2)), "the offer").toBe(true);
  });

  it.each([
    [2, false],
    [3, true],
  ])(
    "control: with Satellite Grid unrezzed, Syailendra with %i counters makes its offer: %s (CR 1.9.4)",
    (n, offer) => {
      expect(offers(behindGrid(false, n))).toBe(offer);
    },
  );

  /** What the Corp's credits change by on the first advancement of Syailendra: 1 paid, and what Built to Last pays. */
  function firstAdvancement(rezzed: boolean): number {
    const s = behindGrid(rezzed, 0);
    return advance(s, "syailendra-1").corp.credits - s.corp.credits;
  }

  it.skip("Built to Last pays nothing for the first advancement of Syailendra behind a rezzed Satellite Grid, which has a counter already (filed, area 12, CR 1.9.4: it pays 2 credits)", () => {
    expect(firstAdvancement(true)).toBe(-1);
  });

  it("control: with Satellite Grid unrezzed, Built to Last pays 2 credits for the first advancement of Syailendra (CR 1.9.4)", () => {
    expect(firstAdvancement(false)).toBe(-1 + 2);
  });
});

describe('The Price of Freedom: "the Corp cannot advance cards" (CR 1.2.2, 1.18.1)', () => {
  /** The Corp's action, Hostile Takeover scored and Ice Wall on HQ, the Runner having played The Price of Freedom or not. */
  function nextCorpTurn(freedom: boolean): GameState {
    let s = newGame({
      corpIdentity: QUIET,
      hq: ["hostile-takeover", "ice-wall", "success", "shipment-from-sansan"],
      grip: ["kati-jones", "the-price-of-freedom"],
    });
    s.corp.credits = 20;
    s = corpInstall(s, WALL, { ice: "hq" });
    s = endTurn(installAndScore(s, "hostile-takeover-1"));
    s = runnerInstall(s, "kati-jones-1");
    if (freedom) s = play(s, "the-price-of-freedom-1");
    return toCorpAction(endTurn(s));
  }
  /** Play Success if it may be played, forfeiting Hostile Takeover and aiming at Ice Wall. */
  function success(s: GameState): GameState {
    const may = legalActions(s).some(
      (a) => a.type === "play_operation" && a.cardId === "success-1",
    );
    if (!may) return s;
    s = play(s, "success-1");
    while (s.pendingChoice) s = afterEachAnswer(s)[0]!;
    return s;
  }

  it.skip("Success, which advances a card, puts no counter on Ice Wall (filed, area 12, CR 1.2.2, 1.18.1: Success advances it 2 times)", () => {
    expect(adv(success(nextCorpTurn(true)), WALL)).toBe(0);
  });

  it("control: without The Price of Freedom, Success advances Ice Wall 2 times (CR 1.18.1)", () => {
    expect(adv(success(nextCorpTurn(false)), WALL)).toBe(2);
  });

  it("control: Shipment from SanSan, which places counters, still puts 2 on Ice Wall (CR 1.18.2)", () => {
    const s = play(nextCorpTurn(true), "shipment-from-sansan-1");
    expect(afterEachAnswer(s).some((t) => adv(t, WALL) === 2)).toBe(true);
  });
});

describe("counters on a card that is hosted, moved from or uninstalled (CR 1.13.2b, 10.3.1g)", () => {
  /** The Runner accesses `card` in a remote, with `n` counters on it and `host` installed. */
  function accessing(card: string, n: number, host: string): GameState {
    const id = `${card}-1`;
    let s = newGame({ corpIdentity: QUIET, hq: [card], grip: [host] });
    s = toCorpAction(endTurn(corpInstall(s, id, "new")));
    for (let i = 0; i < n; i++) s = advance(s, id);
    s = runnerInstall(endTurn(s), `${host}-1`);
    s = runToAccess(s, serverOf(s, id), id);
    expect(adv(s, id)).toBe(n);
    return s;
  }
  /** Take the listed action of this type, and finish the run. */
  function take(s: GameState, type: string): GameState {
    s = act(
      s,
      legalActions(s).find((a) => a.type === type)!,
    );
    return s.run ? passRun(s) : s;
  }

  it.skip("Film Critic: an installed Hostile Takeover with 1 advancement counter has none once it is hosted (filed, area 12, CR 1.13.2b, 10.3.1g: it keeps the counter)", () => {
    const s = take(
      accessing("hostile-takeover", 1, "film-critic"),
      "access_host_agenda_on_film_critic",
    );
    expect(s.cards["hostile-takeover-1"]!.zone).toBe("hosted:film-critic-1");
    expect(adv(s, "hostile-takeover-1")).toBe(0);
  });

  it.skip("Cupellation: an installed GRNDL Refinery with 2 advancement counters has none once it is hosted (filed, area 12, CR 1.13.2b, 10.3.1g: it keeps the counters)", () => {
    const s = take(
      accessing("grndl-refinery", 2, "cupellation"),
      "access_host_non_agenda_faceup",
    );
    expect(s.cards["grndl-refinery-1"]!.zone).toBe("hosted:cupellation-1");
    expect(adv(s, "grndl-refinery-1")).toBe(0);
  });

  it("control: GRNDL Refinery accessed and left where it is keeps its 2 counters (CR 10.3.1g)", () => {
    const s = take(
      accessing("grndl-refinery", 2, "cupellation"),
      "finish_access",
    );
    expect(adv(s, "grndl-refinery-1")).toBe(2);
  });

  /** PAD Campaign holds 1 counter from La Costa Grid; Ice Wall is installed or not; Red Planet Couriers is played. */
  function couriers(wall: boolean): GameState {
    let s = newGame({
      hq: ["pad-campaign", "la-costa-grid", "ice-wall", "red-planet-couriers"],
    });
    s.corp.credits = 20;
    s = corpInstall(s, PAD, "new");
    s = corpInstall(s, "la-costa-grid-1", { root: serverOf(s, PAD) });
    s = rez(s, "la-costa-grid-1");
    if (wall) s = corpInstall(s, WALL, { ice: "hq" });
    s = toCorpAction(takeOffer(toTurnBeginChoice(s, "corp"), "PAD Campaign"));
    expect(adv(s, PAD)).toBe(1);
    const may = legalActions(s).some(
      (a) =>
        a.type === "play_operation" && a.cardId === "red-planet-couriers-1",
    );
    if (may) s = play(s, "red-planet-couriers-1");
    while (s.pendingChoice) s = afterEachAnswer(s)[0]!;
    return s;
  }

  it.skip("Red Planet Couriers with no installed card that can be advanced moves nothing: PAD Campaign keeps its counter (filed, area 12, CR 1.2.4, 1.15.2e: the counter is removed)", () => {
    expect(adv(couriers(false), PAD)).toBe(1);
  });

  it("control: with Ice Wall installed, Red Planet Couriers moves PAD Campaign's counter to it (CR 1.18.2)", () => {
    const s = couriers(true);
    expect([adv(s, PAD), adv(s, WALL)]).toEqual([0, 1]);
  });

  /** The Corp pays for Neurostasis (1 counter): the Runner has The Supplier, hosting Earthrise Hotel, and Kati Jones installed. */
  function neurostasis(): GameState {
    let s = newGame({
      hq: ["neurostasis"],
      grip: ["the-supplier", "earthrise-hotel", "kati-jones"],
    });
    s = advance(corpInstall(s, "neurostasis-1", "new"), "neurostasis-1");
    s = endTurn(s);
    s.corp.credits = 10;
    s.runner.credits = 10;
    s = runnerInstall(s, "the-supplier-1");
    s = runnerInstall(s, "kati-jones-1");
    s = act(s, {
      type: "use_paid_ability",
      cardId: "the-supplier-1",
      abilityId: "supplier-host",
    });
    if (s.pendingChoice) s = takeOffer(s, "Earthrise Hotel");
    expect(s.cards["earthrise-hotel-1"]!.zone).toBe("hosted:the-supplier-1");
    const at = serverOf(s, "neurostasis-1");
    return takeOffer(passRun(startRun(s, at, "breach", null)));
  }

  it.skip("Neurostasis: Earthrise Hotel hosted on The Supplier is not installed, so the Corp cannot choose it (filed, area 12, CR 1.13.2a, 1.15.2b: it is offered)", () => {
    const s = neurostasis();
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(offered(s)).not.toContain("earthrise-hotel-1");
  });

  it("control: Neurostasis offers The Supplier and Kati Jones, and shuffling The Supplier into the stack trashes the Earthrise Hotel it hosted (CR 1.13.13)", () => {
    const s = neurostasis();
    expect(offered(s)).toContain("kati-jones-1");
    const after = takeOffer(s, "The Supplier");
    expect(after.runner.deck).toContain("the-supplier-1");
    expect(after.runner.discardPile).toContain("earthrise-hotel-1");
  });
});

describe('"Any virus counter" is one on any of the Runner\'s cards (CR 1.16.1)', () => {
  /**
   * Freedom Khumalo accesses PAD Campaign (rez cost 2) with 1 counter on Imp,
   * whose own ability was used this turn on the top card of R&D, and 1 on
   * Yusuf (`yusuf`) or none. 0 credits, so the trash cost cannot be paid.
   */
  function khumalo(yusuf: boolean): GameState {
    let s = newGame({
      runnerIdentity: "freedom-khumalo-crypto-anarchist",
      hq: ["pad-campaign"],
      rd: ["hedge-fund"],
      grip: ["imp", "yusuf"],
    });
    s = endTurn(corpInstall(s, PAD, "new"));
    s = runnerInstall(s, "imp-1");
    s = runnerInstall(s, "yusuf-1");
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = walk(s, (x) => !!x.pendingChoice);
    s = yusuf ? takeOffer(s) : declineOffer(s);
    const hedge = (x: GameState) =>
      legalActions(x).find((a) => a.type === "access_trash_with_virus");
    s = walk(s, (x) => !!hedge(x));
    s = act(s, hedge(s)!);
    s = toRunnerAction(s);
    expect(s.cards["imp-1"]!.virusCounters).toBe(1);
    expect(s.cards["yusuf-1"]!.virusCounters ?? 0).toBe(yusuf ? 1 : 0);
    s.runner.credits = 0;
    s = act(s, { type: "basic_run", serverId: serverOf(s, PAD) });
    s = declineOffer(walk(s, (x) => !!x.pendingChoice));
    return walk(s, (x) =>
      legalActions(x).some((a) => a.type === "finish_access"),
    );
  }
  const trash = (s: GameState) =>
    legalActions(s).some((a) => a.type === "access_trash_with_virus");

  it.skip("Freedom Khumalo spends 1 counter from Imp and 1 from Yusuf to trash PAD Campaign, rez cost 2 (filed, area 12, CR 1.16.1: the trash is not offered)", () => {
    expect(trash(khumalo(true)), "the trash offered").toBe(true);
  });

  it("control: with 1 virus counter in all, Freedom Khumalo cannot trash PAD Campaign (CR 1.16.1)", () => {
    expect(trash(khumalo(false))).toBe(false);
  });

  /** Yusuf encounters a rezzed Ice Wall with Imp's 2 counters, and 1 of its own (`own`) or none. */
  function yusufAbilities(own: boolean): string[] {
    let s = newGame({ hq: ["ice-wall"], grip: ["imp", "yusuf"] });
    s = endTurn(corpInstall(s, WALL, { ice: "hq" }));
    s = runnerInstall(s, "imp-1");
    s = runnerInstall(s, "yusuf-1");
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = walk(s, (x) => !!x.pendingChoice);
    s = toRunnerAction(own ? takeOffer(s) : declineOffer(s));
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [WALL] });
    return legalActions(s).flatMap((a) =>
      a.type === "use_paid_ability" && a.cardId === "yusuf-1"
        ? [a.abilityId]
        : [],
    );
  }

  it.skip("Yusuf with no counter of its own breaks Ice Wall's subroutine and gains strength with Imp's 2 (filed, area 12, CR 1.16.1: only Yusuf's own counters pay)", () => {
    expect(yusufAbilities(false)).toHaveLength(2);
  });

  it("control: Yusuf may use both abilities with 1 counter of its own (CR 1.16.1)", () => {
    expect(yusufAbilities(true)).toHaveLength(2);
  });
});

describe("Because I Can: saying no leaves the breach as it was (CR 6.7.4c, 6.9.5b)", () => {
  /** Hostile Takeover alone in a remote, on the Runner's first action. */
  function remote(): { s: GameState; at: ReturnType<typeof serverOf> } {
    let s = newGame({
      corpIdentity: QUIET,
      hq: ["hostile-takeover"],
      grip: ["because-i-can"],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    return {
      s: endTurn(s),
      at: serverOf(s, "hostile-takeover-1"),
    };
  }

  it.skip("the Runner who declines the shuffle breaches the remote and steals Hostile Takeover (filed, area 12, CR 6.7.4c, 6.9.5b: the run ends with no breach)", () => {
    const { s, at } = remote();
    const asked = passRun(
      act(s, {
        type: "play_event",
        cardId: "because-i-can-1",
        serverId: at,
      }),
    );
    const after = toCorpAction(declineOffer(asked));
    expect(after.runner.scoreArea).toEqual(["hostile-takeover-1"]);
  });

  it("control: a basic run on that remote steals Hostile Takeover (CR 6.9.5b)", () => {
    const { s, at } = remote();
    const after = passRun(act(s, { type: "basic_run", serverId: at }));
    expect(after.runner.scoreArea).toEqual(["hostile-takeover-1"]);
  });
});

describe("both seats see how many counters a faceup card has (CR 1.9.1, 10.2.3a)", () => {
  /**
   * Nisei MK II scored (1 agenda counter), Public Support rezzed (3 power),
   * Ice Wall with 1 advancement counter; Earthrise Hotel (3 power) and Imp
   * (2 virus) installed by the Runner.
   */
  function table(): GameState {
    let s = newGame({
      corpIdentity: QUIET,
      hq: ["nisei-mk-ii", "public-support", "ice-wall"],
      grip: ["earthrise-hotel", "imp"],
    });
    s.corp.credits = 20;
    s = toCorpAction(endTurn(installAndScore(s, "nisei-mk-ii-1")));
    s = rez(corpInstall(s, "public-support-1", "new"), "public-support-1");
    s = corpInstall(toCorpAction(s), WALL, { ice: "hq" });
    s = endTurn(advance(s, WALL));
    s.runner.credits = 10;
    s = runnerInstall(s, "earthrise-hotel-1");
    return runnerInstall(s, "imp-1");
  }
  const COUNTERS = {
    "power counters on Earthrise Hotel": [
      "earthrise-hotel-1",
      "powerCounters",
      3,
    ],
    "power counters on Public Support": [
      "public-support-1",
      "powerCounters",
      3,
    ],
    "virus counters on Imp": ["imp-1", "virusCounters", 2],
    "the agenda counter on a scored Nisei MK II": [
      "nisei-mk-ii-1",
      "agendaCounters",
      1,
    ],
    "the advancement counter on Ice Wall": [WALL, "advancementCounters", 1],
  } as const;

  /**
   * Whether the seat's view tells the table from the same table with one more
   * of those counters. The second is a copy to measure with, never played on.
   */
  function seen(what: keyof typeof COUNTERS, seat: "corp" | "runner") {
    const [id, field, n] = COUNTERS[what];
    const s = table();
    expect(s.cards[id]![field]).toBe(n);
    const more = structuredClone(s);
    more.cards[id]![field] = n + 1;
    const view = (x: GameState) => JSON.stringify(getPublicView(x, seat));
    return view(s) !== view(more);
  }

  it.skip.each([
    "power counters on Earthrise Hotel",
    "power counters on Public Support",
    "virus counters on Imp",
    "the agenda counter on a scored Nisei MK II",
  ] as const)(
    "%s (filed, area 12, CR 1.9.1, 10.2.3a: no seat's view has them)",
    (what) => {
      expect({
        corp: seen(what, "corp"),
        runner: seen(what, "runner"),
      }).toEqual({ corp: true, runner: true });
    },
  );

  it("control: the advancement counter on Ice Wall (CR 10.2.3a)", () => {
    const what = "the advancement counter on Ice Wall";
    expect([seen(what, "corp"), seen(what, "runner")]).toEqual([true, true]);
  });
});
