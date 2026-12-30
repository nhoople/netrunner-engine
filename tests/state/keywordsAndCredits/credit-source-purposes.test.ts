/**
 * What the credits on each card may pay for (CR 1.10.4b, 1.10.5a, 1.10.5b), as
 * a table: for every card with credits of its own, the payments it covers. A
 * payment that is not in a card's list is checked too: those credits do not
 * count for it.
 *
 * Set directly: the cards are put where they are with putCard and turned
 * faceup, and each has 2 credits, since how they got there is not what this
 * table is about.
 */
import { checkpointAfterInstruction } from "../../../src/legality/checkpoints.js";
import { loadCounters } from "../../../src/state/keywordsAndCredits/loadAndEmpty.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  evalEffect,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Side } from "../../../src/state/types/shared.js";
import {
  creditUseOf,
  type CreditUse,
} from "../../../src/state/keywordsAndCredits/creditSources.js";
import { placeMark } from "../../../src/state/keywordsAndCredits/keywords.js";
import {
  canSpendAfter,
  creditsAvailable,
  spendCredits,
} from "../../../src/state/keywordsAndCredits/spendCredits.js";
import {
  act,
  newGame,
  optionFor,
  play,
  runToAccess,
  serverOf,
  startRun,
  takeListed,
  toRunnerAction,
} from "../../helpers/game.js";
import { activeRunEvent } from "../../../src/state/keywordsAndCredits/runnerCredits.js";
import { moveCard } from "../../../src/state/zones.js";
import { hostCard, newRemote, putCard } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The payments in `uses` that the `credits` outside the pool count for. */
function covered(
  s: GameState,
  side: Side,
  uses: Record<string, CreditUse>,
  credits = 2,
): string[] {
  return Object.entries(uses)
    .filter(([, use]) => {
      const extra = creditsAvailable(s, side, use) - s[side].credits;
      expect([0, credits]).toContain(extra);
      return extra === credits;
    })
    .map(([name]) => name);
}

/** Every payment a Runner card's credits are asked about. */
const RUNNER_USES: Record<string, CreditUse> = {
  "use a fracter": { for: "use", cardId: "corroder-1" },
  "use a decoder": { for: "use", cardId: "gordian-blade-1" },
  "use a killer": { for: "use", cardId: "mimic-1" },
  "use a virus": { for: "use", cardId: "datasucker-1" },
  "use hardware": { for: "use", cardId: "desperado-1" },
  "use a resource": { for: "use", cardId: "kati-jones-1" },
  "install an icebreaker": { for: "install", cardId: "corroder-1" },
  "install a virus": { for: "install", cardId: "datasucker-1" },
  "install hardware": { for: "install", cardId: "desperado-1" },
  "install a connection": { for: "install", cardId: "kati-jones-1" },
  "install a job": { for: "install", cardId: "armitage-codebusting-1" },
  "install another resource": { for: "install", cardId: "wyldside-1" },
  "play a run event": { for: "play", cardId: "dirty-laundry-1" },
  "play another event": { for: "play", cardId: "sure-gamble-1" },
  "trash an installed asset": { for: "trash", cardId: "pad-campaign-1" },
  "trash an installed upgrade": { for: "trash", cardId: "heinlein-grid-1" },
  "trash an asset in HQ": { for: "trash", cardId: "launch-campaign-1" },
  "raise a trace": { for: "trace" },
  "remove a tag": { for: "remove_tag" },
  "anything else": { for: "other" },
};

const EVERY_RUNNER_USE = Object.keys(RUNNER_USES);

