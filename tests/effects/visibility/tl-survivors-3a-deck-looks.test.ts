/**
 * TL-survivors-3a, topic deck-looks, Corp cards: Data Hound, Poétrï Luxury
 * Brands, Architect, Architect Deployment Test, Cultivate, Méliès U, Nuvem
 * SA, ezaM, Yagura and Precognition. How many cards each looks at, which it
 * offers, where every looked card ends up, that the rest of the deck keeps
 * its order, and that the Runner's view does not depend on what was seen.
 * Expected values come from the printed texts and CR 1.2.4, 1.21.2, 4.2.3,
 * 8.3.1a, 8.3.3, 8.5.11a and 10.2.2.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import type { Side } from "../../../src/state/types/shared.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  installAndScore,
  newGame,
  passRun,
  play,
  startRun,
  toRunnerAction,
  type Deal,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { setZone } from "../../helpers/setup.js";
import { drive, must } from "../../rulings/rulings-helpers.js";

const choose = (s: GameState, optionId: string) =>
  must(s, { type: "choose_option", optionId });
const offered = (s: GameState) =>
  anyOrder(s.pendingChoice?.options.map((o) => o.id));
const defs = (s: GameState, ids: string[]) =>
  ids.map((id) => s.cards[id]!.defId ?? id);
const rd = (s: GameState) => defs(s, s.corp.deck);
/** What `seat` was shown by its last look, or nothing. */
const looked = (s: GameState, seat: Side) =>
  engineIdView(s, seat)
    .looks?.at(-1)
    ?.cards.map((c) => c.defId) ?? [];

/** The Corp's first action with exactly `deck` in R&D, top card first (its one card in HQ from the mandatory draw is Anonymous Tip). */
function withRd(deck: string[], opts: Deal = {}): GameState {
  const s = newGame({ ...opts, rd: ["anonymous-tip", ...deck] });
  setZone(
    s,
    "corp:rd",
    deck.map((id) => `${id}-1`),
  );
  return s;
}

/** The Runner encounters `ice`, rezzed on HQ, and its subroutines resolve up to the first choice. */
function encountered(s: GameState, ice: string): GameState {
  s = toRunnerAction(corpInstall(s, `${ice}-1`, { ice: "hq" }));
  return passRun(startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] }));
}

/** The Corp answers and the Runner sees the same with either deck: what was looked at does not show (CR 10.2.2a, 10.2.2b). */
function sameForRunner(a: GameState, b: GameState): void {
  expect(a.pendingChoice).not.toBeNull();
  expect(b.pendingChoice).not.toBeNull();
  expect(looked(a, "corp")).not.toEqual(looked(b, "corp"));
  for (const s of [a, b]) expect(looked(s, "runner")).toEqual([]);
  const seen = (s: GameState) => {
    const v = engineIdView(s, "runner");
    return {
      choice: v.pendingChoice,
      corp: v.opponent,
      looks: v.looks,
      reveals: v.reveals,
      setAside: v.setAside,
    };
  };
  expect(seen(a)).toEqual(seen(b));
}

const SEVEN = [
  "enigma",
  "hostile-takeover",
  "pad-campaign",
  "hedge-fund",
  "ice-wall",
  "vanilla",
  "snare",
];
const FIVE = SEVEN.slice(0, 5);
/** As many cards as SEVEN; the first 5 are operations. */
const OPERATIONS_ON_TOP = [
  "hedge-fund",
  "beanstalk-royalties",
  "restructure",
  "celebrity-gift",
  "subliminal-messaging",
  "vanilla",
  "snare",
];

// ---------------------------------------------------------------------------

