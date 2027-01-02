/**
 * How many counters are on each card is told to every viewer, written from
 * the Comprehensive Rules and the printed text alone.
 *
 * - CR 1.9.1: counters "track various resources, effects, and statuses of
 *   players and their cards". CR 1.9.5 lists them, among them advancement,
 *   virus, power, credit and bad publicity counters.
 * - CR 10.2.3a: open information is "any information about the game, game
 *   state, cards, or abilities that is available to both players".
 *   CR 10.2.3b: it "cannot be hidden from an opponent".
 * - CR 9.5.5: when a [trash] ability refers to counters hosted on its
 *   source, they are set aside as the cost is paid and "are still considered
 *   'hosted' for purposes of this ability" until it finishes resolving; then
 *   they go back to the bank.
 * - CR 4.6.3, 10.2.2a: a facedown card's face is hidden; that does not hide
 *   the counters on it.
 *
 * No test names a field of the view. Each reaches a position by legal moves
 * and compares a viewer's view of it with the view of a copy that has one
 * more of those counters: a view that tells how many there are differs. The
 * copy is only measured, never played on. The open choice is left out of the
 * comparison: its options may say a number, but they are not the position.
 *
 * Earthrise Hotel, Public Support, Imp in the rig and a scored agenda are in
 * tests/state/counters/area-12-placing.test.ts.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { placeCounters } from "../../../src/state/counters/counters.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  takeOffer,
  toCorpAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { walk } from "../../helpers/walk.js";

const VIEWERS: readonly Viewer[] = ["corp", "runner", "spectator"];
const STUDIO = "full-immersion-recstudio-1";
const NGO = "ngo-front-1";
const VAULT = "sealed-vault-1";
const WALL = "ice-wall-1";

type CardCounter =
  "powerCounters" | "virusCounters" | "advancementCounters" | "hostedCredits";

/** A viewer's view without the open choice. */
const viewText = (s: GameState, viewer: Viewer) =>
  JSON.stringify({ ...getPublicView(s, viewer), pendingChoice: null });

/** The viewers whose view is the same after `addOne` adds one counter to a copy. */
function notTold(s: GameState, addOne: (copy: GameState) => void): Viewer[] {
  const more = structuredClone(s);
  addOne(more);
  return VIEWERS.filter((v) => viewText(s, v) === viewText(more, v));
}

/** `notTold` for the counters on one card, which holds `n` of them now. */
function notToldOn(
  s: GameState,
  cardId: string,
  counter: CardCounter,
  n: number,
): Viewer[] {
  const has = s.cards[cardId]![counter] ?? 0;
  if (has !== n) throw new Error(`setup: ${cardId} has ${has}, not ${n}`);
  return notTold(s, (copy) => {
    copy.cards[cardId]![counter] = n + 1;
  });
}

type SetAside =
  | "resolvingSetAsideCredits"
  | "resolvingSetAsidePower"
  | "resolvingSetAsideVirus"
  | "resolvingSetAsideAdvancements";

/** `notTold` for the `n` counters a [trash] ability set aside, its choice open. */
function notToldAside(s: GameState, where: SetAside, n: number): Viewer[] {
  if (!s.pendingChoice) throw new Error("setup: no choice is open");
  const has = s[where]?.count;
  if (has !== n) throw new Error(`setup: ${has} set aside, not ${n}`);
  return notTold(s, (copy) => {
    copy[where]!.count = n + 1;
  });
}

const use = (cardId: string, abilityId: string): Action => ({
  type: "use_paid_ability",
  cardId,
  abilityId,
});
const installOn = (cardId: string, hostId: string): Action => ({
  type: "basic_install",
  cardId,
  destination: { kind: "host_card", hostId },
});

/** The Corp's turn 1 with these cards; credits are set, what cards cost is not the question. */
function corpTurn(hq: string[], grip: string[] = []): GameState {
  const s = newGame({ corpIdentity: "nbn-making-news", hq, grip });
  s.corp.credits = 20;
  return s;
}

/** The Runner's turn 1, with credits set for the same reason. */
function runnerTurn(grip: string[], s: GameState = corpTurn([], grip)) {
  s = endTurn(s);
  s.runner.credits = 20;
  return s;
}