/** The Runner's turn, with `defId` installed and holding 2 credits, and each card of the table there. */
function runnerBoard(defId: string, field: "recurring" | "hosted"): GameState {
  const s = toRunnerAction(
    newGame({
      hq: ["launch-campaign"],
      grip: [
        "corroder",
        "gordian-blade",
        "mimic",
        "datasucker",
        "desperado",
        "kati-jones",
        "armitage-codebusting",
        "wyldside",
        "dirty-laundry",
        "sure-gamble",
      ],
    }),
  );
  const remote = newRemote(s);
  for (const id of ["pad-campaign", "heinlein-grid"]) {
    putCard(s, id, `server:${remote}:root`, { id: `${id}-1` });
  }
  const card = putCard(s, defId, "runner:installed", { id: "paying" });
  card.recurringCredits = field === "recurring" ? 2 : 0;
  card.hostedCredits = field === "hosted" ? 2 : 0;
  return s;
}

describe("What a Runner card's credits pay for", () => {
  it.each([
    ["corroder", []],
    [
      "cyberfeeder",
      ["use a fracter", "use a decoder", "use a killer", "install a virus"],
    ],
    ["cloak", ["use a fracter", "use a decoder", "use a killer"]],
    ["dyson-fractal-generator", ["use a fracter"]],
    ["lockpick", ["use a decoder"]],
    ["silencer", ["use a killer"]],
    [
      "multithreader",
      ["use a fracter", "use a decoder", "use a killer", "use a virus"],
    ],
    [
      "mantle",
      [
        "use a fracter",
        "use a decoder",
        "use a killer",
        "use a virus",
        "use hardware",
      ],
    ],
    ["sahasrara", ["install an icebreaker", "install a virus"]],
    ["inside-man", ["install hardware"]],
    ["prepaid-voicepad", ["play a run event", "play another event"]],
    ["public-terminal", ["play a run event"]],
    [
      "scrubber",
      [
        "trash an installed asset",
        "trash an installed upgrade",
        "trash an asset in HQ",
      ],
    ],
    ["paricia", ["trash an installed asset", "trash an asset in HQ"]],
    ["crash-space", ["remove a tag"]],
    ["cezve", []],
  ] as const)("recurring credits on %s", (defId, expected) => {
    const s = runnerBoard(defId, "recurring");
    expect(covered(s, "runner", RUNNER_USES)).toEqual(expected);
  });

  it.each([
    ["corroder", []],
    ["net-mercur", EVERY_RUNNER_USE],
    ["mystic-maemi", ["play a run event", "play another event"]],
    ["miss-bones", ["trash an installed asset", "trash an installed upgrade"]],
    ["ice-analyzer", ["install an icebreaker", "install a virus"]],
    ["open-market", ["install a connection", "install a job"]],
    [
      "paladin-poemu",
      [
        "install an icebreaker",
        "install a virus",
        "install hardware",
        "install a job",
        "install another resource",
      ],
    ],
    [
      "urban-art-vernissage",
      [
        "install an icebreaker",
        "install a virus",
        "install hardware",
        "install a connection",
        "install a job",
        "install another resource",
      ],
    ],
    ["trickster-taka", []],
    ["ghost-runner", []],
  ] as const)("hosted credits on %s, with no run", (defId, expected) => {
    const s = runnerBoard(defId, "hosted");
    expect(covered(s, "runner", RUNNER_USES)).toEqual(expected);
  });

  it("during a run, Trickster Taka's credits pay for using programs and Ghost Runner's for anything", () => {
    const during = (defId: string) =>
      covered(
        startRun(runnerBoard(defId, "hosted"), "rd", "movement", null),
        "runner",
        RUNNER_USES,
      );
    expect(during("trickster-taka")).toEqual([
      "use a fracter",
      "use a decoder",
      "use a killer",
      "use a virus",
    ]);
    expect(during("ghost-runner")).toEqual(EVERY_RUNNER_USE);
  });

  /** Bahia Bands played on `server`, its 4 credits placed, `defId` installed. */
  function bahiaBands(defId: string, server: "hq" | "rd"): GameState {
    let s = runnerBoard(defId, "recurring");
    s.cards["paying"]!.recurringCredits = 0;
    putCard(s, "bahia-bands", "runner:grip", { id: "bahia" });
    placeMark(s, "rd", s.runner.identityId);
    s = act(s, { type: "play_event", cardId: "bahia", serverId: server });
    s = walk(s, (now) => now.pendingChoice !== null);
    s = act(s, optionFor(s, "Bahia Bands"));
    s = act(s, { type: "choose_option", optionId: "bank-trash-credits" });
    return act(s, { type: "choose_option", optionId: "draw2" });
  }

  it("the 4 credits Bahia Bands places on itself pay any trash cost, a card in HQ included (CR 1.10.4b)", () => {
    const s = bahiaBands("corroder", "hq");
    expect(covered(s, "runner", RUNNER_USES, 4)).toEqual([
      "trash an installed asset",
      "trash an installed upgrade",
      "trash an asset in HQ",
    ]);
  });

  it("Bahia Bands' credits pay nothing in the breach of HQ that Virtuoso adds when the run ends (CR 9.10.1)", () => {
    const s = walk(
      bahiaBands("virtuoso", "rd"),
      (now) => now.run?.isPostRunBreach === true,
    );
    expect(s.cards["bahia"]!.hostedCredits).toBe(4);
    expect(covered(s, "runner", RUNNER_USES, 4)).toEqual([]);
  });

  it("Bahia Bands' credits pay nothing in the run Doppelgänger gives when the run ends (CR 9.10.1)", () => {
    const s = act(
      walk(
        bahiaBands("doppelganger", "hq"),
        (now) => now.pendingChoice !== null,
      ),
      { type: "choose_option", optionId: "run:hq" },
    );
    expect(s.run?.runSourceId).toBe("paying");
    expect(s.cards["bahia"]!.hostedCredits).toBe(4);
    expect(covered(s, "runner", RUNNER_USES, 4)).toEqual([]);
  });

  it("Bahia Bands' credits pay nothing while there is no run (CR 9.10.1)", () => {
    const s = runnerBoard("corroder", "recurring");
    s.cards["paying"]!.recurringCredits = 0;
    const bahia = putCard(s, "bahia-bands", "runner:play-area", {
      id: "bahia",
    });
    bahia.hostedCredits = 4;
    // What its own ability says they may pay for.
    bahia.hostedCreditsSpendFor = ["trash"];
    expect(covered(s, "runner", RUNNER_USES, 4)).toEqual([]);
  });

  it("The Twinning gets no counter for credits spent from Bahia Bands, which is not installed (The Twinning ruling; CR 3.7.1)", () => {
    const s = bahiaBands("the-twinning", "hq");
    s.runner.credits = 0;
    const paid = spendCredits(
      s,
      "runner",
      2,
      RUNNER_USES["trash an asset in HQ"]!,
    );
    expect(paid).toBe(true);
    expect(s.cards["bahia"]!.hostedCredits).toBe(2);
    expect(s.cards["paying"]!.powerCounters ?? 0).toBe(0);
  });

  it("Omni-drive's and Flame-out's credits pay for using the program they host only", () => {
    for (const [defId, field] of [
      ["omni-drive", "recurring"],
      ["flame-out", "hosted"],
    ] as const) {
      const s = runnerBoard(defId, field);
      hostCard(s, "leprechaun", "paying", {
        id: "hosted-one",
        installed: true,
      });
      expect(covered(s, "runner", RUNNER_USES)).toEqual([]);
      expect(
        covered(s, "runner", {
          "use it": { for: "use", cardId: "hosted-one" },
          "install it": { for: "install", cardId: "hosted-one" },
        }),
      ).toEqual(["use it"]);
    }
  });
});