describe("Data Hound with a short stack (CR 1.2.4, 8.3.1a)", () => {
  /** Data Hound's trace succeeds against link 0 with `stack` as the whole stack: X is 2. */
  function traced(stack: string[]): GameState {
    const s = newGame({ hq: ["data-hound"], stack });
    setZone(
      s,
      "runner:stack",
      stack.map((id) => `${id}-1`),
    );
    return encountered(s, "data-hound");
  }

  it("with no card in the stack, nothing is looked at or trashed, no choice opens and the run goes on (CR 1.2.4)", () => {
    const s = traced([]);
    expect(s.pendingChoice).toBeNull();
    expect(looked(s, "corp")).toEqual([]);
    expect(s.runner.discardPile).toEqual([]);
    expect(s.runner.hand).toHaveLength(1);
    // Data Hound does not end the run: HQ is breached.
    expect(s.runner.clicks).toBe(3);
    expect(looked(s, "runner")).toEqual([]);
  });

  it("with one card in the stack, that card is looked at and trashed and there is nothing to arrange (CR 1.2.4, 8.3.1a)", () => {
    let s = traced(["corroder"]);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(offered(s)).toEqual(["data-hound-trash:corroder-1"]);
    expect(looked(s, "corp")).toEqual(["corroder"]);
    s = choose(s, "data-hound-trash:corroder-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.deck).toEqual([]);
    expect(s.runner.discardPile).toEqual(["corroder-1"]);
  });
});

// ---------------------------------------------------------------------------

describe("Poétrï Luxury Brands: a scored agenda looks at the top 3 of R&D (CR 1.21.2, 4.2.3, 8.5.11a, 10.2.2a)", () => {
  /** Hostile Takeover is scored with exactly `deck` in R&D and Palisade already protecting R&D. */
  function scored(deck: string[]): GameState {
    let s = withRd(deck, {
      corpIdentity: "poetri-luxury-brands-all-the-rage",
      hq: ["hostile-takeover", "palisade"],
    });
    s = corpInstall(s, "palisade-1", { ice: "rd" });
    // Clicks for installing and advancing in one turn: not what is tested.
    s.corp.clicks = 5;
    return installAndScore(s, "hostile-takeover-1");
  }
  const DECK = [
    "enigma",
    "priority-requisition",
    "pad-campaign",
    "snare",
    "ice-wall",
  ];

  it("the Corp sees 3 of 5 cards and may install the ice or the asset, not the agenda; the ice pays its install cost and the others keep their order (CR 8.5.11a, 4.2.3)", () => {
    let s = scored(DECK);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(looked(s, "corp")).toEqual(DECK.slice(0, 3));
    expect(looked(s, "runner")).toEqual([]);
    expect(offered(s)).toEqual(
      anyOrder([
        "decline",
        "rd-look-install:enigma-1",
        "rd-look-install:pad-campaign-1",
      ]),
    );
    const credits = s.corp.credits;
    const clicks = s.corp.clicks;
    s = choose(s, "rd-look-install:enigma-1");
    s = choose(s, "install-dest:rd");
    expect(s.pendingChoice).toBeNull();
    expect(s.servers.rd!.ice).toEqual(["enigma-1", "palisade-1"]);
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
    expect(s.corp.credits).toBe(credits - 1);
    expect(s.corp.clicks).toBe(clicks);
    expect(rd(s)).toEqual(DECK.slice(1));
  });

  it("the asset may go only in the root of a remote, at no cost, facedown (CR 8.5.16)", () => {
    let s = scored(DECK);
    const credits = s.corp.credits;
    s = choose(s, "rd-look-install:pad-campaign-1");
    expect(s.pendingChoice!.options.map((o) => o.id)).toEqual([
      "install-dest:__new_remote__",
    ]);
    s = choose(s, "install-dest:__new_remote__");
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(false);
    expect(
      Object.values(s.servers).filter((x) => x.root.includes("pad-campaign-1")),
    ).toHaveLength(1);
    expect(s.corp.credits).toBe(credits);
    expect(rd(s)).toEqual([
      "enigma",
      "priority-requisition",
      "snare",
      "ice-wall",
    ]);
  });

  it("declined, nothing is installed or paid and R&D is in the same order (CR 4.2.3)", () => {
    let s = scored(DECK);
    const { credits } = s.corp;
    s = choose(s, "decline");
    expect(s.pendingChoice).toBeNull();
    expect(rd(s)).toEqual(DECK);
    expect(s.corp.credits).toBe(credits);
    expect(s.servers.rd!.ice).toEqual(["palisade-1"]);
  });

  it("with 2 cards in R&D the Corp sees both and may install the ice (CR 1.2.4)", () => {
    const two = scored(DECK.slice(0, 2));
    expect(looked(two, "corp")).toEqual(DECK.slice(0, 2));
    expect(offered(two)).toEqual(
      anyOrder(["decline", "rd-look-install:enigma-1"]),
    );
  });

  it("with R&D empty the Corp sees nothing, can install nothing and its turn goes on (CR 1.2.4)", () => {
    let none = scored([]);
    expect(looked(none, "corp")).toEqual([]);
    if (none.pendingChoice) {
      expect(offered(none)).toEqual(["decline"]);
      none = choose(none, "decline");
    }
    expect(none.corp.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(() => act(none, { type: "basic_gain_credit" })).not.toThrow();
  });

  it("the Runner sees the same choice whether the 3 cards hold two installable cards or none (CR 10.2.2a, 10.2.2b)", () => {
    const none = scored([
      "hedge-fund",
      "priority-requisition",
      "restructure",
      "snare",
      "ice-wall",
    ]);
    expect(offered(none)).toEqual(["decline"]);
    sameForRunner(scored(DECK), none);
  });
});

// ---------------------------------------------------------------------------

describe("Architect's subroutines (CR 1.21.2, 4.2.3, 8.5.11a, 10.2.2a)", () => {
  /** Architect, on HQ, fires; Data Loop is in HQ and the Corp has `credits` left (the pool is set after the rez). */
  function fired(deck: string[], credits = 0): GameState {
    let s = withRd(deck, { hq: ["architect", "data-loop"] });
    s = toRunnerAction(corpInstall(s, "architect-1", { ice: "hq" }));
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["architect-1"] });
    s.corp.credits = credits;
    return passRun(s);
  }

  it("the Corp sees 5 of 7 cards and may install any of them but the operation; Enigma goes outside Architect with no credits, unrezzed (CR 8.5.11a, 4.2.3)", () => {
    let s = fired(SEVEN);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(looked(s, "corp")).toEqual(FIVE);
    expect(looked(s, "runner")).toEqual([]);
    expect(offered(s)).toEqual(
      anyOrder([
        "decline",
        ...["enigma", "hostile-takeover", "pad-campaign", "ice-wall"].map(
          (id) => `rd-look-install-rez:${id}-1`,
        ),
      ]),
    );
    s = choose(s, "rd-look-install-rez:enigma-1");
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq!.ice).toEqual(["enigma-1", "architect-1"]);
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
    expect(s.corp.credits).toBe(0);
    expect(rd(s)).toEqual(SEVEN.slice(1));
  });

  it("an agenda installed this way is unrezzed in a new remote (CR 8.5.16)", () => {
    let s = fired(SEVEN);
    s = choose(s, "rd-look-install-rez:hostile-takeover-1");
    s = choose(s, "install-dest:__new_remote__");
    expect(s.cards["hostile-takeover-1"]!.rezzed).toBe(false);
    expect(s.corp.scoreArea).toEqual([]);
    expect(rd(s)).toEqual(SEVEN.filter((id) => id !== "hostile-takeover"));
  });

  it("declined, R&D keeps its order and the second subroutine offers the cards in HQ, whose install cost is paid (CR 4.2.3, 8.5.11a)", () => {
    let s = choose(fired(SEVEN, 1), "decline");
    expect(rd(s)).toEqual(SEVEN);
    expect(s.pendingChoice?.chooser).toBe("corp");
    // Anonymous Tip, also in HQ, is an operation and cannot be installed.
    expect(offered(s)).toContain("choose-card:data-loop-1");
    expect(offered(s)).not.toContain("choose-card:anonymous-tip-1");
    s = choose(s, "choose-card:data-loop-1");
    s = choose(s, "install-dest:hq");
    expect(s.servers.hq!.ice).toEqual(["data-loop-1", "architect-1"]);
    expect(s.corp.credits).toBe(0);
  });

  it("with 2 cards in R&D the Corp sees both and may install either (CR 1.2.4)", () => {
    const two = fired(SEVEN.slice(0, 2));
    expect(looked(two, "corp")).toEqual(SEVEN.slice(0, 2));
    expect(offered(two)).toEqual(
      anyOrder([
        "decline",
        "rd-look-install-rez:enigma-1",
        "rd-look-install-rez:hostile-takeover-1",
      ]),
    );
  });

  it("with R&D empty the Corp sees nothing and the second subroutine still resolves (CR 1.2.4)", () => {
    let none = fired([]);
    expect(looked(none, "corp")).toEqual([]);
    if (offered(none)?.includes("decline")) none = choose(none, "decline");
    expect(offered(none)).toContain("choose-card:data-loop-1");
  });

  it("the Runner sees the same choice whether 4 of the 5 cards can be installed or none (CR 10.2.2a, 10.2.2b)", () => {
    const none = fired(OPERATIONS_ON_TOP);
    expect(offered(none)).toEqual(["decline"]);
    sameForRunner(fired(SEVEN), none);
  });
});

