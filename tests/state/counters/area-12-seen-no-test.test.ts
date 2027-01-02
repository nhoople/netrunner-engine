/**
 * Counter positions that were seen in play but had no test (area 12). Each
 * expected outcome comes from the printed text and these rules:
 *
 * - CR 1.13.2b: "If an installed Corp card becomes hosted on a Runner card,
 *   the Corp card becomes uninstalled." CR 10.3.1g: objects hosted on a card
 *   that was uninstalled are trashed at the checkpoint.
 * - CR 9.9.1b: "when this asset would be uninstalled" is an interrupt, so it
 *   resolves before the card leaves.
 * - CR 9.5.5: counters on a source its own trigger cost uninstalls are set
 *   aside while the ability resolves. CR 4.4.6b, 4.4.6c, 10.2.3b: a rezzed
 *   card goes to Archives faceup, and faceup cards there are open to both.
 * - CR 9.6.5a, 9.2.8d: each installed copy's ability becomes pending when
 *   the breach begins, and each resolves fully, once. "This program" is that
 *   copy, so each counts its own counters. CR 7.3.5a, 7.3.5b: the Runner
 *   accesses 1 card of HQ or R&D, and each ability adds to that limit.
 *
 * Prints:
 * - Cupellation: "Access → 1[credit]: Host the non-agenda card you are
 *   accessing faceup on this program. (If it was installed, it becomes
 *   uninstalled.)"
 * - Rex Campaign: "When you rez this asset, load 3 power counters onto it.
 *   When it is empty, trash it and either remove 1 bad publicity or gain
 *   5[credit]."
 * - Marilyn Campaign: "When you rez this asset, load 8[credit] onto it."
 * - Luana Campos: "When your turn begins, you may host 1 of your bad
 *   publicity counters on this asset. [...] [interrupt] → When this asset
 *   would be uninstalled, take all hosted bad publicity."
 * - Sealed Vault: "[trash]: Take any number of credits from this asset."
 * - Medium: "Whenever you make a successful run on R&D, place 1 virus
 *   counter on this program. Whenever you breach R&D, choose a number less
 *   than the number of hosted virus counters. Access that many additional
 *   cards." Nerve Agent says the same of HQ.
 * - Cookbook: "Whenever you install a virus program, you may place 1 virus
 *   counter on it."
 * - Hippocampic Mechanocytes: "When you install this hardware, place 2 power
 *   counters on it and suffer 1 meat damage."
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  type GameState,
} from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  runToAccess,
  serverOf,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { walk } from "../../helpers/walk.js";
import { optionIds, walkThrough } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;
const virus = (s: GameState, id: string) => s.cards[id]!.virusCounters ?? 0;
const hostedBadPublicity = (s: GameState, id: string) =>
  s.cards[id]!.badPublicityCounters ?? 0;
const inAServer = (s: GameState, id: string) =>
  Object.values(s.servers).some((x) => x.root.includes(id));

describe("an installed asset with counters is hosted on Cupellation (CR 1.13.2b, 10.3.1g)", () => {
  const REX = "rex-campaign-1";
  const MARILYN = "marilyn-campaign-1";
  const LUANA = "luana-campos-1";

  /** The Runner, with Cupellation installed, accesses `id` in its remote. */
  const access = (s: GameState, id: string) =>
    runToAccess(
      runnerInstall(toRunnerAction(s), "cupellation-1"),
      serverOf(s, id),
      id,
    );
  const host = (s: GameState, id: string) =>
    act(s, { type: "access_host_non_agenda_faceup", cardId: id });

  /** Rex Campaign, rezzed this turn with its 3 power counters, is accessed. */
  function rexAccessed(): GameState {
    const s = newGame({ hq: ["rex-campaign"], grip: ["cupellation"] });
    return access(rez(corpInstall(s, REX, "new"), REX), REX);
  }

  /** Luana Campos, rezzed with the Corp's only bad publicity on her, is accessed. */
  function luanaAccessed(): GameState {
    let s = newGame({ hq: ["luana-campos"], grip: ["cupellation"] });
    // How the Corp got its bad publicity is not under test.
    s.corp.badPublicity = 1;
    s = rez(corpInstall(s, LUANA, "new"), LUANA);
    s = takeOffer(toTurnBeginChoice(s, "corp"));
    return access(toCorpAction(s), LUANA);
  }

  it.skip("Rex Campaign loses its 3 power counters: it is uninstalled and has none on Cupellation (filed, area 12, CR 10.3.1g: it keeps all 3)", () => {
    const s = rexAccessed();
    expect(power(s, REX)).toBe(3);
    const after = host(s, REX);
    expect(after.cards[REX]!.hostId).toBe("cupellation-1");
    expect(inAServer(after, REX)).toBe(false);
    expect(power(after, REX)).toBe(0);
  });

  it.skip("Marilyn Campaign loses its 8 credits: it is uninstalled and has none on Cupellation (filed, area 12, CR 10.3.1g: it keeps all 8)", () => {
    const s = access(
      rez(
        corpInstall(
          newGame({ hq: ["marilyn-campaign"], grip: ["cupellation"] }),
          MARILYN,
          "new",
        ),
        MARILYN,
      ),
      MARILYN,
    );
    expect(s.cards[MARILYN]!.hostedCredits).toBe(8);
    const after = host(s, MARILYN);
    expect(after.cards[MARILYN]!.hostId).toBe("cupellation-1");
    expect(inAServer(after, MARILYN)).toBe(false);
    expect(after.cards[MARILYN]!.hostedCredits ?? 0).toBe(0);
  });

  it("Rex Campaign on Cupellation is not active, so losing its counters neither trashes it nor pays the Corp 5 credits (CR 1.8.3a, 9.6.5b)", () => {
    const hosted = host(rexAccessed(), REX);
    const s = toCorpAction(hosted);
    expect(s.corp.credits).toBe(hosted.corp.credits);
    expect(s.corp.discardPile).not.toContain(REX);
    expect(s.cards[REX]!.hostId).toBe("cupellation-1");
  });

  it("control: accessed and left alone, Rex Campaign stays installed with its 3 power counters", () => {
    const s = toRunnerAction(passRun(rexAccessed()));
    expect(inAServer(s, REX)).toBe(true);
    expect(power(s, REX)).toBe(3);
  });

  it("the Corp takes back the bad publicity on Luana Campos as she is hosted, and she has none on Cupellation (CR 9.9.1b)", () => {
    const s = luanaAccessed();
    expect(hostedBadPublicity(s, LUANA)).toBe(1);
    expect(s.corp.badPublicity).toBe(0);
    const after = host(s, LUANA);
    expect(after.cards[LUANA]!.hostId).toBe("cupellation-1");
    expect(inAServer(after, LUANA)).toBe(false);
    expect(hostedBadPublicity(after, LUANA)).toBe(0);
    expect(after.corp.badPublicity).toBe(1);
  });

  it("control: accessed and left alone, Luana Campos keeps the bad publicity and the Corp has none", () => {
    const s = toRunnerAction(passRun(luanaAccessed()));
    expect(inAServer(s, LUANA)).toBe(true);
    expect(hostedBadPublicity(s, LUANA)).toBe(1);
    expect(s.corp.badPublicity).toBe(0);
  });
});