/** Every payment a Corp card's credits are asked about; "here" is the paying card's server. */
const CORP_USES: Record<string, CreditUse> = {
  "rez ice here": { for: "rez", cardId: "ice-here" },
  "rez ice elsewhere": { for: "rez", cardId: "ice-there" },
  "rez an asset here": { for: "rez", cardId: "asset-here" },
  "rez an asset elsewhere": { for: "rez", cardId: "asset-there" },
  "rez an upgrade here": { for: "rez", cardId: "upgrade-here" },
  "advance ice here": { for: "advance", cardId: "ice-here" },
  "advance ice elsewhere": { for: "advance", cardId: "ice-there" },
  "advance an asset here": { for: "advance", cardId: "asset-here" },
  "advance an asset elsewhere": { for: "advance", cardId: "asset-there" },
  "install ice here": {
    for: "install",
    cardId: "enigma-1",
    serverId: "remote-1",
  },
  "install ice elsewhere": {
    for: "install",
    cardId: "enigma-1",
    serverId: "hq",
  },
  "install an asset here": {
    for: "install",
    cardId: "pad-campaign-1",
    serverId: "remote-1",
  },
  "play an operation": { for: "play", cardId: "hedge-fund-1" },
  "raise a trace": { for: "trace" },
  "use the ice here": { for: "use", cardId: "ice-here" },
  "anything else": { for: "other" },
};