// ---------------------------------------------------------------------------

describe("Architect Deployment Test looks at the top 5 of R&D when scored (CR 1.21.2, 4.2.3, 1.16.2a)", () => {
  /** The agenda is scored, then nothing is left in the credit pool: `installAndScore` spends exactly 4. */
  function scored(deck: string[]): GameState {
    let s = withRd(deck, { hq: ["architect-deployment-test", "data-loop"] });
    s = corpInstall(s, "data-loop-1", { ice: "rd" });
    // Pools for installing and advancing 4 times in one turn: not what is tested.
    s.corp.clicks = 8;
    s.corp.credits = 4;
    s = installAndScore(s, "architect-deployment-test-1");
    expect(s.corp.credits).toBe(0);
    return s;
  }
  const looks = (id: string) => `rd-look-install-rez:${id}-1`;

  it("the Corp sees 5 of 7 cards; Enigma is installed outermost and rezzed with no credits, and the rest keep their order (CR 4.2.3)", () => {
    let s = scored(SEVEN);
    expect(looked(s, "corp")).toEqual(FIVE);
    expect(looked(s, "runner")).toEqual([]);
    expect(offered(s)).toEqual(
      anyOrder([
        "decline",
        ...["enigma", "hostile-takeover", "pad-campaign", "ice-wall"].map(
          looks,
        ),
      ]),
    );
    s = choose(s, looks("enigma"));
    s = choose(s, "install-dest:rd");
    expect(s.pendingChoice).toBeNull();
    expect(s.servers.rd!.ice).toEqual(["enigma-1", "data-loop-1"]);
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
    expect(s.cards["data-loop-1"]!.rezzed).toBe(false);
    expect(s.corp.credits).toBe(0);
    expect(rd(s)).toEqual(SEVEN.slice(1));
  });

  it("an asset is installed and rezzed; an agenda is installed and stays facedown (CR 1.2.4)", () => {
    for (const [id, rezzed] of [
      ["pad-campaign", true],
      ["hostile-takeover", false],
    ] as const) {
      let s = choose(scored(SEVEN), looks(id));
      s = choose(s, "install-dest:__new_remote__");
      expect(s.cards[`${id}-1`]!.rezzed).toBe(rezzed);
      expect(s.corp.credits).toBe(0);
      expect(rd(s)).toEqual(SEVEN.filter((x) => x !== id));
    }
  });

  it("declined, nothing is installed and R&D is in the same order (CR 4.2.3)", () => {
    const s = choose(scored(SEVEN), "decline");
    expect(s.pendingChoice).toBeNull();
    expect(rd(s)).toEqual(SEVEN);
    expect(s.servers.rd!.ice).toEqual(["data-loop-1"]);
  });

  it("with 2 cards in R&D the Corp sees both and may install the ice (CR 1.2.4)", () => {
    const two = scored(["enigma", "hedge-fund"]);
    expect(looked(two, "corp")).toEqual(["enigma", "hedge-fund"]);
    expect(offered(two)).toEqual(anyOrder(["decline", looks("enigma")]));
  });

  it("with R&D empty the Corp sees nothing and its turn goes on (CR 1.2.4)", () => {
    let none = scored([]);
    expect(looked(none, "corp")).toEqual([]);
    if (none.pendingChoice) {
      expect(offered(none)).toEqual(["decline"]);
      none = choose(none, "decline");
    }
    expect(() => act(none, { type: "basic_gain_credit" })).not.toThrow();
  });

  it("the Runner sees the same choice whether 4 of the 5 cards can be installed or none (CR 10.2.2a, 10.2.2b)", () => {
    const none = scored(OPERATIONS_ON_TOP);
    expect(offered(none)).toEqual(["decline"]);
    sameForRunner(scored(SEVEN), none);
  });
});

