/**
 * Paid abilities the Runner may not use (TL-backfill-6), written from the
 * rules and the printed text alone.
 *
 * - Apocalypse: "Play only if you made a successful run on HQ, R&D and
 *   Archives this turn. Trash all installed Corp cards. Turn all installed
 *   Runner cards facedown." CR 8.1.4a: "Installed Runner cards that are
 *   facedown do not have any characteristics (...), and their abilities are
 *   not active." DJ Fenris ruling 1 (2022-05-10): flipped facedown by
 *   Apocalypse, "The identity remains hosted on DJ Fenris but has no effect
 *   on the game as it is not active."
 * - Datasucker: "Hosted virus counter: Rezzed piece of ice currently being
 *   encountered has -1 strength until the end of the encounter." CR 9.5.6c:
 *   "A paid ability that refers to ice the Runner is encountering can only
 *   be used during an encounter with a piece of ice that meets all
 *   stipulations used in referring to it." CR 8.1.1: "An asset, upgrade, or
 *   piece of ice is rezzed if it is installed and faceup." Archangel in R&D
 *   is not installed, so it is not rezzed.
 *
 * Each test plays the game by legal actions (tests/helpers/game.ts) and
 * checks the legal-move list.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { putCard } from "../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The legal actions that use an ability of `cardId`. */
const actionsOf = (s: GameState, cardId: string): Action[] =>
  legalActions(s).filter(
    (a) =>
      (a.type === "use_paid_ability" && a.cardId === cardId) ||
      (a.type === "break_subroutine" && a.breakerId === cardId),
  );

describe("Apocalypse turns the Runner's installed cards facedown, and their abilities cannot be used (CR 8.1.4a; DJ Fenris ruling 1)", () => {
  const RUNNER_CARDS = ["dj-fenris-1", "corroder-1", "no-free-lunch-1"];

  /**
   * DJ Fenris hosts Kabonesa Wu ("[click]: Search your stack for a
   * non-virus program and install it, ..."), a g-mod identity of another
   * faction than the Runner's neutral one, from the Runner's pile of
   * additional identities outside the game (CR 1.5.4a). Corroder:
   * "Interface → 1[credit]: Break 1 barrier subroutine. 1[credit]: +1
   * strength." No Free Lunch: "[trash]: Gain 3[credit]. [trash]: Remove 1
   * tag."
   *
   * On the Runner's second turn they run HQ, R&D and Archives (no ice),
   * then play Apocalypse when `apocalypse` is set. The Corp then installs
   * Ice Wall (a strength 1 barrier) on HQ. Returns the Runner's third turn,
   * at their first action.
   */
  function thirdRunnerTurn(apocalypse: boolean): GameState {
    let s = newGame({
      hq: ["ice-wall"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["dj-fenris", "corroder", "no-free-lunch", "apocalypse"],
    });
    putCard(
      s,
      "kabonesa-wu-netspace-thrillseeker",
      "runner:outside-game-identities",
    );
    s = endTurn(s);
    // Money for DJ Fenris (3), Corroder (2) and Apocalypse (3); how the
    // Runner came by it is not what this test is about.
    s.runner.credits = 20;
    s = runnerInstall(s, "dj-fenris-1");
    s = runnerInstall(s, "corroder-1");
    s = runnerInstall(s, "no-free-lunch-1");
    s = toRunnerAction(endTurn(s));
    for (const server of ["hq", "rd", "archives"] as const) {
      s = act(s, { type: "basic_run", serverId: server });
      s = passRun(s);
    }
    if (apocalypse) s = play(s, "apocalypse-1");
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    return toRunnerAction(endTurn(s));
  }

  it("without Apocalypse, DJ Fenris (hosting Kabonesa Wu) offers its ability at the Runner's action, and No Free Lunch and Corroder theirs at Ice Wall (control)", () => {
    let s = thirdRunnerTurn(false);
    // Kabonesa Wu's [click] ability, an action, at the Runner's action.
    expect(actionsOf(s, "dj-fenris-1")).not.toEqual([]);
    // No Free Lunch and Corroder in the encounter's paid ability window.
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    expect(actionsOf(s, "no-free-lunch-1")).not.toEqual([]);
    expect(actionsOf(s, "corroder-1")).not.toEqual([]);
  });

  it("after Apocalypse, none of DJ Fenris, Corroder or No Free Lunch offers an ability, at the Runner's action or at Ice Wall", () => {
    let s = thirdRunnerTurn(true);
    for (const id of RUNNER_CARDS) expect(actionsOf(s, id), id).toEqual([]);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    for (const id of RUNNER_CARDS) expect(actionsOf(s, id), id).toEqual([]);
  });
});

describe("Datasucker's ability can be used only on a rezzed piece of ice being encountered (CR 9.5.6c, 8.1.1)", () => {
  /**
   * The Runner installs Datasucker and runs Archives (empty, no ice): the
   * successful run on a central server places its virus counter. Archangel
   * is on top of R&D when `archangelOnTop`; otherwise Ice Wall protects
   * HQ.
   */
  function datasuckerWithCounter(archangelOnTop: boolean): GameState {
    let s = newGame({
      hq: archangelOnTop ? [] : ["ice-wall"],
      // Hedge Fund is the Corp's mandatory draw.
      rd: archangelOnTop ? ["hedge-fund", "archangel"] : ["hedge-fund"],
      grip: ["datasucker"],
    });
    if (!archangelOnTop) s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    // Money for Archangel's 3[credit] or Ice Wall's rez; how the Corp came
    // by it is not what this test is about.
    s.corp.credits = 10;
    s = endTurn(s);
    s = runnerInstall(s, "datasucker-1");
    s = act(s, { type: "basic_run", serverId: "archives" });
    return passRun(s);
  }

  it("in an encounter with a rezzed Ice Wall protecting HQ, Datasucker's ability is offered (control)", () => {
    let s = datasuckerWithCounter(false);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    expect(actionsOf(s, "datasucker-1")).not.toEqual([]);
  });

  it("in an encounter with Archangel accessed in R&D (not installed, so not rezzed), Datasucker's ability is not offered", () => {
    let s = datasuckerWithCounter(true);
    s = startRun(s, "rd", "breach", null);
    s = act(s, { type: "access_card", cardId: "archangel-1" });
    // Archangel: "When the Runner accesses this ice anywhere except in
    // Archives, you may pay 3[credit]. If you do, they encounter it."
    s = act(s, { type: "choose_option", optionId: "accept" });
    for (
      let step = 0;
      step < 20 && s.timingKey !== "run.encounterPaw";
      step++
    ) {
      s = act(s, { type: "pass_window" });
    }
    expect(s.timingKey).toBe("run.encounterPaw");
    expect(actionsOf(s, "datasucker-1")).toEqual([]);
  });
});