/** A remote and a second one, each with ice and an asset, with `defId` rezzed in the first and holding 2 credits. */
function corpBoard(defId: string, field: "recurring" | "hosted"): GameState {
  const s = newGame({ hq: ["enigma", "pad-campaign", "hedge-fund"] });
  const here = newRemote(s);
  const there = newRemote(s);
  expect(here).toBe("remote-1");
  putCard(s, "ice-wall", `server:${here}:ice`, { id: "ice-here" });
  putCard(s, "ice-wall", `server:${there}:ice`, { id: "ice-there" });
  putCard(s, "pad-campaign", `server:${here}:root`, { id: "asset-here" });
  putCard(s, "pad-campaign", `server:${there}:root`, { id: "asset-there" });
  putCard(s, "heinlein-grid", `server:${here}:root`, { id: "upgrade-here" });
  const card = putCard(s, defId, `server:${here}:root`, { id: "paying" });
  card.rezzed = true;
  card.faceup = true;
  card.recurringCredits = field === "recurring" ? 2 : 0;
  card.hostedCredits = field === "hosted" ? 2 : 0;
  return s;
}

describe("What a Corp card's credits pay for", () => {
  const EVERY_REZ = [
    "rez ice here",
    "rez ice elsewhere",
    "rez an asset here",
    "rez an asset elsewhere",
    "rez an upgrade here",
  ];
  const EVERY_ADVANCE = [
    "advance ice here",
    "advance ice elsewhere",
    "advance an asset here",
    "advance an asset elsewhere",
  ];
  const EVERY_INSTALL = [
    "install ice here",
    "install ice elsewhere",
    "install an asset here",
  ];

  it.each([
    ["mumba-temple", EVERY_REZ],
    ["dedicated-server", ["rez ice here", "rez ice elsewhere"]],
    ["khondi-plaza", ["rez ice here"]],
    ["mahkota-langit-grid", ["rez ice here", "rez an asset here"]],
    ["simone-diego", ["advance ice here", "advance an asset here"]],
    ["dedicated-technician-team", ["install ice here"]],
    ["the-root", [...EVERY_REZ, ...EVERY_ADVANCE, ...EVERY_INSTALL]],
    ["primary-transmission-dish", ["raise a trace"]],
  ] as const)("recurring credits on %s", (defId, expected) => {
    expect(covered(corpBoard(defId, "recurring"), "corp", CORP_USES)).toEqual(
      expected,
    );
  });

  it("Cybersand Harvester's hosted credits pay for installs", () => {
    expect(
      covered(corpBoard("cybersand-harvester", "hosted"), "corp", CORP_USES),
    ).toEqual(EVERY_INSTALL);
  });

  it("Because We Built It's credit pays for advancing any ice, until the identity's ability is blanked", () => {
    const s = newGame({
      hq: ["enigma", "pad-campaign", "hedge-fund"],
      corpIdentity: "weyland-consortium-because-we-built-it",
      grip: ["employee-strike"],
    });
    const remote = newRemote(s);
    putCard(s, "ice-wall", `server:${remote}:ice`, { id: "ice-here" });
    putCard(s, "pad-campaign", `server:${remote}:root`, { id: "asset-here" });
    s.cards[s.corp.identityId]!.recurringCredits = 2;
    const uses = Object.fromEntries(
      Object.entries(CORP_USES).filter(([name]) => !name.endsWith("elsewhere")),
    );
    expect(covered(s, "corp", uses)).toEqual(["advance ice here"]);
    const blanked = play(toRunnerAction(s), "employee-strike-1");
    blanked.cards[s.corp.identityId]!.recurringCredits = 2;
    expect(covered(blanked, "corp", uses)).toEqual([]);
  });
});