/** Full Immersion RecStudio rezzed in a new remote, with `cardId` installed on it. */
function onStudio(defId: string): GameState {
  let s = corpTurn(["full-immersion-recstudio", defId]);
  s = rez(corpInstall(s, STUDIO, "new"), STUDIO);
  return act(s, installOn(`${defId}-1`, STUDIO));
}

/** The Runner has run HQ into this ice, which the Corp rezzed, and the run is over. */
function afterRunInto(defId: string): GameState {
  const ice = `${defId}-1`;
  const s = runnerTurn([], corpInstall(corpTurn([defId]), ice, { ice: "hq" }));
  return walk(act(s, { type: "basic_run", serverId: "hq" }), (x) => !x.run, {
    rez: [ice],
    // Knowledge Seeker arranges R&D: the order does not matter here.
    answer: (x) => x.pendingChoice!.options[0]!.id,
  });
}

describe("every viewer is told how many counters are on a card, wherever it is (CR 1.9.1, 10.2.3a)", () => {
  it("power counters on Corroder, hosted on Personal Workshop and not installed (CR 1.9.5h)", () => {
    let s = runnerTurn(["personal-workshop", "corroder"]);
    s = runnerInstall(s, "personal-workshop-1");
    s = act(s, use("personal-workshop-1", "personal-workshop-host"));
    s = takeOffer(s, "Corroder");
    // As many as Corroder's install cost, 2.
    expect(notToldOn(s, "corroder-1", "powerCounters", 2)).toEqual([]);
  });

  it("the advancement counter on facedown NGO Front, installed on Full Immersion RecStudio (CR 1.9.5f, 4.6.3)", () => {
    const s = advance(onStudio("ngo-front"), NGO);
    expect(notToldOn(s, NGO, "advancementCounters", 1)).toEqual([]);
  });

  it("the virus counter on Botulus, hosted on a piece of ice (CR 1.9.5g)", () => {
    const board = corpInstall(corpTurn(["ice-wall"], ["botulus"]), WALL, {
      ice: "hq",
    });
    const s = act(runnerTurn([], board), {
      type: "basic_install",
      cardId: "botulus-1",
      destination: { kind: "host_ice", iceId: WALL },
    });
    expect(notToldOn(s, "botulus-1", "virusCounters", 1)).toEqual([]);
  });

  it("the virus counters on Imp, hosted on Scheherazade (CR 1.9.5g)", () => {
    let s = runnerTurn(["scheherazade", "imp"]);
    s = runnerInstall(s, "scheherazade-1");
    // Scheherazade's and Imp's "when you install" abilities: Imp's first.
    s = takeOffer(act(s, installOn("imp-1", "scheherazade-1")), "Imp");
    expect(notToldOn(s, "imp-1", "virusCounters", 2)).toEqual([]);
  });

  it("the power counters on Envelopment, a rezzed piece of ice (CR 1.9.5h)", () => {
    const s = afterRunInto("envelopment");
    expect(notToldOn(s, "envelopment-1", "powerCounters", 4)).toEqual([]);
  });

  it("the power counter on Cold Site Server, a rezzed upgrade (CR 1.9.5h)", () => {
    const SITE = "cold-site-server-1";
    let s = corpTurn(["cold-site-server"]);
    s = rez(corpInstall(s, SITE, { root: "rd" }), SITE);
    s = act(s, use(SITE, "cold-site-power"));
    expect(notToldOn(s, SITE, "powerCounters", 1)).toEqual([]);
  });

  it("the virus counter on Knowledge Seeker, a Corp card (CR 1.9.5g)", () => {
    const s = afterRunInto("knowledge-seeker");
    expect(notToldOn(s, "knowledge-seeker-1", "virusCounters", 1)).toEqual([]);
  });

  it("control: the credits on Launch Campaign, installed on Full Immersion RecStudio (CR 1.9.5a)", () => {
    const s = rez(onStudio("launch-campaign"), "launch-campaign-1");
    expect(notToldOn(s, "launch-campaign-1", "hostedCredits", 6)).toEqual([]);
  });

  it("control: the advancement counter on facedown NGO Front in a remote server (CR 1.9.5f, 4.6.3)", () => {
    const s = advance(corpInstall(corpTurn(["ngo-front"]), NGO, "new"), NGO);
    expect(notToldOn(s, NGO, "advancementCounters", 1)).toEqual([]);
  });
});