// ---------------------------------------------------------------------------

describe("Cultivate: look at 5, trash 1, add 1 to HQ, arrange the rest (CR 1.2.4, 4.2.3, 8.3.1a, 8.3.3)", () => {
  const played = (deck: string[]) =>
    play(withRd(deck, { hq: ["cultivate"] }), "cultivate-1");
  const options = (kind: string, ids: string[]) =>
    anyOrder(ids.map((id) => `${kind}:${id}-1`));

  it("of 7 cards the Corp sees 5; 1 is trashed facedown, 1 goes to HQ, 3 go back in the order it picks, above the 2 it did not see (CR 8.3.3, 4.2.3)", () => {
    let s = played(SEVEN);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(looked(s, "corp")).toEqual(FIVE);
    expect(looked(s, "runner")).toEqual([]);
    expect(offered(s)).toEqual(options("cultivate-trash", FIVE));
    s = choose(s, "cultivate-trash:hedge-fund-1");
    const left = FIVE.filter((id) => id !== "hedge-fund");
    expect(offered(s)).toEqual(options("cultivate-hq", left));
    s = choose(s, "cultivate-hq:enigma-1");
    const rest = ["hostile-takeover", "pad-campaign", "ice-wall"];
    expect(offered(s)).toEqual(options("rd-arrange", rest));
    for (const id of ["ice-wall", "hostile-takeover", "pad-campaign"])
      if (s.pendingChoice) s = choose(s, `rd-arrange:${id}-1`);
    expect(s.pendingChoice).toBeNull();
    expect(rd(s)).toEqual([
      "ice-wall",
      "hostile-takeover",
      "pad-campaign",
      "vanilla",
      "snare",
    ]);
    expect(anyOrder(defs(s, s.corp.hand))).toEqual(
      anyOrder(["anonymous-tip", "enigma"]),
    );
    const trashed = s.corp.discardPile.filter(
      (id) => s.cards[id]!.defId === "hedge-fund",
    );
    expect(trashed).toHaveLength(1);
    expect(s.cards[trashed[0]!]!.faceup).toBe(false);
    expect(defs(s, s.corp.discardPile)).toHaveLength(2);
  });

  it("with 2 cards one is trashed and the other goes to HQ; none is left to arrange (CR 1.2.4, 8.3.1a)", () => {
    let s = played(["enigma", "hedge-fund"]);
    expect(offered(s)).toEqual(
      options("cultivate-trash", ["enigma", "hedge-fund"]),
    );
    s = choose(s, "cultivate-trash:enigma-1");
    if (s.pendingChoice) {
      expect(offered(s)).toEqual(["cultivate-hq:hedge-fund-1"]);
      s = choose(s, "cultivate-hq:hedge-fund-1");
    }
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.deck).toEqual([]);
    expect(defs(s, s.corp.hand)).toContain("hedge-fund");
    expect(defs(s, s.corp.discardPile)).toContain("enigma");
  });

  it("with 1 card it is trashed and none goes to HQ (CR 1.2.4)", () => {
    let s = played(["enigma"]);
    if (s.pendingChoice) s = choose(s, "cultivate-trash:enigma-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.deck).toEqual([]);
    expect(defs(s, s.corp.hand)).toEqual(["anonymous-tip"]);
    expect(defs(s, s.corp.discardPile)).toContain("enigma");
  });

  it("with R&D empty nothing is looked at, trashed or added, and the turn goes on (CR 1.2.4)", () => {
    const s = played([]);
    expect(s.pendingChoice).toBeNull();
    expect(looked(s, "corp")).toEqual([]);
    expect(defs(s, s.corp.discardPile)).toEqual(["cultivate"]);
    expect(defs(s, s.corp.hand)).toEqual(["anonymous-tip"]);
    expect(() => act(s, { type: "basic_gain_credit" })).not.toThrow();
  });

  it("the Runner sees the same at each step whatever the 5 cards are (CR 10.2.2a, 10.2.2b)", () => {
    let a = played(SEVEN);
    let b = played(OPERATIONS_ON_TOP);
    sameForRunner(a, b);
    a = choose(a, "cultivate-trash:enigma-1");
    b = choose(b, "cultivate-trash:hedge-fund-1");
    sameForRunner(a, b);
    a = choose(a, "cultivate-hq:hostile-takeover-1");
    b = choose(b, "cultivate-hq:beanstalk-royalties-1");
    sameForRunner(a, b);
  });
});

