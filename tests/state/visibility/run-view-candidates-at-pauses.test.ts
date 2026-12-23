/**
 * What the run shown to a seat says of the candidates for access while the
 * breach, or the accesses made instead of one, stops for something else.
 *
 * - CR 7.3.5, 7.3.5b: the random access limit is counted as the breach
 *   begins, with what "access additional cards" adds. Until then R&D has no
 *   candidate to show.
 * - CR 7.4.7a: while the limit is not reached, the topmost eligible card of
 *   the deck is a candidate, during a forced encounter too.
 * - CR 7.1.10: Counter Surveillance's accesses follow the rules for breaching
 *   the server without being a breach.
 * - CR 10.2.2b: what a seat is shown must not tell it which hidden card moved.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  CR,
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
  occurCheckpoint,
} from "../../../src/index.js";
import { HQ_RANDOM_CANDIDATE } from "../../../src/state/access/candidateZones.js";
import type { GameState } from "../../../src/index.js";
import { moveCard } from "../../../src/state/zones.js";
import { trashCard } from "../../../src/state/hostingAndTrash/trash.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { putCard } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";
import {
  must,
  optionIds,
  paidAbility,
  pick,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SEATS = ["corp", "runner", "spectator"] as const;
const ICE_WALL = "ice-wall-1";
const ERRAND_BOY = "errand-boy-1";
const BOOMERANG = "boomerang-1";
const GANKED = "ganked-1";
const SURVEILLANCE = "counter-surveillance-1";
const UPGRADE = "simone-diego-1";

const offers = (s: GameState): string[] =>
  legalActions(s).flatMap((a) => (a.type === "access_card" ? [a.cardId] : []));

const choosing = (s: GameState) => !s.pendingChoice && offers(s).length > 0;

const encountering = (s: GameState, iceId: string) =>
  s.run !== null &&
  engineIdView(s, "corp").run!.encounter?.iceId === iceId &&
  !s.pendingChoice;

/** For each seat, how many candidates its run shows and the zones noted. */
const shown = (s: GameState) =>
  SEATS.map((seat) => {
    const run = getPublicView(s, seat).run!;
    return {
      candidates: run.accessCandidates.length,
      zones: (run.accessCandidateZones ?? []).map((e) => e.zone),
    };
  });

const everySeat = (candidates: number, zones: string[]) =>
  SEATS.map(() => ({ candidates, zones }));

describe("a breach of R&D stops for Mercury before its accesses are counted (CR 7.3.5b)", () => {
  it("no seat is shown a candidate while the Runner decides whether to access 1 more; after that each is shown the deck's (CR 7.4.1c)", () => {
    let s = endTurn(
      newGame({
        rd: Array(6).fill("pad-campaign"),
        runnerIdentity: "mercury-chrome-libertador",
      }),
    );
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = walk(s, (x) => x.timingKey === "breach.begin" && !!x.pendingChoice, {
      answer: (x) => optionIds(x)[0],
    });
    expect(s.pendingChoice!.sourceId).toBe(s.runner.identityId);
    expect(shown(s)).toEqual(everySeat(0, []));
    s = must(s, { type: "choose_option", optionId: optionIds(s)[0]! });
    s = walk(s, choosing);
    expect(shown(s)).toEqual(everySeat(1, ["corp:rd"]));
  });
});

describe("Counter Surveillance's accesses of R&D stop for an encounter Ganked! forces (CR 7.1.10)", () => {
  /** The Runner, accessing 2 cards, meets Errand Boy from the first. */
  function forcedEncounter(): GameState {
    let s = newGame({
      hq: ["ice-wall", "errand-boy"],
      // The first card is the Corp's mandatory draw.
      rd: ["hedge-fund", "ganked", ...Array(6).fill("pad-campaign")],
      grip: ["boomerang", "counter-surveillance"],
    });
    s.corp.credits = 20;
    s.runner.credits = 20;
    s.runner.tags = 2;
    s = corpInstall(s, ICE_WALL, { ice: "rd" });
    s = corpInstall(s, ERRAND_BOY, { ice: "rd" });
    s = runnerInstall(endTurn(s), BOOMERANG);
    s = pick(s, `chosen-ice:${ICE_WALL}`);
    s = runnerInstall(s, SURVEILLANCE);
    s = act(s, {
      type: "use_paid_ability",
      cardId: SURVEILLANCE,
      abilityId: "counter-surveillance-run",
    });
    s = pick(s, "run:rd");
    s = walk(
      s,
      (x) => encountering(x, ICE_WALL) && !!paidAbility(x, BOOMERANG),
      { rez: [ICE_WALL, ERRAND_BOY], answer: onTheWay },
    );
    s = must(s, paidAbility(s, BOOMERANG)!);
    s = walk(s, choosing, { answer: onTheWay });
    expect(offers(s)).toEqual([GANKED]);
    s = pick(
      must(s, { type: "access_card", cardId: GANKED }),
      "trash-encounter",
    );
    return walk(s, (x) => encountering(x, ERRAND_BOY), { answer: onTheWay });
  }

  /** The answers on the way that the tests are not about. */
  function onTheWay(s: GameState): string | undefined {
    const ids = optionIds(s);
    if (ids.includes("bypass")) return "decline";
    return (
      ids.find((id) =>
        /^errand-gain|^access:2$|^ganked-encounter:errand-boy/.test(id),
      ) ??
      s.pendingChoice!.options.find((o) => o.label === "Counter Surveillance")
        ?.id
    );
  }

  it("during the encounter each seat is still shown the next card of the deck as a candidate, and it is offered after (CR 7.4.7a)", () => {
    const s = forcedEncounter();
    expect(shown(s)).toEqual(everySeat(1, ["corp:rd"]));
    expect(offers(walk(s, choosing, { answer: onTheWay }))).toEqual([
      "pad-campaign-1",
    ]);
  });

  it("once the accesses are made they are over: as the run ends no seat is shown a candidate (CR 7.1.10)", () => {
    let s = walk(forcedEncounter(), choosing, { answer: onTheWay });
    s = must(s, { type: "access_card", cardId: "pad-campaign-1" });
    s = walk(s, (x) => optionIds(x).includes(`shuffle-heap:${BOOMERANG}`));
    expect(shown(s)).toEqual(everySeat(0, []));
    expect(s.run!.accessesInsteadOfBreach).toBe(false);
  });
});