/** Sealed Vault rezzed with `stored` credits moved to it, and 6 left in the pool. */
function vaultWith(stored: number): GameState {
  let s = corpTurn(["sealed-vault"]);
  s = rez(corpInstall(s, VAULT, "new"), VAULT);
  // Set directly, so the pool is 6 however many credits are stored: 1 pays
  // for the ability that stores them.
  s.corp.credits = 7 + stored;
  s = act(s, use(VAULT, "sealed-vault-store"));
  s = takeOffer(s, `Store ${stored}¢`);
  if (s.corp.credits !== 6) throw new Error("setup: the pool is not 6");
  return s;
}

describe("every viewer is told how many counters a [trash] ability set aside while its choice is open (CR 9.5.5, 10.2.3a)", () => {
  it("the 3 credits of Sealed Vault, while the Corp chooses how many to take", () => {
    const s = act(vaultWith(3), use(VAULT, "sealed-vault-take-trash"));
    expect(notToldAside(s, "resolvingSetAsideCredits", 3)).toEqual([]);
  });

  it("the 2 power counters of DaVinci, while the Runner chooses a card to install", () => {
    let s = runnerInstall(runnerTurn(["davinci"]), "davinci-1");
    for (let run = 0; run < 2; run++) {
      s = passRun(act(s, { type: "basic_run", serverId: "archives" }));
    }
    // The default grip has Marjanah, which costs 0, so there is a card to choose.
    s = act(s, use("davinci-1", "davinci-install"));
    expect(notToldAside(s, "resolvingSetAsidePower", 2)).toEqual([]);
  });

  it("the virus counter of Incubator, while the Runner chooses a program to move it to", () => {
    let s = runnerTurn(["incubator", "imp", "cache"]);
    for (const id of ["incubator-1", "imp-1", "cache-1"]) {
      s = runnerInstall(s, id);
    }
    s = act(endTurn(endTurn(s)), use("incubator-1", "incubator-move"));
    expect(notToldAside(s, "resolvingSetAsideVirus", 1)).toEqual([]);
  });

  it("the advancement counter of Reconstruction Contract, while the Corp chooses where to move it", () => {
    const CONTRACT = "reconstruction-contract-1";
    let s = corpTurn(
      ["reconstruction-contract", "ice-wall", "scorched-earth"],
      Array<string>(5).fill("sure-gamble"),
    );
    s = rez(corpInstall(s, CONTRACT, "new"), CONTRACT);
    s = corpInstall(s, WALL, { ice: "hq" });
    s = toCorpAction(endTurn(s));
    // Set directly: how the Runner was tagged is not the question.
    s.runner.tags = 1;
    s = takeOffer(play(s, "scorched-earth-1"), "accept");
    s = act(s, use(CONTRACT, "reconstruction-move"));
    expect(notToldAside(s, "resolvingSetAsideAdvancements", 1)).toEqual([]);
  });

  it("control: once the choice is made, no viewer is told how many credits Sealed Vault had (CR 9.5.5)", () => {
    /** The Corp used the ability, took 1 credit, and it finished resolving. */
    const finished = (stored: number) =>
      takeOffer(
        act(vaultWith(stored), use(VAULT, "sealed-vault-take-trash")),
        "Take 1¢",
      );
    const three = finished(3);
    const four = finished(4);
    expect([three.corp.credits, four.corp.credits]).toEqual([7, 7]);
    for (const viewer of VIEWERS) {
      expect(getPublicView(four, viewer), viewer).toEqual(
        getPublicView(three, viewer),
      );
    }
  });
});