// ---------------------------------------------------------------------------

describe("Méliès U set to HQ, on a successful run on HQ (CR 1.21.2, 4.2.3, 10.2.2a)", () => {
  /** The Corp sets the HQ copy at the end of its turn; the Runner's run on HQ is then successful. */
  function ran(deck: string[]): GameState {
    let s = withRd(deck, { corpIdentity: "melies-u-only-the-brightest" });
    // The Corp's last click: how the others were spent is not tested.
    s.corp.clicks = 1;
    s = drive(act(s, { type: "basic_gain_credit" }), () => false);
    s = choose(s, "melies-face:hq");
    return passRun(
      act(toRunnerAction(s), { type: "basic_run", serverId: "hq" }),
    );
  }

  it("only the Corp sees the top card of R&D; left there, R&D is unchanged and the breach follows (CR 1.21.2, 4.2.3)", () => {
    let s = ran(SEVEN);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(looked(s, "corp")).toEqual(["enigma"]);
    expect(looked(s, "runner")).toEqual([]);
    s = choose(s, "leave-top");
    expect(s.pendingChoice).toBeNull();
    expect(rd(s)).toEqual(SEVEN);
    expect(s.corp.discardPile).toEqual([]);
    expect(s.corp.hand).toEqual(["anonymous-tip-1"]);
    expect(s.run?.breaching).toBeTruthy();
  });

  it("trashed, only the top card leaves R&D (CR 4.2.3)", () => {
    const s = choose(ran(SEVEN), "trash-top-archives");
    expect(rd(s)).toEqual(SEVEN.slice(1));
  });

  it("with R&D empty nothing is looked at, no choice opens and HQ is still breached (CR 1.2.4)", () => {
    const s = ran([]);
    expect(looked(s, "corp")).toEqual([]);
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.discardPile).toEqual([]);
  });

  it("the Runner sees the same choice whatever the top card is (CR 10.2.2a, 10.2.2b)", () => {
    sameForRunner(ran(SEVEN), ran(OPERATIONS_ON_TOP));
  });
});