describe("A cost paid by the player whose card it is not (CR 1.10.4b)", () => {
  it("Mantle pays for using your own hardware, not for what a Corp card asks", () => {
    const s = runnerBoard("mantle", "recurring");
    expect(creditUseOf(s, "paying")).toEqual({ for: "use", cardId: "paying" });
    const pool = creditsAvailable(s, "runner", { for: "other" });
    expect(creditsAvailable(s, "runner", creditUseOf(s, "paying"))).toBe(
      pool + s.cards.paying!.recurringCredits!,
    );
    expect(
      creditsAvailable(s, "runner", creditUseOf(s, "pad-campaign-1")),
    ).toBe(pool);
  });
});

describe("Two payments, one after the other (CR 1.10.4b, 1.16.1)", () => {
  const TRASH = { for: "trash", cardId: "heinlein-grid-1" } as const;
  const OTHER = { for: "other" } as const;

  it("credits only the first may use go to it, and the rest is left for the second", () => {
    // Miss Bones' 2 credits trash installed cards; Net Mercur's 1 and the
    // pool's 3 pay for anything: 6 in all, 4 of them for the second payment.
    const s = runnerBoard("miss-bones", "hosted");
    putCard(s, "net-mercur", "runner:installed").hostedCredits = 1;
    s.runner.credits = 3;
    const left = (first: number) =>
      [0, 1, 2, 3, 4, 5].filter((second) =>
        canSpendAfter(
          s,
          "runner",
          { amount: first, use: TRASH },
          second,
          OTHER,
        ),
      ).length - 1;
    expect([0, 2, 3, 6].map(left)).toEqual([4, 4, 3, 0]);
    expect(
      canSpendAfter(s, "runner", { amount: 7, use: TRASH }, 0, OTHER),
    ).toBe(false);
  });

  it("the bad publicity fund and the pool are counted apart (CR 10.6.2)", () => {
    const s = startRun(
      runnerBoard("mantle", "recurring"),
      "rd",
      "movement",
      null,
    );
    s.cards["paying"]!.recurringCredits = 0;
    s.badPublicityFund = 1;
    s.runner.credits = 3;
    const first = { amount: 2, use: OTHER };
    expect(canSpendAfter(s, "runner", first, 2, OTHER)).toBe(true);
    expect(canSpendAfter(s, "runner", first, 3, OTHER)).toBe(false);
  });
});

describe("Keiko: credits spent from an installed companion (CR 1.10.4d)", () => {
  /** What the Runner gains, with Keiko installed, by paying 1 with `defId`'s credits. */
  function gained(defId: string, use: CreditUse, times = 1): number {
    const s = runnerBoard(defId, "hosted");
    putCard(s, "keiko", "runner:installed", { id: "keiko" });
    s.runner.credits = 0;
    for (let n = 0; n < times; n++) {
      s.runner.credits = 0;
      expect(spendCredits(s, "runner", 1, use)).toBe(true);
    }
    expect(s.cards["paying"]!.hostedCredits).toBe(2 - times);
    return s.runner.credits;
  }

  it("a companion's credits gain 1, the first time each turn only", () => {
    const use = RUNNER_USES["play a run event"]!;
    expect(gained("mystic-maemi", use)).toBe(1);
    expect(gained("mystic-maemi", use, 2)).toBe(0);
  });

  it("control: the credits of a card that is no companion gain nothing", () => {
    expect(gained("net-mercur", RUNNER_USES["play a run event"]!)).toBe(0);
  });

  it("control: nor do those of a card with no subtype at all", () => {
    const s = runnerBoard("multithreader", "recurring");
    putCard(s, "keiko", "runner:installed", { id: "keiko" });
    s.runner.credits = 0;
    expect(spendCredits(s, "runner", 1, RUNNER_USES["use a killer"]!)).toBe(
      true,
    );
    expect(s.runner.credits).toBe(0);
  });
});