describe("a breach of HQ with an upgrade in the root (CR 7.3.4a, 7.4.1a)", () => {
  /** The Runner may choose the upgrade, or a random card of HQ. */
  function breachOfHq(): GameState {
    let s = newGame({ hq: ["simone-diego", "hedge-fund"] });
    s = endTurn(corpInstall(s, UPGRADE, { root: "hq" }));
    return walk(act(s, { type: "basic_run", serverId: "hq" }), choosing);
  }

  it("the random card has no zone noted: only the upgrade's is shown", () => {
    const s = breachOfHq();
    expect(offers(s)).toHaveLength(2);
    expect(shown(s)).toEqual(everySeat(2, ["server:hq:root"]));
  });

  it("when the last card of HQ the Runner has not seen leaves during the access of the upgrade, the candidates shown do not change: they would show that it was not the one seen (CR 10.2.2b)", () => {
    let s = newGame({
      hq: ["simone-diego", "hedge-fund", "ice-wall"],
      grip: ["hq-interface"],
    });
    s = endTurn(corpInstall(s, UPGRADE, { root: "hq" }));
    for (const id of s.corp.hand.filter((x) => !/^hedge|^ice-w/.test(x))) {
      trashCard(s, id, { by: "corp" });
    }
    expect(s.corp.hand).toHaveLength(2);
    s = runnerInstall(s, "hq-interface-1");
    s = walk(act(s, { type: "basic_run", serverId: "hq" }), choosing);
    const result = applyAction(s, {
      type: "access_card",
      cardId: HQ_RANDOM_CANDIDATE,
    });
    if (!result.ok) throw new Error(result.error);
    const seen = result.accessedCardId!;
    s = walk(result.state, choosing);
    s = must(s, { type: "access_card", cardId: UPGRADE });
    const before = shown(s);
    expect(before.map((x) => x.candidates)).toEqual([1, 1, 1]);
    trashCard(
      s,
      s.corp.hand.find((id) => id !== seen)!,
      { by: "corp" },
    );
    expect(s.corp.hand).toEqual([seen]);
    expect(shown(s)).toEqual(before);
  });

  it("when the upgrade goes back to HQ, a card enters the root, and the checkpoint stops for the Runner to trash a program, no seat is shown whether it is the same card (CR 1.12.1, 10.2.2b)", () => {
    const shownWhenEnters = (enters: string) => {
      const s = breachOfHq();
      const checkpoint = () =>
        occurCheckpoint(
          s,
          "instruction",
          "a card moved",
          [CR.checkpointCardEnteringRoot],
          "test",
        );
      moveCard(s, UPGRADE, "corp:hq");
      checkpoint();
      moveCard(s, enters, "server:hq:root");
      // 5 memory used of 4: the Runner chooses what to trash (CR 10.3.1e).
      for (let i = 0; i < 5; i++) putCard(s, "corroder", "runner:installed");
      checkpoint();
      expect(optionIds(s)).toHaveLength(5);
      expect(s.cards[enters]!.zone).toBe("server:hq:root");
      return shown(s);
    };
    // HQ's random card is the only candidate until the Runner declares.
    expect(shownWhenEnters(UPGRADE)).toEqual(everySeat(1, []));
    expect(shownWhenEnters("hedge-fund-1")).toEqual(everySeat(1, []));
  });
});