// ---------------------------------------------------------------------------

/** SEVEN with an operation, not an ice, on top. */
const OPERATION_FIRST = [
  "hedge-fund",
  "hostile-takeover",
  "pad-campaign",
  "enigma",
  "ice-wall",
  "vanilla",
  "snare",
];

describe("Nuvem SA: look at the top of R&D and maybe trash it (CR 1.2.4, 1.21.2, 4.2.3)", () => {
  const nuvem = (deck: string[], hq: string[]) =>
    withRd(deck, { corpIdentity: "nuvem-sa-law-of-the-land", hq });
  /** Beanstalk Royalties is played: the Corp gains 3 before it looks. */
  const played = (deck: string[]) =>
    play(nuvem(deck, ["beanstalk-royalties"]), "beanstalk-royalties-1");

  it("after an operation only the Corp sees the top card; trashed, it is facedown in Archives, the rest keep their order and the Corp gains 2 (CR 1.21.2, 4.2.3)", () => {
    let s = played(SEVEN);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(looked(s, "corp")).toEqual(["enigma"]);
    expect(looked(s, "runner")).toEqual([]);
    const { credits } = s.corp;
    s = choose(s, "trash-top");
    expect(s.pendingChoice).toBeNull();
    expect(rd(s)).toEqual(SEVEN.slice(1));
    expect(s.cards["enigma-1"]!.faceup).toBe(false);
    expect(anyOrder(defs(s, s.corp.discardPile))).toEqual(
      anyOrder(["beanstalk-royalties", "enigma"]),
    );
    expect(s.corp.credits).toBe(credits + 2);
  });

  it("left on top, R&D is unchanged and the Corp gains nothing (CR 4.2.3)", () => {
    let s = played(SEVEN);
    const { credits } = s.corp;
    s = choose(s, "leave-top");
    expect(rd(s)).toEqual(SEVEN);
    expect(s.corp.credits).toBe(credits);
    expect(defs(s, s.corp.discardPile)).toEqual(["beanstalk-royalties"]);
  });

  it.skip("after the click ability of Slash and Burn Agriculture, an expendable agenda in HQ, has resolved, the Corp looks and may trash the top card (filed, area 11, CR 1.21.2, 9.5.2a)", () => {
    let s = nuvem(SEVEN, [
      "slash-and-burn-agriculture",
      "priority-requisition",
    ]);
    s = corpInstall(s, "priority-requisition-1", "new");
    s = act(s, {
      type: "use_paid_ability",
      cardId: "slash-and-burn-agriculture-1",
      abilityId: "sab-expend",
    });
    expect(offered(s)).toEqual(["adv:priority-requisition-1"]);
    s = choose(s, "adv:priority-requisition-1");
    expect(s.cards["priority-requisition-1"]!.advancementCounters).toBe(2);
    expect(looked(s, "corp")).toEqual(["enigma"]);
    expect(s.pendingChoice?.sourceId).toBe(s.corp.identityId);
    s = choose(s, "trash-top");
    expect(rd(s)).toEqual(SEVEN.slice(1));
  });

  it.skip("the Corp does not look while that ability is still resolving (filed, area 11, CR 1.21.2, 9.5.2a)", () => {
    let s = nuvem(SEVEN, [
      "slash-and-burn-agriculture",
      "priority-requisition",
    ]);
    s = corpInstall(s, "priority-requisition-1", "new");
    s = act(s, {
      type: "use_paid_ability",
      cardId: "slash-and-burn-agriculture-1",
      abilityId: "sab-expend",
    });
    // The card to place the 2 counters on is still being chosen.
    expect(s.pendingChoice?.sourceId).toBe("slash-and-burn-agriculture-1");
    expect(looked(s, "corp")).toEqual([]);
  });

  it("control: after the basic action to gain a credit the Corp does not look (CR 1.21.2)", () => {
    const s = act(nuvem(SEVEN, []), { type: "basic_gain_credit" });
    expect(s.pendingChoice).toBeNull();
    expect(looked(s, "corp")).toEqual([]);
  });

  it("with R&D empty nothing is looked at or gained and the turn goes on (CR 1.2.4)", () => {
    const s = played([]);
    expect(s.pendingChoice).toBeNull();
    expect(looked(s, "corp")).toEqual([]);
    expect(s.corp.credits).toBe(8);
    expect(() => act(s, { type: "basic_gain_credit" })).not.toThrow();
  });

  it("the Runner sees the same choice whatever the top card is (CR 10.2.2a, 10.2.2b)", () => {
    sameForRunner(played(SEVEN), played(OPERATION_FIRST));
  });
});