describe("The Twinning: credits spent from an installed card on a trash cost (CR 1.10.4d)", () => {
  it.each([
    ["scrubber", "recurring"],
    ["miss-bones", "hosted"],
  ] as const)(
    "gets its counter when the 2 credits on %s pay to trash an accessed card",
    (defId, field) => {
      let s = runnerBoard(defId, field);
      putCard(s, "the-twinning", "runner:installed", { id: "twinning" });
      s = runToAccess(s, serverOf(s, "pad-campaign-1"), "pad-campaign-1");
      s.runner.credits = 2;
      s = takeListed(s, {
        type: "trash_accessed",
        cardId: "pad-campaign-1",
      }).state;
      expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:archives");
      const card = s.cards["paying"]!;
      expect((card.recurringCredits ?? 0) + (card.hostedCredits ?? 0)).toBe(0);
      expect(s.runner.credits).toBe(0);
      expect(s.cards["twinning"]!.powerCounters).toBe(1);
    },
  );
});

describe("The Twinning: credits spent from an installed card on a program's ability (CR 1.10.4d)", () => {
  it("gets its counter when the credits on Multithreader pay for Atman's power counters", () => {
    const s = runnerBoard("multithreader", "recurring");
    putCard(s, "the-twinning", "runner:installed", { id: "twinning" });
    putCard(s, "atman", "runner:installed", { id: "atman" });
    s.runner.credits = 0;
    const done = evalEffect(
      { state: s, sourceId: "atman" },
      {
        op: "do",
        action: { kind: "spend_credits_place_power_counters", amount: 2 },
      },
    );
    expect(done.ok).toBe(true);
    expect(s.cards["paying"]!.recurringCredits).toBe(0);
    expect(s.cards["atman"]!.powerCounters).toBe(2);
    expect(s.cards["twinning"]!.powerCounters).toBe(1);
  });
});

describe("Miss Bones: when it is empty, trash it", () => {
  it("is trashed once its last credit is spent, and not before", () => {
    const s = runnerBoard("miss-bones", "hosted");
    s.runner.credits = 0;
    s.cards["paying"]!.hostedCredits = 0;
    loadCounters(s, s.cards["paying"]!, "hostedCredits", 2);
    const use = { for: "trash", cardId: "heinlein-grid-1" } as const;
    expect(spendCredits(s, "runner", 1, use)).toBe(true);
    checkpointAfterInstruction(s, "test");
    expect(s.cards["paying"]!.zone).toBe("runner:installed");
    expect(spendCredits(s, "runner", 1, use)).toBe(true);
    checkpointAfterInstruction(s, "test");
    expect(s.cards["paying"]!.zone).toBe("runner:heap");
  });
});

describe("The run event in the play area (CR 1.8.3a, 8.6.5)", () => {
  it("is the active one until it leaves", () => {
    const run = toRunnerAction(newGame({ grip: ["overclock"] }));
    const s = act(run, {
      type: "play_event",
      cardId: "overclock-1",
      serverId: "hq",
    });
    const id = s.playedRunEventId!;
    expect(activeRunEvent(s)?.id).toBe(id);
    moveCard(s, id, "runner:heap");
    expect(activeRunEvent(s)).toBeNull();
  });
});