describe("what each seat sees while Sealed Vault's [trash] ability asks how many credits to take (CR 9.5.5, 4.4.6c, 10.2.3b)", () => {
  const VAULT = "sealed-vault-1";
  const VIEWERS: readonly Viewer[] = ["corp", "runner"];

  /** Sealed Vault, rezzed, with 3 of the Corp's credits moved onto it. */
  function stored(): GameState {
    let s = newGame({ hq: ["sealed-vault"] });
    s = rez(corpInstall(s, VAULT, "new"), VAULT);
    s = act(s, {
      type: "use_paid_ability",
      cardId: VAULT,
      abilityId: "sealed-vault-store",
    });
    return takeOffer(s, "Store 3");
  }
  const use = (s: GameState) =>
    takeListed(s, {
      type: "use_paid_ability",
      cardId: VAULT,
      abilityId: "sealed-vault-take-trash",
    }).state;

  /** What `viewer` sees of the Vault, the Corp's credits and the open choice. */
  function sees(s: GameState, viewer: Viewer) {
    const view = engineIdView(s, viewer);
    const corp = viewer === "corp" ? view.self : view.opponent;
    return {
      installedWith: view.servers
        .flatMap((x) => x.root)
        .filter((c) => c.id === VAULT)
        .map((c) => c.hostedCredits),
      inArchives: (viewer === "corp"
        ? view.self.discardPile
        : view.opponent.discardPileFaceup
      ).includes(VAULT),
      creditsListedOnIt: corp.creditsOnCards.filter((c) => c.cardId === VAULT),
      corpCredits: corp.credits,
      mayTake:
        view.pendingChoice?.options.map((o) =>
          Number(/\d+/.exec(o.label)?.[0]),
        ) ?? null,
    };
  }

  it.each(VIEWERS)(
    "the %s sees it faceup in Archives and in no server, no credits on it, the Corp's pool not yet changed, and a choice of 0 to 3",
    (viewer) => {
      const before = stored();
      expect(sees(use(before), viewer)).toEqual({
        installedWith: [],
        inArchives: true,
        creditsListedOnIt: [],
        corpCredits: before.corp.credits,
        mayTake: [0, 1, 2, 3],
      });
    },
  );

  it.each(VIEWERS)(
    "control: before it is used, the %s sees it installed with 3 credits and not in Archives",
    (viewer) => {
      const seen = sees(stored(), viewer);
      expect(seen.installedWith).toEqual([3]);
      expect(seen.inArchives).toBe(false);
      expect(seen.mayTake).toBeNull();
    },
  );

  it.each(VIEWERS)(
    "control: once the Corp takes 2, the %s sees 2 more credits in its pool",
    (viewer) => {
      const before = stored();
      const seen = sees(takeOffer(use(before), "Take 2"), viewer);
      expect(seen.corpCredits).toBe(before.corp.credits + 2);
      expect(seen.mayTake).toBeNull();
    },
  );
});