describe("every viewer is told how many bad publicity the Corp has (CR 1.9.5d, 10.2.3a)", () => {
  it("the 1 bad publicity taken for scoring Hostile Takeover", () => {
    const s = installAndScore(
      corpTurn(["hostile-takeover"]),
      "hostile-takeover-1",
    );
    if (s.corp.badPublicity !== 1) throw new Error("setup: not 1");
    expect(
      notTold(s, (copy) => {
        copy.corp.badPublicity = 2;
      }),
    ).toEqual([]);
  });

  it("1 more than they took while Corporate Scandal says so (CR 1.9.4)", () => {
    const scored = installAndScore(
      corpTurn(["hostile-takeover"], ["corporate-scandal"]),
      "hostile-takeover-1",
    );
    const s = act(runnerTurn([], scored), {
      type: "play_event",
      cardId: "corporate-scandal-1",
    });
    for (const viewer of VIEWERS) {
      expect(getPublicView(scored, viewer).badPublicity).toBe(1);
      expect(getPublicView(s, viewer).badPublicity).toBe(2);
    }
  });
});

describe("every viewer is told the recurring credits left on a card (CR 1.10.5, 10.2.3a)", () => {
  it("the 1 credit on Cyberfeeder, apart from credits that do not recur", () => {
    const s = runnerInstall(runnerTurn(["cyberfeeder"]), "cyberfeeder-1");
    for (const viewer of VIEWERS) {
      expect(engineIdView(s, viewer).counters).toContainEqual({
        cardId: "cyberfeeder-1",
        counters: {
          advancement: 0,
          power: 0,
          virus: 0,
          agenda: 0,
          bad_publicity: 0,
          credit: 0,
        },
        recurringCredits: 1,
      });
    }
  });
});

it("every viewer's list names each type of counter, and only the cards that have any (CR 1.9.5, 10.2.3a)", () => {
  const s = structuredClone(
    corpInstall(corpTurn(["ngo-front", "ice-wall"]), NGO, "new"),
  );
  const none = {
    advancement: 0,
    power: 0,
    virus: 0,
    agenda: 0,
    bad_publicity: 0,
    credit: 0,
  };
  // The 2 recurring credits of the Corp's identity, NBN: Making News.
  const identity = {
    cardId: "nbn-making-news-1",
    counters: none,
    recurringCredits: 2,
  };
  for (const viewer of VIEWERS) {
    expect(engineIdView(s, viewer).counters, `${viewer}, none`).toEqual([
      identity,
    ]);
  }
  for (const type of Object.keys(none) as (keyof typeof none)[]) {
    const one = structuredClone(s);
    placeCounters(one, NGO, type, 1);
    for (const viewer of VIEWERS) {
      expect(engineIdView(one, viewer).counters, `${viewer}, ${type}`).toEqual([
        identity,
        { cardId: NGO, counters: { ...none, [type]: 1 }, recurringCredits: 0 },
      ]);
    }
  }
});

describe("the counters on a facedown card do not tell what the card is (CR 4.6.3, 10.2.2a)", () => {
  /** NGO Front's title and type in a viewer's view, in a root or hosted there. */
  function face(s: GameState, viewer: Viewer) {
    const card = engineIdView(s, viewer)
      .servers.flatMap((server) => server.root)
      .flatMap((c) => [c, ...c.hostedCards])
      .find((c) => c.id === NGO);
    return { title: card?.title, type: card?.type };
  }

  it.each([
    [
      "in a remote server",
      () => corpInstall(corpTurn(["ngo-front"]), NGO, "new"),
    ],
    ["on Full Immersion RecStudio", () => onStudio("ngo-front")],
  ])(
    "control: facedown NGO Front %s with an advancement counter: its title and type are not in the Runner's or a spectator's view, and the Corp sees them",
    (_where, install) => {
      const s = advance(install(), NGO);
      expect(s.cards[NGO]!.advancementCounters).toBe(1);
      for (const viewer of ["runner", "spectator"] as const) {
        expect(face(s, viewer), viewer).toEqual({ title: null, type: null });
        expect(JSON.stringify(getPublicView(s, viewer)), viewer).not.toMatch(
          /ngo.front/i,
        );
      }
      expect(face(s, "corp")).toEqual({ title: "NGO Front", type: "asset" });
    },
  );
});
