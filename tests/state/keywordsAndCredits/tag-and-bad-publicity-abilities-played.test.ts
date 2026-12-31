/**
 * Tags and bad publicity given and removed by cards no other test plays, each
 * played as printed: Activist Support, Borrowed Goods, ChiLo City Grid and
 * Witch Hunt, with a second test where the printed condition is not met.
 * Written from the Comprehensive Rules and the printed cards alone.
 *
 * Set directly: the credit pools, the Runner's link, and the Runner's tags
 * where a card counts them, since how those numbers got there is not the subject.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runToAccess,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { setLink, startRunAt } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** An identity that does nothing when the Corp scores an agenda (the game builder's default one does). */
const PLAIN_CORP = "weyland-consortium-building-a-better-world";

describe("Activist Support: a tag for an untagged Runner as the Corp's turn begins, bad publicity for a Corp with none as the Runner's begins", () => {
  /** The Runner's first turn, with Activist Support installed. */
  const installed = () =>
    toRunnerAction(
      runnerInstall(
        endTurn(newGame({ grip: ["activist-support"] })),
        "activist-support-1",
      ),
    );

  it("the Runner takes 1 tag when the Corp's turn begins and gives the Corp 1 bad publicity when their own begins (CR 5.6.1, 5.7.1d)", () => {
    let s = installed();
    expect([s.runner.tags, s.corp.badPublicity ?? 0]).toEqual([0, 0]);
    s = toCorpAction(s);
    expect([s.runner.tags, s.corp.badPublicity ?? 0]).toEqual([1, 0]);
    s = endTurn(s);
    expect([s.runner.tags, s.corp.badPublicity ?? 0]).toEqual([1, 1]);
  });

  it("a round later, with a tag and a bad publicity already there, neither is given again (CR 9.6.5a)", () => {
    let s = endTurn(toCorpAction(installed()));
    s = toCorpAction(s);
    expect([s.runner.tags, s.corp.badPublicity ?? 0]).toEqual([1, 1]);
    s = endTurn(s);
    expect([s.runner.tags, s.corp.badPublicity ?? 0]).toEqual([1, 1]);
  });
});

describe("Borrowed Goods: when you install it, if you are not tagged, take 1 tag", () => {
  function tagsAfterInstall(tags: number): number {
    let s = endTurn(newGame({ grip: ["borrowed-goods"] }));
    s.runner.tags = tags;
    s = runnerInstall(s, "borrowed-goods-1");
    expect(s.runner.installed).toContain("borrowed-goods-1");
    return s.runner.tags;
  }

  it("an untagged Runner takes 1 tag (CR 9.6.5a, 10.5.1)", () => {
    expect(tagsAfterInstall(0)).toBe(1);
  });

  it("a Runner with 1 tag takes no other (CR 9.6.5a, 10.5.1)", () => {
    expect(tagsAfterInstall(1)).toBe(1);
  });
});

describe("ChiLo City Grid: whenever there is a successful trace during a run on this server, the Runner takes 1 tag", () => {
  /**
   * A run on `server`, protected by Caduceus ("Trace [3]. If successful, the
   * Corp gains 3 credits." and "Trace [2]. If successful, end the run."),
   * with ChiLo City Grid rezzed in the root of R&D and the Runner's link at
   * `link`. Neither player has a credit when the encounter begins, so
   * neither can change the first trace, nor the Runner the second.
   */
  function runCaduceus(server: "rd" | "hq", link: number): GameState {
    let s = newGame({ hq: ["caduceus", "chilo-city-grid"] });
    s = corpInstall(s, "caduceus-1", { ice: server });
    s = corpInstall(s, "chilo-city-grid-1", { root: "rd" });
    s = endTurn(rez(s, "chilo-city-grid-1"));
    setLink(s, link);
    s.corp.credits = 3;
    s = startRunAt(s, server, "encounter_ice", 0, { rez: ["caduceus-1"] });
    s.corp.credits = 0;
    s.runner.credits = 0;
    return walk(s, (x) => !x.run);
  }

  it("a run on R&D: each of Caduceus's two successful traces gives a tag (CR 10.8.4, 10.8.6e)", () => {
    const s = runCaduceus("rd", 0);
    expect(s.corp.credits).toBe(3);
    expect(s.runner.tags).toBe(2);
  });

  it("the Runner's link of 3 beats both traces: no tag (CR 10.8.4)", () => {
    const s = runCaduceus("rd", 3);
    expect(s.corp.credits).toBe(0);
    expect(s.runner.tags).toBe(0);
  });

  it("successful traces during a run on HQ give no tag: ChiLo City Grid is in R&D's root (CR 10.8.4)", () => {
    const s = runCaduceus("hq", 0);
    expect(s.corp.credits).toBe(3);
    expect(s.runner.tags).toBe(0);
  });
});

describe("Witch Hunt: when the Corp's action phase ends, if it scored this agenda this turn, remove all tags, then give the Runner 3 tags", () => {
  /** The Corp has just scored Witch Hunt, with `tags` tags on the Runner. */
  function scored(tags: number): GameState {
    const s = installAndScore(
      newGame({ hq: ["witch-hunt"], corpIdentity: PLAIN_CORP }),
      "witch-hunt-1",
    );
    expect(s.corp.scoreArea).toEqual(["witch-hunt-1"]);
    s.runner.tags = tags;
    return s;
  }

  it("the turn it is scored: 5 tags become 3, and not before the action phase ends (CR 5.6.2d)", () => {
    let s = toCorpAction(scored(5));
    expect(s.runner.tags).toBe(5);
    s = endTurn(s);
    expect(s.runner.tags).toBe(3);
  });

  it("the turn it is scored: an untagged Runner takes 3 tags (CR 5.6.2d, 10.5.1)", () => {
    expect(endTurn(scored(0)).runner.tags).toBe(3);
  });

  it("the turn after: 1 tag stays 1 (CR 5.6.2d)", () => {
    const s = toCorpAction(endTurn(scored(0)));
    s.runner.tags = 1;
    expect(endTurn(s).runner.tags).toBe(1);
  });

  it("stolen, not scored: the Runner's 1 tag stays 1 when the Corp's action phase ends (CR 1.17.3, 5.6.2d)", () => {
    let s = endTurn(
      corpInstall(
        newGame({ hq: ["witch-hunt"], corpIdentity: PLAIN_CORP }),
        "witch-hunt-1",
        "new",
      ),
    );
    s = runToAccess(s, serverOf(s, "witch-hunt-1"), "witch-hunt-1");
    s = act(s, { type: "steal_agenda", cardId: "witch-hunt-1" });
    expect(s.runner.scoreArea).toEqual(["witch-hunt-1"]);
    s = toCorpAction(s);
    s.runner.tags = 1;
    expect(endTurn(s).runner.tags).toBe(1);
  });
});