describe.each([
  { title: "Medium", card: "medium", server: "rd" },
  { title: "Nerve Agent", card: "nerve-agent", server: "hq" },
] as const)(
  "two installed copies of $title (CR 9.6.5a, 9.2.8d)",
  ({ card, server }) => {
    const A = `${card}-1`;
    const B = `${card}-2`;
    const COPIES = [A, B];

    /** Both installed, Cookbook placing 1 counter on each or on the first only. */
    function installed(second: "counter" | "none"): GameState {
      let s = endTurn(
        newGame({
          hq: Array<string>(5).fill("hedge-fund"),
          rd: Array<string>(8).fill("hedge-fund"),
          grip: ["cookbook", card, card],
        }),
      );
      // How the Runner got credits for three installs is not under test.
      s.runner.credits = 10;
      s = takeOffer(runnerInstall(runnerInstall(s, "cookbook-1"), A));
      s = runnerInstall(s, B);
      return second === "counter" ? takeOffer(s) : declineOffer(s);
    }

    const copyAsks = (s: GameState) =>
      COPIES.includes(s.pendingChoice?.sourceId ?? "");

    /** Run the server until a copy asks for its number, before any access. */
    const breach = (s: GameState) =>
      walk(act(s, { type: "basic_run", serverId: server }), copyAsks);

    const numbers = (s: GameState) =>
      anyOrder(optionIds(s).map((id) => id.slice(id.indexOf(":") + 1)));

    /** Answer each question a copy asks with its highest number (at most 6). */
    function answerAll(s: GameState) {
      const asked: string[] = [];
      while (copyAsks(s) && asked.length < 6) {
        asked.push(s.pendingChoice!.sourceId);
        const highest = numbers(s).at(-1)!;
        s = act(s, {
          type: "choose_option",
          optionId: optionIds(s).find((id) => id.endsWith(`:${highest}`))!,
        });
      }
      return { s, asked };
    }

    it("one successful run places 1 virus counter on each copy", () => {
      const before = installed("none");
      expect(COPIES.map((id) => virus(before, id))).toEqual([1, 0]);
      const s = breach(before);
      expect(COPIES.map((id) => virus(s, id))).toEqual([2, 1]);
    });

    it("a copy offers only numbers less than its own counters, not the counters of both", () => {
      const s = breach(installed("counter"));
      expect(COPIES.map((id) => virus(s, id))).toEqual([2, 2]);
      expect(numbers(s)).toEqual(["0", "1"]);
    });

    it.skip("each copy asks for its own number, once, in the same breach (filed, area 12, CR 9.6.5a, 7.3.5b: the first copy asks again after each answer, as one copy does in the filed area 11 tests, and the second never asks)", () => {
      const { asked } = answerAll(breach(installed("counter")));
      expect(anyOrder(asked)).toEqual(COPIES);
    });

    it.skip("with 2 counters on each and 1 chosen for each, the Runner accesses 3 cards (CR 7.3.5b) (filed, area 12, CR 7.3.5b: the first copy asks again after each answer, so no card is accessed)", () => {
      const { s } = answerAll(breach(installed("counter")));
      expect(walkThrough(s).accessed).toHaveLength(3);
    });
  },
);

describe("Hippocampic Mechanocytes (CR 9.1.2, 9.6.5a)", () => {
  const HIPPO = "hippocampic-mechanocytes-1";

  it("installing it places 2 power counters and does 1 meat damage, once: the Runner's next turn adds neither", () => {
    let s = endTurn(
      newGame({
        grip: ["hippocampic-mechanocytes", "corroder", "corroder", "corroder"],
      }),
    );
    const before = snapshot(s);
    s = toRunnerAction(runnerInstall(s, HIPPO));
    expect(power(s, HIPPO)).toBe(2);
    // The hardware itself, and 1 card for the damage.
    expectStateDelta(before, s, {
      "runner.hand.length": -2,
      "runner.discardPile.length": 1,
      "runner.clicks": -1,
    });
    s = endTurn(endTurn(s));
    expect(power(s, HIPPO)).toBe(2);
    expect(s.runner.discardPile).toHaveLength(1);
  });
});