// ---------------------------------------------------------------------------

for (const ice of ["ezam", "yagura"]) {
  describe(`${ice === "ezam" ? "ezaM" : "Yagura"}: look at the top of R&D and maybe put it on the bottom (CR 1.2.4, 1.21.2, 4.2.3)`, () => {
    const fired = (deck: string[]) =>
      encountered(withRd(deck, { hq: [ice] }), ice);
    /** Yagura's second subroutine does 1 net damage; ezaM's does none. */
    const damage = ice === "yagura" ? 1 : 0;

    it("only the Corp sees the top card; it may go to the bottom and the others move up in order; then the second subroutine resolves (CR 1.21.2, 4.2.3)", () => {
      let s = fired(SEVEN);
      expect(s.pendingChoice?.chooser).toBe("corp");
      expect(looked(s, "corp")).toEqual(["enigma"]);
      expect(looked(s, "runner")).toEqual([]);
      expect(offered(s)).toHaveLength(2);
      const grip = s.runner.hand.length;
      s = choose(s, "bottom-top");
      expect(rd(s)).toEqual([...SEVEN.slice(1), "enigma"]);
      expect(s.runner.hand).toHaveLength(grip - damage);
    });

    it("left on top, R&D is in the same order and the second subroutine resolves (CR 4.2.3)", () => {
      let s = fired(SEVEN);
      const grip = s.runner.hand.length;
      s = choose(s, "leave-top");
      expect(rd(s)).toEqual(SEVEN);
      expect(s.runner.hand).toHaveLength(grip - damage);
    });

    it("with R&D empty nothing is looked at and the second subroutine still resolves (CR 1.2.4)", () => {
      const s = fired([]);
      expect(s.pendingChoice).toBeNull();
      expect(looked(s, "corp")).toEqual([]);
      expect(s.corp.deck).toEqual([]);
      expect(s.runner.discardPile).toHaveLength(damage);
    });

    it("the Runner sees the same choice whatever the top card is (CR 10.2.2a, 10.2.2b)", () => {
      sameForRunner(fired(SEVEN), fired(OPERATION_FIRST));
    });
  });
}

// ---------------------------------------------------------------------------

describe("Precognition: look at the top 5 of R&D and arrange them (CR 1.2.4, 4.2.3, 8.3.1a, 8.3.3)", () => {
  const played = (deck: string[]) =>
    play(withRd(deck, { hq: ["precognition"] }), "precognition-1");

  /** Put the looked-at cards back, topmost first. */
  function arrange(s: GameState, order: string[]): GameState {
    for (const id of order)
      if (s.pendingChoice) s = choose(s, `rd-arrange:${id}-1`);
    expect(s.pendingChoice).toBeNull();
    return s;
  }

  it("of 7 cards the Corp sees 5 and puts them back in the order it picks, above the 2 it did not see (CR 8.3.3, 4.2.3)", () => {
    let s = played(SEVEN);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(looked(s, "corp")).toEqual(FIVE);
    expect(looked(s, "runner")).toEqual([]);
    expect(offered(s)).toEqual(
      anyOrder(FIVE.map((id) => `rd-arrange:${id}-1`)),
    );
    const order = [
      "pad-campaign",
      "ice-wall",
      "enigma",
      "hedge-fund",
      "hostile-takeover",
    ];
    s = arrange(s, order);
    expect(rd(s)).toEqual([...order, "vanilla", "snare"]);
    expect(defs(s, s.corp.hand)).toEqual(["anonymous-tip"]);
    expect(defs(s, s.corp.discardPile)).toEqual(["precognition"]);
  });

  it("with 2 cards the Corp sees both and may swap them (CR 1.2.4, 8.3.1)", () => {
    let s = played(["enigma", "snare"]);
    expect(looked(s, "corp")).toEqual(["enigma", "snare"]);
    s = arrange(s, ["snare", "enigma"]);
    expect(rd(s)).toEqual(["snare", "enigma"]);
  });

  it("with 1 card the Corp sees it and it stays (CR 1.2.4, 8.3.1a)", () => {
    let s = played(["enigma"]);
    expect(looked(s, "corp")).toEqual(["enigma"]);
    s = arrange(s, ["enigma"]);
    expect(rd(s)).toEqual(["enigma"]);
  });

  it("with R&D empty nothing is looked at and the turn goes on (CR 1.2.4)", () => {
    const s = played([]);
    expect(s.pendingChoice).toBeNull();
    expect(looked(s, "corp")).toEqual([]);
    expect(() => act(s, { type: "basic_gain_credit" })).not.toThrow();
  });

  it("the Runner sees the same choice whatever the 5 cards are, and not the order chosen (CR 8.3.3a, 10.2.2a, 10.2.2b)", () => {
    const a = played(SEVEN);
    const b = played(OPERATIONS_ON_TOP);
    sameForRunner(a, b);
    const seen = (s: GameState) => engineIdView(s, "runner").opponent;
    expect(seen(arrange(a, FIVE))).toEqual(
      seen(arrange(played(SEVEN), [...FIVE].reverse())),
    );
  });
});
